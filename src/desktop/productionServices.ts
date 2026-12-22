import { app, dialog, safeStorage, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import fs from 'node:fs'
import { join } from 'node:path'
import { serviceURL, validModelId, validName } from '../shared/models.ts'
import type { MediaProfile, StudioLink } from '../shared/studio.ts'

type Stored = MediaProfile & { secret?: string }
const kinds = ['image', 'video', 'review']
function path() {
  return join(app.getPath('userData'), 'taichu-production.json')
}
function all(): Stored[] {
  if (!fs.existsSync(path())) return []
  const rows = JSON.parse(fs.readFileSync(path(), 'utf8'))
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (r) =>
        r &&
        validName(r.name) &&
        validModelId(r.model) &&
        typeof r.base === 'string' &&
        serviceURL(r.base)?.base === r.base &&
        kinds.includes(r.kind) &&
        typeof r.id === 'string' &&
        Number.isSafeInteger(r.maxFrames) &&
        typeof r.reference === 'boolean',
    )
  )
    throw Error('模型配置损坏。')
  return rows
}
export function profiles(): MediaProfile[] {
  return all().map(({ id, name, kind, base, model, reference, maxFrames, secret }) => ({
    id,
    name,
    kind,
    base,
    model,
    reference,
    maxFrames,
    hasKey: !!secret,
  }))
}
function store(rows: Stored[]) {
  const tmp = path() + randomUUID()
  try {
    fs.writeFileSync(tmp, JSON.stringify(rows), { flag: 'wx', mode: 0o600, flush: true })
    fs.renameSync(tmp, path())
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
const auth = (key: string): Record<string, string> =>
  key ? { Authorization: 'Bearer ' + key } : {}
function keyOf(row: Stored) {
  if (!row.secret) return ''
  const decoded = JSON.parse(safeStorage.decryptString(Buffer.from(row.secret, 'base64')))
  if (decoded.base !== row.base || typeof decoded.key !== 'string') throw Error('密钥与地址不符。')
  return decoded.key as string
}
async function readBytes(res: Response, max: number) {
  if (!res.ok || !res.body) throw Error('服务没有返回有效结果。')
  const reader = res.body.getReader()
  const parts: Buffer[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(parts)
    if ((size += value.length) > max) {
      await reader.cancel()
      throw Error('响应过大。')
    }
    parts.push(Buffer.from(value))
  }
}
export async function configure(win: BrowserWindow, input: unknown, current: () => boolean) {
  const d = input as Partial<MediaProfile> & { key?: string; remove?: boolean }
  const prev = all().find((x) => x.id === d?.id)
  if ((d?.id || d?.remove === true) && !prev)
    return { error: '连接已被更新，请重新选择。' }
  if (d?.remove === true && prev) {
    if (
      (
        await dialog.showMessageBox(win, {
          message: '移除 ' + prev.name + ' 的连接？',
          detail: '保留工程、候选和已有视频。',
          buttons: ['取消', '移除'],
          cancelId: 0,
          defaultId: 0,
        })
      ).response !== 1
    )
      return { cancelled: true as const }
    if (!current()) return { error: '工作区或能力已更改。' }
    const rows = all()
    if (!rows.some((x) => x.id === prev.id)) return { error: '连接已被更新，请重新选择。' }
    store(rows.filter((x) => x.id !== prev.id))
    return {}
  }
  const url = typeof d?.base === 'string' ? serviceURL(d.base) : undefined
  if (
    !url ||
    !validName(d.name) ||
    !validModelId(d.model) ||
    !d.kind ||
    !kinds.includes(d.kind) ||
    typeof d.key !== 'string' ||
    d.key.length > 4096 ||
    /[\r\n]/.test(d.key)
  )
    return { error: '请填写名称、模型 ID 和正确服务地址。非回环地址必须使用 HTTPS。' }
  const { base } = url,
    kind = d.kind
  if (
    (
      await dialog.showMessageBox(win, {
        message: '检查媒体服务并保存配置？',
        detail:
          base +
          ' · ' +
          d.model +
          '\n只请求能力声明，不附带工程内容。仅支持零服务费的太初媒体协议 v1。',
        buttons: ['取消', '测试并保存'],
        defaultId: 0,
        cancelId: 0,
      })
    ).response !== 1
  )
    return { cancelled: true as const }
  try {
    if (!current()) return { error: '工作区或能力已更改。' }
    const key = d.key || (prev?.base === base ? keyOf(prev) : '')
    const response = await fetch(
      base + '/capabilities?' + new URLSearchParams({ model: d.model }),
      { headers: auth(key), redirect: 'error', signal: AbortSignal.timeout(8000) },
    )
    const data = JSON.parse((await readBytes(response, 16384)).toString())
    if (
      data.protocol !== 'taichu.media/1' ||
      data.model !== d.model ||
      data.kind !== kind ||
      data.fee !== 0 ||
      (kind === 'video' &&
        (!Number.isSafeInteger(data.maxFrames) || data.maxFrames < 1 || data.maxFrames > 15000))
    )
      return { error: '模型、能力或费用声明不匹配，原配置未改变。' }
    if (key && !safeStorage.isEncryptionAvailable()) return { error: '本机密钥库不可用。' }
    const secret = key
      ? safeStorage.encryptString(JSON.stringify({ base, key })).toString('base64')
      : undefined
    const row: Stored = {
      id: randomUUID(),
      kind,
      base,
      model: d.model,
      name: d.name,
      reference: data.reference === true,
      maxFrames: kind === 'video' ? data.maxFrames : 0,
      hasKey: !!key,
      secret,
    }
    if (!current()) return { error: '工作区或能力已更改。' }
    const rows = all()
    if (prev && !rows.some((x) => x.id === prev.id)) return { error: '连接已被更新，请重新选择。' }
    if (rows.length >= 24 && !prev) return { error: '最多保存 24 个服务。' }
    store([...rows.filter((x) => x.id !== prev?.id), row])
    return { preview: row.id }
  } catch {
    return { error: '连接失败。检查协议、地址、凭据与本机密钥库。' }
  }
}

// A short-lived, command-bound bridge. Only the main process can read endpoint secrets.
export async function productionLink(
  win: BrowserWindow,
  ids: string[],
  live: (child?: string) => Promise<boolean>,
) {
  const nonce = randomUUID()
  const selected = all().filter((p) => ids.includes(p.id))
  if (!ids.length || selected.length !== ids.length) throw Error('CHANGED')
  const seen = new Set<string>()
  let closed = false
  const server = createServer(async (req, res) => {
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      if (
        req.method !== 'POST' ||
        req.url !== '/run' ||
        req.headers.authorization !== 'Bearer ' + nonce ||
        req.headers.origin ||
        closed
      )
        throw Error()
      let size = 0
      const parts: Buffer[] = []
      for await (const part of req) {
        if ((size += part.length) > 24 * 1024 * 1024) throw Error()
        parts.push(part)
      }
      const body = JSON.parse(Buffer.concat(parts).toString())
      const row = selected.find((x) => x.id === body.profile && x.kind === body.kind)
      const valid = async () =>
        !closed &&
        !!row &&
        all().some((p) => p.id === row.id && p.model === row.model && p.base === row.base) &&
        (await live(body.id))
      if (!row || !validName(body.id) || seen.has(body.id) || seen.size >= 32 || !(await valid()))
        throw Error()
      const key = keyOf(row)
      if (row.kind === 'video' && (body.frames > row.maxFrames || (body.image && !row.reference)))
        throw Error()
      if (serviceURL(row.base)?.remote) {
        const consent = await dialog.showMessageBox(win, {
          message: '允许本次素材外发？',
          detail: [
            row.base,
            row.model + ' · ' + row.kind + ' · 声明服务费 0',
            String(body.prompt).slice(0, 900),
            body.image ? '参考图 ' + body.sha : '',
            body.audio ? '送审音频和抽帧，版本 ' + body.sha : '',
          ].join('\n'),
          buttons: ['拒绝', '仅本次允许'],
          defaultId: 0,
          cancelId: 0,
        })
        if (consent.response !== 1) {
          res.writeHead(403).end()
          return
        }
      }
      if (!(await valid()) || controller.signal.aborted) throw Error()
      seen.add(body.id)
      const { profile, ...payload } = body
      const response = await fetch(row.base + '/jobs', {
        method: 'POST',
        headers: { ...auth(key), 'Content-Type': 'application/json', 'Idempotency-Key': body.id },
        body: JSON.stringify({ ...payload, model: row.model, maxFee: 0 }),
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(900000)]),
      })
      const result = await readBytes(
        response,
        row.kind === 'video' ? 128 * 1024 * 1024 : row.kind === 'image' ? 8 * 1024 * 1024 : 65536,
      )
      if (!(await valid())) throw Error()
      res.writeHead(200, { 'Content-Length': result.length }).end(result)
    } catch {
      if (!res.writableEnded) res.writeHead(502).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('OFFLINE')
  const stop = () => {
    closed = true
    server.close()
    server.closeAllConnections()
    clearInterval(timer)
  }
  const timer = setInterval(() => {
    void live()
      .then((ok) => {
        if (!ok) stop()
      })
      .catch(stop)
  }, 5000)
  timer.unref()
  return {
    connection: {
      port: addr.port,
      nonce,
      models: selected.map(({ id, model }) => ({ id, model })),
    } satisfies StudioLink,
    stop,
  }
}
