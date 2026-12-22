import { registerMedia, studioBridge } from './studios.ts'
import { workspaceConnection } from './workspaceConnection.ts'
import { approvalSession } from './approvalSession.ts'
import { chatEditorBridge } from './chatEditorBridge.ts'
import fs from 'node:fs'
import { manifestReader, parse } from '../shared/manifest.ts'
import { archiveGroup } from './archives.ts'
import { randomUUID } from 'node:crypto'
import { magpieAvailable } from './modelService.ts'
import { services } from '../shared/models.ts'
import { modelManager } from './modelManager.ts'
import { videoModelManager } from './videoModelManager.ts'
import { configure as configureMedia } from './productionServices.ts'
import { modelEndpoint } from '../shared/piRuntime.ts'
import { extensionBridge } from './extensionBridge.ts'
import { app, BrowserWindow, dialog, ipcMain, session, safeStorage, shell } from 'electron'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { createScratch, open, request } from '../shared/client.ts'
import { codeOf, errors, fail, validGoal } from '../shared/protocol.ts'
import type { ChatRequest, Snapshot, StopChat, ThreadChange } from '../shared/protocol.ts'
import type { ArchiveGroup, ChatResult, DesktopState, Destination, Workspace } from './bridge.ts'

// Keep the real renderer painting for Playwright without activating the native window.
const backgroundTest =
  !app.isPackaged &&
  process.env.TAICHU_TEST_WINDOW === 'hidden' &&
  process.argv.some((arg) => arg.startsWith('--user-data-dir='))
if (backgroundTest) app.dock?.hide()

// Heavy local generation may starve the window compositor. Keep normal launches unchanged.
if (process.env.TAICHU_CPU_COMPOSITING === '1')
  app.commandLine.appendSwitch('disable-gpu-compositing')
registerMedia()
let revokeMedia: ReturnType<typeof studioBridge> | undefined
const models = modelManager(join(app.getPath('userData'), 'taichu-model.json'), safeStorage, () => {
  if (win && !win.isDestroyed()) emit()
})
const videoModelPath = join(app.getPath('userData'), 'taichu-video-model.json')
const videoModels = videoModelManager(videoModelPath, (value) =>
  writeSettings(videoModelPath, value),
)
let videoBindingError: { epoch: string; text: string } | undefined
let changingModel = false
let changingVideo = false
let closingVideo = false
const modelCalls = new Map<string, AbortController>()
let win: BrowserWindow
let dirty = false,
  choosing = false
let notice = ''
const approvals = approvalSession()
const views = extensionBridge(emit)
const link = workspaceConnection({
  emit,
  async prepare(start) {
    const { directory } = start
    const endpoint = modelEndpoint()
    if (models.settings.active && start.agent && !matchesModel(start.agent)) {
      await request(directory, {
        op: 'model',
        workspaceId: start.workspaceId,
        epoch: start.epoch,
        endpoint,
        rebind: true,
        apply: true,
      })
    }
    const port = videoModels.override
    if (port !== undefined) {
      try {
        await bindWan(start, port)
      } catch {
        // A busy or older Core can still open for editing.
      }
    }
  },
  release: () => {
    for (const request of modelCalls.values()) request.abort()
    approvals.reset()
    views.release()
    revokeMedia?.()
  },
  remember(entry) {
    notice = ''
    if (entry.directory !== scratch) {
      recent = [entry, ...recent.filter((item) => item.directory !== entry.directory)]
      saveRecent()
    }
  },
  destroyed: () => win.isDestroyed(),
  changingModel: () => changingModel,
})
const { attach, refresh } = link
async function bindWan(s: Snapshot, port: number | null) {
  try {
    await request(
      s.directory,
      { op: 'wan', workspaceId: s.workspaceId, epoch: s.epoch, port },
      { summary: true },
    )
    if (videoBindingError?.epoch === s.epoch) videoBindingError = undefined
  } catch (error) {
    const code = codeOf(error)
    const text =
      code === 'TASK_BUSY' || code === 'BUSY'
        ? '工作区还有视频任务，请在任务结束后重试。'
        : '工作区未能切换视频模型。' + errors[code]
    videoBindingError = { epoch: s.epoch, text }
    throw Error(text)
  }
}
async function bindCurrentWan(port: number | null) {
  const s = link.snapshot
  if (!s) return
  if (!link.online) throw Error(errors.OFFLINE)
  await bindWan(s, port)
}
// Only previously opened workspace identities are remembered. Never cache messages here.
const recentPath = join(app.getPath('userData'), 'taichu-recent.json')
function restoreRecent() {
  if (!fs.existsSync(recentPath)) return
  try {
    const rows = JSON.parse(fs.readFileSync(recentPath, 'utf8'))
    if (!Array.isArray(rows)) return
    for (const row of rows) {
      try {
        if (
          !row ||
          typeof row.directory !== 'string' ||
          fs.realpathSync(row.directory) !== row.directory
        )
          continue
        const read = manifestReader(row.directory)
        const raw = read()
        const prior = { ...parse(raw), directory: row.directory, epoch: randomUUID() }
        if (raw !== read()) continue
        if (
          prior.workspaceId !== row.workspaceId ||
          recent.some((r) => r.directory === row.directory)
        )
          continue
        recent.push({ directory: prior.directory, workspaceId: prior.workspaceId })
        indexArchives(prior)
      } catch {
        /* Missing or damaged workspaces are never opened for writing. */
      }
    }
  } catch {
    notice = '无法读取最近工作区，请手动打开。'
  }
}
function writeSettings(path: string, value: unknown) {
  const temp = path + '.' + randomUUID()
  try {
    fs.writeFileSync(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(temp, path)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}
function saveRecent() {
  try {
    writeSettings(recentPath, recent)
  } catch {
    notice = '最近工作区列表未能保存。'
  }
}
const personalPath = join(app.getPath('userData'), 'taichu-personalization.json')
function readPersonalization(): DesktopState['personalization'] {
  try {
    if (!fs.existsSync(personalPath)) return { text: '', enabled: false }
    const raw = JSON.parse(fs.readFileSync(personalPath, 'utf8'))
    const content = { text: raw?.text }
    if (
      validGoal(content) &&
      typeof raw.enabled === 'boolean' &&
      (!raw.enabled || content.text.trim())
    )
      return { text: content.text, enabled: raw.enabled }
  } catch {
    // Leave an unreadable file untouched. Never send its contents to a model.
  }
}
let personalization = readPersonalization()
let recent: Workspace[] = []
let scratch: string | undefined
async function scratchDirectory() {
  if (!scratch) {
    const created = await createScratch(app.getPath('temp'))
    if (win.isDestroyed()) {
      created.release()
      return
    }
    scratch = created.directory
    win.once('closed', created.release)
  }
  return scratch
}
async function temporary() {
  const directory = await scratchDirectory()
  if (directory) return await attach(directory)
}
// Keep only summaries for other workspaces opened in this window. Do not scan the disk.
const archives = new Map<string, ArchiveGroup>()
function indexArchives(s: Parameters<typeof archiveGroup>[0]) {
  archives.set(s.directory, archiveGroup(s, s.directory === scratch))
}
function matchesModel(agent: NonNullable<import('../shared/protocol.ts').Snapshot['agent']>) {
  const endpoint = modelEndpoint()
  return (
    (agent.name === 'Codex') === (endpoint.agent === 'codex') &&
    agent.port === endpoint.port &&
    agent.modelId === endpoint.modelId &&
    agent.model === endpoint.name &&
    !!agent.remote === !!endpoint.remote
  )
}
let sentTurns: string | undefined
function emit() {
  const { snapshot, online } = link
  revokeMedia?.(online ? snapshot : undefined)
  const settings = models.settings
  if (snapshot?.agent && !matchesModel(snapshot.agent)) {
    // A different desktop can change a shared Core without changing our saved preference.
    settings.active = undefined
    settings.health = 'unknown'
  }
  if (win.isDestroyed()) return
  if (snapshot) indexArchives(snapshot)
  const reuseTurns = !!snapshot?.turnsKey && snapshot.turnsKey === sentTurns
  const approval = approvals.current(snapshot)
  win.webContents.send('state', {
    personalization,
    approval,
    snapshot: reuseTurns ? { ...snapshot, turns: undefined } : snapshot,
    reuseTurns: reuseTurns || undefined,
    publications: snapshot && views.publications(snapshot),
    models: settings,
    online,
    notice: link.notice || notice,
    missingWorkspace: link.missingWorkspace,
    recent,
    archives: [...archives.values()],
    temporary: !!scratch && snapshot?.directory === scratch,
  })
  sentTurns = snapshot?.turnsKey
}
function discard() {
  return (
    !dirty ||
    dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: '退出将丢弃所有工作区中未保存的草稿，确定放弃？',
      buttons: ['继续编辑', '放弃'],
      defaultId: 0,
      cancelId: 0,
    }) === 1
  )
}
app
  .whenReady()
  .then(async () => {
    let ui = join(import.meta.dirname, '../ui')
    if (!app.isPackaged) {
      // A later Vite build replaces dist/ui, including chunks this window has yet to load.
      const copy = fs.realpathSync(fs.mkdtempSync(join(app.getPath('temp'), 'taichu-ui-')))
      app.once('quit', () => fs.rmSync(copy, { recursive: true, force: true }))
      fs.cpSync(ui, copy, { recursive: true })
      ui = copy
    }
    const page = pathToFileURL(join(ui, 'index.html')).href
    function trusted(e: IpcMainEvent | IpcMainInvokeEvent) {
      return (
        e.sender === win.webContents &&
        e.senderFrame === win.webContents.mainFrame &&
        e.senderFrame?.url === page
      )
    }
    const icon = join(ui, 'taichu.png')
    if (!backgroundTest) app.dock?.setIcon(icon)
    app.once('will-quit', () => models.stop())
    restoreRecent()
    await models.init()
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) =>
      respond(false),
    )
    win = new BrowserWindow({
      show: !backgroundTest,
      focusable: !backgroundTest,
      width: 1280,
      height: 800,
      minWidth: 775,
      minHeight: 540,
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 15, y: 11 },
      backgroundColor: '#151619',
      title: '太初 Taichu',
      icon,
      webPreferences: {
        backgroundThrottling: !backgroundTest,
        preload: join(import.meta.dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    revokeMedia = studioBridge(win, link, trusted, approvals)
    win.webContents.on('did-start-loading', () => approvals.reset())
    ipcMain.handle('approval', async (event, version, mode) => {
      const live = () =>
        !win.isDestroyed() && trusted(event) && link.online && !choosing && !changingModel
      if (!live()) return { error: errors.CHANGED }
      const result = await approvals.select(win, version, mode, () =>
        live() ? link.snapshot : undefined,
      )
      if (live()) emit()
      return result
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event) => event.preventDefault())
    win.webContents.on('before-input-event', (event, input) => {
      if ((input.meta || input.control) && input.key.toLowerCase() === 'r') event.preventDefault()
    })
    win.webContents.on('render-process-gone', () => {
      views.release()
      if (!win.isDestroyed()) win.webContents.reload()
    })
    ipcMain.handle('save-personalization', (event, text: string, enabled: boolean) => {
      if (!trusted(event) || !personalization) return { error: errors.DENIED }
      if (!validGoal({ text }) || typeof enabled !== 'boolean')
        return { error: '个性化内容最多 4000 个字符。' }
      const next = text.trim() ? { text, enabled } : { text: '', enabled: false }
      try {
        writeSettings(personalPath, next)
      } catch {
        return { error: '个性化设置未能保存，请检查本机存储。' }
      }
      personalization = next
      emit()
      return {}
    })
    ipcMain.handle('video-model', async (event, action: unknown) => {
      if (!trusted(event)) return { error: errors.DENIED }
      const bindingError = () =>
        videoBindingError?.epoch === link.snapshot?.epoch ? videoBindingError?.text : undefined
      if ((action as { op?: unknown } | undefined)?.op === 'read')
        return videoModels.action(action, bindCurrentWan, bindingError)
      if (choosing || changingModel || changingVideo || closingVideo)
        return { error: '请等待当前操作完成。' }
      changingVideo = true
      try {
        return await videoModels.action(action, bindCurrentWan, bindingError)
      } finally {
        changingVideo = false
      }
    })
    ipcMain.handle('configure-media', async (event, draft: unknown) => {
      const current = () =>
        !win.isDestroyed() && trusted(event) && !choosing && !closingVideo
      if (!current()) return { error: errors.DENIED }
      if (changingModel || changingVideo) return { error: '请等待当前操作完成。' }
      changingVideo = true
      try {
        return await configureMedia(win, draft, current)
      } catch {
        return { error: '媒体服务配置无法读取或保存。' }
      } finally {
        changingVideo = false
      }
    })
    ipcMain.handle('model', async (event, action) => {
      if (!trusted(event) || choosing || changingModel || changingVideo || closingVideo)
        return { error: errors.MODEL_BUSY }
      if (action?.op === 'discover')
        return (await magpieAvailable(services.Magpie)) ? { magpie: services.Magpie } : {}
      if (action?.op === 'download') {
        const official = {
          pi: 'https://docs.pi.dev/latest/quickstart',
          codex: 'https://developers.openai.com/codex/cli',
          claude: 'https://code.claude.com/docs/en/setup',
          gemini: 'https://geminicli.com/docs/get-started/installation/',
          opencode: 'https://opencode.ai/product',
        }
        if (typeof action.agent !== 'string' || !Object.hasOwn(official, action.agent))
          return { error: errors.DENIED }
        return shell.openExternal(official[action.agent as keyof typeof official]).then(
          () => ({}),
          () => ({ error: '打开官网失败。' }),
        )
      }
      changingModel = true
      try {
        const trial = action?.op === 'use' && action.temporary === true
        if (trial && link.snapshot && link.snapshot.directory !== scratch) fail('CHANGED')
        const result = await models.action(
          action,
          async (endpoint, apply) => {
            // A first-time setup can probe before there is a workspace to attach to.
            const probe =
              action.op === 'probe' && !apply && !link.snapshot
                ? await createScratch(app.getPath('temp'))
                : undefined
            try {
              const directory = trial ? await scratchDirectory() : probe?.directory
              const s = directory ? await open(directory) : link.snapshot
              if (!s || (!directory && !link.online)) fail('OFFLINE')
              await request(s.directory, {
                op: 'model',
                workspaceId: s.workspaceId,
                epoch: s.epoch,
                endpoint,
                apply,
                rebind: apply && action.op !== 'check',
              })
              if (apply && !trial) await refresh()
            } finally {
              probe?.release()
            }
          },
          async (base, op) => {
            const { response } = await dialog.showMessageBox(win, {
              type: 'question',
              message: '允许连接 ' + base + '？',
              detail:
                op === 'list'
                  ? '将使用填写的凭据获取模型列表，不发送对话。'
                  : '将发送一条固定测试消息，不含工作区、附件或历史。测试可能消耗额度或产生费用。',
              buttons: ['取消', op === 'list' ? '获取列表' : '测试连接'],
              defaultId: 0,
              cancelId: 0,
            })
            return response === 1
          },
          async () => {
            const pick = await dialog.showOpenDialog(win, {
              title: '选择受信任的 MLX 模型目录',
              properties: ['openDirectory'],
            })
            if (!pick.canceled && pick.filePaths[0]) return fs.realpathSync(pick.filePaths[0])
          },
        )
        if (trial && !result.error && !result.cancelled && !(await temporary())) fail('OFFLINE')
        return result
      } catch (e) {
        const code = codeOf(e)
        return { error: errors[code === 'PI_FAILED' ? 'MODEL_FAILED' : code] }
      } finally {
        changingModel = false
        emit()
      }
    })
    ipcMain.on('stop-library', (event, id) => {
      if (trusted(event)) modelCalls.get(id)?.abort()
    })
    ipcMain.handle(
      'library',
      async (event, x: import('../shared/composition.ts').LibraryRequest, callId?: string) => {
        const s = link.snapshot,
          generation = link.generation
        const valid = () =>
          trusted(event) &&
          link.online &&
          generation === link.generation &&
          !choosing &&
          !changingModel
        if (
          !valid() ||
          !s?.library ||
          x?.op !== 'library' ||
          x.epoch !== s.epoch ||
          x.workspaceId !== s.workspaceId ||
          x.version !== s.library.version
        )
          return { error: errors.PACK_CONFLICT }
        const controller = new AbortController()
        const model = x.action?.type === 'ask' || x.action?.type === 'plan'
        if (model) {
          callId ??= randomUUID()
          if (typeof callId !== 'string' || !/^[a-f0-9-]{36}$/.test(callId) || modelCalls.has(callId))
            return { error: errors.DENIED }
          modelCalls.set(callId, controller)
        }
        try {
          const a = x.action
          if (a.type === 'remove' || a.type === 'disableAll' || a.type === 'defaults') {
            const remove = a.type === 'remove'
            const name = remove
              ? s.library.entries.find((p) => a.type === 'remove' && p.id === a.id && !p.removed)
                  ?.name
              : undefined
            if (remove && !name) fail('DISABLED')
            const response = await dialog.showMessageBox(win, {
              message: remove
                ? '从全部工作区移除「' + name + '」？'
                : a.type === 'defaults'
                  ? '恢复默认能力？'
                  : '只保留能力管理器？',
              detail: remove
                ? '项目目录和内容将保留。可从回收站恢复，恢复后需重新启用。'
                : '内置入口影响全部工作区。当前工作区将停用自建包并关闭组合工具授权。已保存的工程和产物保留，停用会撤销相关任务。',
              buttons: [
                '取消',
                remove ? '移至回收站' : a.type === 'defaults' ? '恢复默认' : '全部停用',
              ],
              defaultId: 0,
              cancelId: 0,
            })
            if (response.response !== 1) return { cancelled: true }
            if (!valid()) fail('CHANGED')
          }
          if (x.action.type === 'publish') {
            if (s.directory === scratch) fail('DENIED')
            const who =
              x.action.source === 'reply'
                ? '本条回复'
                : s.library.entries.find(
                    (e) => e.enabled && x.action.type === 'publish' && e.id === x.action.id,
                  )?.name
            if (!who) fail('DENIED')
            const answer = await dialog.showMessageBox(win, {
              message: '发布到当前工作区素材？',
              detail:
                who +
                ' · ' +
                (x.action.source === 'sheet'
                  ? '包含已保存的全部内容和对话。'
                  : '仅保存这条文字回复。'),
              buttons: ['取消', '保存到素材'],
              cancelId: 0,
              defaultId: 0,
            })
            if (answer.response !== 1) return {}
            if (!valid()) fail('CHANGED')
          }
          const r = await request(s.directory, x, { summary: true, signal: controller.signal })
          if (!valid()) fail('CHANGED')
          if (x.action.type === 'reveal') {
            if (!r.libraryResult?.output) fail('PACK_STORAGE')
            shell.showItemInFolder(r.libraryResult.output)
          }
          if (r.snapshot.library?.version !== s.library.version) await refresh()
          return r.libraryResult ?? {}
        } catch (e) {
          await refresh()
          return { error: errors[codeOf(e)] }
        } finally {
          if (model && callId) modelCalls.delete(callId)
        }
      },
    )
    ipcMain.handle('extension', (event, data) => {
      if (!trusted(event) || !link.online || !link.snapshot) return { error: errors.DENIED }
      const connection = link.generation
      return views.dispatch(
        link.snapshot,
        data,
        () =>
          connection === link.generation && !win.isDestroyed() && trusted(event)
            ? link.snapshot
            : undefined,
        link.snapshot.directory === scratch,
        async (title, input) => {
          const choice = await dialog.showMessageBox(win, {
            message: title + ' · 发布到当前工作区？',
            detail: input,
            buttons: ['取消', '授权发布'],
            defaultId: 0,
            cancelId: 0,
          })
          return choice.response === 1
        },
      )
    })
    ipcMain.on('dirty', (event, v) => {
      if (trusted(event)) dirty = v === true
    })
    ipcMain.handle('refresh', (event) => {
      if (trusted(event)) {
        sentTurns = undefined
        return refresh()
      }
    })
    ipcMain.handle('choose', async (event, target: Destination) => {
      if (!trusted(event) || choosing || changingModel || changingVideo || closingVideo) return
      choosing = true
      try {
        if (target === 'temporary') {
          return await temporary()
        }
        if (target !== 'open' && target !== 'create') {
          if (target && typeof target === 'object' && 'createAtMissing' in target) {
            const missing = link.missingWorkspace
            if (missing?.request === target.createAtMissing) return await attach(missing.directory, true)
            return
          }
          if (target && typeof target === 'object' && 'newName' in target) {
            const n = target.newName
            if (
              typeof n !== 'string' ||
              !n.trim() ||
              n !== n.trim() ||
              n.length > 60 ||
              n.startsWith('.') ||
              /[\\/:\x00-\x1f]/.test(n)
            )
              return
            const parent = join(fs.realpathSync(homedir()), 'Taichu')
            const root = join(parent, 'Workspaces')
            try {
              for (const path of [parent, root]) {
                if (!fs.existsSync(path)) fs.mkdirSync(path, { mode: 0o700 })
                if (!fs.lstatSync(path).isDirectory()) fail('DENIED')
              }
              const path = join(root, n)
              fs.mkdirSync(path, { mode: 0o700 })
              return await attach(path, true)
            } catch {
              notice = '无法新建工作区，请检查目录权限或更换名称。'
              emit()
              return
            }
          }
          const entry = recent.find(
            (item) =>
              item.workspaceId === target?.workspaceId && item.directory === target?.directory,
          )
          if (!entry) return
          return await attach(entry.directory, false, entry.workspaceId)
        }
        const create = target === 'create'
        const choice = await dialog.showOpenDialog(win, {
          title: create ? '选择新工作区目录' : '打开太初工作区',
          properties: create ? ['openDirectory', 'createDirectory'] : ['openDirectory'],
        })
        if (!choice.canceled && choice.filePaths[0])
          return await attach(choice.filePaths[0], create)
      } finally {
        choosing = false
      }
    })
    ipcMain.handle(
      'chat',
      async (event, target: Workspace, x: ChatRequest | StopChat): Promise<ChatResult> => {
        const s = link.snapshot
        if (
          !trusted(event) ||
          !s ||
          !link.online ||
          choosing ||
          target?.directory !== s.directory ||
          target.workspaceId !== s.workspaceId ||
          x?.workspaceId !== s.workspaceId ||
          x.epoch !== s.epoch ||
          (x.op !== 'chat' && x.op !== 'stopChat')
        )
          return { error: errors.DENIED }
        const connection = link.generation
        const approval = approvals.current(s)
        if (x.op === 'chat') {
          if (s.library?.hidden.includes('home')) return { error: errors.DISABLED }
          if (
            x.personalization !== undefined &&
            (!personalization?.enabled || x.personalization !== personalization.text)
          )
            return { error: '个性化设置已变化，请核对后重新发送。' }
          if (!s.approvalSupported) return { error: '当前 Core 不支持批准策略，请重启工作区。' }
          if (x.approval !== undefined || x.approvalVersion !== approval.version)
            return { error: errors.CHAT_CHANGED }
          x = { ...x, approval: approval.mode }
        }
        const { view, finished, live } = chatEditorBridge(
          win,
          x,
          () =>
            connection === link.generation &&
            !win.isDestroyed() &&
            trusted(event) &&
            approvals.current(link.snapshot) === approval,
          trusted,
        )
        const relayFailure = models.watchFailure()
        const sameModel = () =>
          live() &&
          x.op === 'chat' &&
          !!s.agent &&
          matchesModel(s.agent) &&
          x.modelGeneration === link.snapshot?.modelGeneration
        try {
          const {
            offer,
            modelResponded,
            createdStudio,
            studioProjectId,
            studioConversation,
            studioNext,
          } = await request(s.directory, x, {
            summary: true,
            stream: (delta) => {
              if (live()) win.webContents.send('chat-delta', x.id, delta)
            },
            creationProgress: (progress) => {
              if (live()) win.webContents.send('chat-creation-progress', x.id, progress)
            },
            view,
          })
          if (!live()) fail('CHANGED')
          if (x.op === 'chat') {
            if (sameModel() && modelResponded === true) models.connection(true)
            await refresh()
          }
          return {
            offer,
            createdStudio: live() ? createdStudio : undefined,
            studioProjectId: live() ? studioProjectId : undefined,
            studioConversation: live() ? studioConversation : undefined,
            studioNext: sameModel() ? studioNext : undefined,
          }
        } catch (e) {
          const code = codeOf(e)
          if (code === 'CHAT_WAIT') return { deferred: true }
          if (sameModel() && (code === 'PI_FAILED' || code === 'TIMEOUT')) {
            models.connection(false)
            const reason = relayFailure?.()
            const settings = { page: 'models' as const, id: models.settings.active }
            if (reason) return { error: reason, settings }
            if (code === 'TIMEOUT') return { error: '模型响应超时，请重试或切换模型。', settings }
            if (s.agent?.name === 'Codex')
              return {
                error: 'Codex 未返回有效结果，请检查 Magpie 和 Codex CLI。',
                settings: { page: 'agents' },
              }
            if (relayFailure)
              return { error: '模型未返回有效回复，请检查服务或切换模型。', settings }
            return { error: errors[code], settings: { page: 'agents' } }
          }
          return { error: code === 'CANCELLED' ? '已停止回复' : errors[code] }
        } finally {
          finished.abort()
        }
      },
    )
    ipcMain.handle('thread', async (event, target: Workspace, x: ThreadChange) => {
      const group = archives.get(target?.directory)
      if (
        !trusted(event) ||
        choosing ||
        !group ||
        x?.op !== 'thread' ||
        target.workspaceId !== group.workspaceId ||
        x.workspaceId !== group.workspaceId ||
        x.epoch !== group.epoch
      )
        return { error: errors.DENIED }
      try {
        if (group.directory === link.snapshot?.directory) {
          if (!link.online) fail('OFFLINE')
          await request(group.directory, x, { summary: true })
          await refresh()
        } else {
          // An inactive workspace's Core may have exited. Revalidate the exact archive before writing.
          const entry = group.entries.find((t) => t.id === x.thread)
          if (
            !entry ||
            entry.last !== x.last ||
            (entry.at ?? null) !== x.expectedArchivedAt ||
            !x.archived ||
            (x.action !== 'restore' && x.action !== 'delete')
          )
            fail('DENIED')
          const current = await open(group.directory)
          if (current.workspaceId !== group.workspaceId || current.directory !== group.directory)
            fail('CHANGED')
          indexArchives(current)
          emit()
          if (current.archivedAt?.[x.thread] !== entry.at) fail('CHAT_CHANGED')
          const result = await request(group.directory, { ...x, epoch: current.epoch })
          indexArchives(result.snapshot)
          emit()
        }
        return {}
      } catch (e) {
        return { error: errors[codeOf(e)] }
      }
    })
    ipcMain.handle(
      'save',
      async (event, target: Workspace, id, base, text, useInChat?: boolean) => {
        if (!trusted(event) || !link.snapshot || !link.online || choosing)
          return { error: errors.OFFLINE }
        if (
          target?.workspaceId !== link.snapshot.workspaceId ||
          target?.directory !== link.snapshot.directory
        )
          return { error: errors.CHANGED }
        const { directory, workspaceId } = link.snapshot
        const connection = link.generation
        try {
          const current = (await request(directory, { op: 'open' }, { summary: true })).snapshot
          if (
            connection !== link.generation ||
            current.workspaceId !== workspaceId ||
            current.epoch !== link.snapshot?.epoch
          )
            fail('CHANGED')
          const result = await request(
            directory,
            {
              op: 'save',
              workspaceId,
              id,
              base,
              goal: { text },
              useInChat,
            },
            { summary: true },
          )
          await refresh()
          return { revision: result.receipt.revision }
        } catch (e) {
          await refresh()
          return { error: errors[codeOf(e)] }
        }
      },
    )
    win.on('focus', () => {
      if (!choosing && !changingModel) void refresh()
    })
    win.on('close', (e) => {
      if (closingVideo || !discard()) {
        e.preventDefault()
        return
      }
      if (!videoModels.closingRequired) return
      e.preventDefault()
      closingVideo = true
      void videoModels.close(bindCurrentWan).then(async (error) => {
        if (win.isDestroyed()) return
        if (error) {
          await dialog.showMessageBox(win, { type: 'info', message: error, buttons: ['返回太初'] })
        } else {
          dirty = false
        }
        closingVideo = false
        if (!error) win.close()
      })
    })
    win.on('closed', () => {
      link.close()
      app.quit()
    })
    await win.loadURL(page)
    if (process.argv[2] && !process.argv[2].startsWith('--')) await attach(process.argv[2])
    else await temporary()
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
