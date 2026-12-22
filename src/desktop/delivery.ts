import { app, dialog, type BrowserWindow } from 'electron'
import fs from 'node:fs'
import { join, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import type { DeliveryProgress, StudioCall, StudioResponse, StudioScope } from '../shared/studio.ts'
import { codeOf, errors, fail, type Snapshot } from '../shared/protocol.ts'
import { studioCall } from '../shared/studioClient.ts'

// Keep only the last approved selection and its command prefix. A journal never grants a path.
type Journal = {
  nonce: string
  folder: string
  base: number
  selection: unknown[]
  digest: string
  states: DeliveryProgress['states']
}
const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const running = new Set<string>()
function load(path: string): Journal | undefined {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return
  if (!stat.isFile() || stat.size > 65536 || stat.nlink !== 1) fail('INVALID')
  const row = JSON.parse(fs.readFileSync(path, 'utf8'))
  if (
    !row ||
    typeof row.nonce !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(row.nonce) ||
    ![row.digest, row.folder].every((x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)) ||
    !Number.isSafeInteger(row.base) ||
    !Array.isArray(row.states) ||
    !row.states.every((s: unknown) => s === 'ready' || s === 'pending' || s === 'new') ||
    !Array.isArray(row.selection)
  )
    fail('INVALID')
  return row
}
function save(path: string, row: Journal) {
  const tmp = path + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, JSON.stringify(row), { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(tmp, path)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
function folderKey(path: string) {
  const st = fs.lstatSync(path)
  if (!st.isDirectory()) fail('DENIED')
  return hash([fs.realpathSync(path), st.dev, st.ino])
}

export async function deliveryBatch(
  win: BrowserWindow,
  s: Snapshot,
  scope: StudioScope,
  call: StudioCall,
  current: () => boolean,
): Promise<StudioResponse> {
  const key = hash([
    s.directory,
    s.workspaceId,
    scope.id,
    ...(scope.projectId === undefined ? [] : [scope.projectId]),
  ])
  const path = join(app.getPath('userData'), 'delivery-' + key + '.json')
  if (running.has(key)) fail('TASK_BUSY')
  running.add(key)
  try {
    const prior = load(path)
    const resume = call.method !== 'deliveryRun'
    if (resume && !prior) return {}
    if (resume && prior!.base !== scope.base)
      return { error: '工程修订已变化。请重新选版，原文件保留。' }
    const proposed = Array.isArray(call.args) ? call.args : []
    const selection = resume ? prior!.selection : proposed.map((g) => g?.selection)
    const reply = await studioCall(s, scope, {
      method: 'deliveryPlan',
      args: selection,
      command: randomUUID(),
    })
    if (!current()) fail('CHANGED')
    if (reply.error) return reply
    const groups = reply.delivery
    if (!groups?.length) fail('PROTOCOL')
    const digest = hash(groups)
    if (
      (resume && prior!.digest !== digest) ||
      (call.method !== 'deliveryStatus' && digest !== hash(proposed))
    )
      return { error: '清单已变化，请重新核对版本和意见。' }
    const files = groups.flatMap((group) => group.files.map((file) => ({ ...file, group })))
    if (
      !files.length ||
      new Set(files.map((f) => f.name)).size !== files.length ||
      files.some(
        (f) =>
          !f.name ||
          basename(f.name) !== f.name ||
          f.name.startsWith('.') ||
          /[\\:\0]/.test(f.name),
      )
    )
      fail('BAD_OUTPUT')
    if (resume && prior!.states.length !== files.length) fail('INVALID')
    if (call.method === 'deliveryStatus') {
      return { progress: { groups, states: prior!.states } }
    }
    const choice = await dialog.showOpenDialog(win, {
      title: resume ? '选择原交付目录，核对已完成文件' : '选择交付目录',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!current()) fail('CHANGED')
    if (choice.canceled || !choice.filePaths[0]) return { cancelled: true }
    const dir = fs.realpathSync(choice.filePaths[0])
    const folder = folderKey(dir)
    if (resume && folder !== prior!.folder) return { error: '请选择原交付目录。没有写入文件。' }
    const prompt = await dialog.showMessageBox(win, {
      type: 'question',
      message: resume ? '按原号核对并补做缺项？' : '确认批量另存 ' + files.length + ' 个文件？',
      detail: [
        dir,
        ...groups.map((g) => g.label + ' · ' + g.detail),
        '逐个核验，不覆盖同名文件。出错时停止，保留已完成文件。不会发布。',
        ...(!resume && prior ? ['将替换上次的补做记录，保留原文件。'] : []),
      ].join('\n'),
      buttons: ['取消', resume ? '核对并补做' : '批量另存'],
      defaultId: 0,
      cancelId: 0,
    })
    if (!current()) fail('CHANGED')
    if (prompt.response !== 1) return { cancelled: true }
    const record: Journal = resume
      ? prior!
      : {
          nonce: randomUUID(),
          base: scope.base,
          selection: groups.map((g) => g.selection),
          folder,
          digest,
          states: files.map(() => 'new'),
        }
    const result = (message?: string): StudioResponse => ({
      progress: { groups, states: record.states, message },
    })
    const guard = () => {
      if (!current() || folderKey(dir) !== folder) fail('CHANGED')
    }
    guard()
    save(path, record)
    for (const [i, file] of files.entries()) {
      const target = join(dir, file.name)
      const send = (method: string) =>
        studioCall(
          s,
          scope,
          { method, command: record.nonce + '-' + i, args: { id: file.id, group: file.group } },
          target,
        )
      try {
        guard()
        if (record.states[i] !== 'new') {
          // A lost reply can mean the transaction committed. Never retry on a timeout alone.
          const checked = await send('checkDelivery')
          guard()
          if (checked.replayed && checked.media === file.id) {
            if (record.states[i] !== 'ready') {
              record.states[i] = 'ready'
              save(path, record)
            }
            continue
          }
          if (!checked.missing || record.states[i] === 'ready') {
            record.states[i] = 'pending'
            save(path, record)
            return result(checked.error ?? '原回执与文件不符，已停止。')
          }
        }
        if (fs.lstatSync(target, { throwIfNoEntry: false })) {
          return result(
            record.states[i] === 'pending'
              ? '发现文件但没有原号回执。请人工核对，不会重发。'
              : '文件名已占用，未覆盖。请移开同名文件后补做。',
          )
        }
        record.states[i] = 'pending'
        save(path, record)
        const response = await send('deliver')
        guard()
        if (response.error || response.media !== file.id)
          return result(response.error ?? '没有收到有效回执。')
        record.states[i] = 'ready'
        save(path, record)
      } catch (error) {
        if (!current()) fail('CHANGED')
        if (record.states[i] === 'ready') {
          record.states[i] = 'pending'
          save(path, record)
        }
        const code = codeOf(error)
        return result(code === 'EXISTS' ? '文件名已占用，未覆盖。' : errors[code])
      }
    }
    return result()
  } finally {
    running.delete(key)
  }
}
