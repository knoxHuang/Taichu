import { root, models, pi, installed, launch } from './mlx.ts'
import { randomUUID } from 'node:crypto'
import { readdirSync, existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join, basename, isAbsolute } from 'node:path'

import { modelEndpoint, selectModel } from '../shared/piRuntime.ts'
import { validEndpoint, fail, type ModelEndpoint } from '../shared/protocol.ts'
import type { ModelSettings } from './bridge.ts'
import {
  type ModelDraft,
  type Profile,
  type ModelEntry,
  type ModelAction,
  type ModelResult,
  validName,
  validModelId,
  services,
  serviceURL,
} from '../shared/models.ts'
import { listModels, relay } from './modelService.ts'

type Stored = Profile & { encrypted?: string }
type Library = {
  version: 2
  selected?: string
  profiles: Stored[]
  folders?: { id: string; dir: string }[]
}
type Connection = {
  endpoint: ModelEndpoint
  stop: () => void
  failure?: () => string
  alive?: () => boolean
}
type Vault = Pick<
  Electron.SafeStorage,
  'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'
>

function readLibrary(file: string): Library {
  const empty: Library = { version: 2, profiles: [] }
  if (!existsSync(file)) return empty
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  if (raw?.local && typeof raw.local === 'string') return { ...empty, selected: 'mlx:' + raw.local }
  if (validEndpoint(raw?.external)) {
    const { port, name, modelId } = raw.external
    const id = randomUUID()
    return {
      version: 2,
      selected: id,
      profiles: [
        { id, provider: '本机服务', baseUrl: 'http://127.0.0.1:' + port + '/v1', name, modelId },
      ],
    }
  }
  if (
    raw?.version !== 2 ||
    (raw.folders !== undefined &&
      (!Array.isArray(raw.folders) ||
        raw.folders.some(
          (m: { id: string; dir: string }) =>
            !m ||
            typeof m.dir !== 'string' ||
            !isAbsolute(m.dir) ||
            !validName(basename(m.dir)) ||
            !/^folder:[a-f0-9-]{36}$/.test(m.id),
        ))) ||
    !Array.isArray(raw.profiles) ||
    raw.profiles.some(
      (p: Stored) =>
        !p ||
        typeof p.id !== 'string' ||
        !/^[a-f0-9-]{36}$/.test(p.id) ||
        !Object.hasOwn(services, p.provider) ||
        typeof p.baseUrl !== 'string' ||
        !validName(p.name) ||
        !validModelId(p.modelId) ||
        serviceURL(p.baseUrl)?.base !== p.baseUrl ||
        (p.encrypted !== undefined && typeof p.encrypted !== 'string'),
    )
  )
    throw Error('INVALID')
  return raw
}

export function modelManager(file: string, vault: Vault, changed = () => {}) {
  let health: ModelSettings['health'] = 'unknown'
  const local = existsSync(root)
    ? readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && installed(d.name))
        .map((d) => d.name)
        .sort((a, b) => Number(b === models[0]) - Number(a === models[0]))
    : []
  let library: Library = { version: 2, profiles: [] }
  let active: string | undefined, running: Connection | undefined, warning: string | undefined
  let invalid = false
  const override = !!(process.env.TAICHU_PI_PORT || process.env.TAICHU_PI_DIR)
  const initial = modelEndpoint()
  const entries = (): ModelEntry[] => [
    ...local.map((name) => ({
      id: 'mlx:' + name,
      provider: 'MLX',
      name,
      modelId: name,
      remote: false,
    })),
    ...(library.folders ?? []).map(({ id, dir }) => ({
      id,
      name: basename(dir),
      provider: 'MLX',
      modelId: basename(dir),
      imported: true,
      remote: false,
    })),
    ...(override && validEndpoint(initial)
      ? [
          {
            id: 'env',
            provider: '环境配置',
            name: initial.name,
            modelId: initial.modelId,
            remote: !!initial.remote,
          },
        ]
      : []),
    ...library.profiles.map(({ id, name, provider, baseUrl, modelId, encrypted }) => ({
      id,
      name,
      provider,
      baseUrl,
      modelId,
      custom: true,
      hasKey: !!encrypted,
      remote: !!serviceURL(baseUrl)?.remote,
    })),
  ]
  function persist(next: Library) {
    if (invalid) throw Error('IO')
    const temp = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true })
      renameSync(temp, file)
      library = next
    } finally {
      rmSync(temp, { force: true })
    }
  }
  async function decode(profile: Stored) {
    if (!profile.encrypted) return ''
    const plain = JSON.parse(
      (await vault.decryptStringAsync(Buffer.from(profile.encrypted, 'base64'))).result,
    )
    if (plain.base !== profile.baseUrl || typeof plain.key !== 'string') throw Error('DENIED')
    return plain.key as string
  }
  async function start(id: string): Promise<Connection> {
    if (id === 'env' && override && validEndpoint(initial))
      return { endpoint: initial, stop: () => {} }
    const folder = library.folders?.find((f) => f.id === id)
    if (folder || (id.startsWith('mlx:') && local.includes(id.slice(4)))) {
      const { service, endpoint } = folder
        ? await launch(basename(folder.dir), folder.dir)
        : await launch(id.slice(4))
      const connection = {
        endpoint,
        stop: () => service.kill(),
        alive: () => service.exitCode === null && !service.signalCode,
      }
      service.once('exit', () => {
        if (running === connection) {
          health = 'offline'
          changed()
        }
      })
      return connection
    }
    const profile = library.profiles.find((p) => p.id === id)
    if (!profile) throw Error('INVALID_INPUT')
    return relay(profile, await decode(profile))
  }
  async function init() {
    try {
      library = readLibrary(file)
    } catch {
      invalid = true
      warning = '模型配置文件无法读取。已保留原文件并停止写入。'
    }
    if (override) {
      if (validEndpoint(initial)) active = 'env'
      return
    }
    if (!existsSync(join(pi, 'dist/bundle/cli.js'))) {
      warning = '未找到 Pi。请检查本机安装。'
      return
    }
    process.env.TAICHU_PI_DIR = pi
    const selected = library.selected ?? (local.length ? 'mlx:' + local[0] : undefined)
    if (!selected) return
    try {
      running = await start(selected)
      selectModel(running.endpoint)
      active = selected
    } catch {
      warning = '未能启动已保存的模型。请选择其他模型或检查配置。'
    }
  }

  function activate(id: string, connection: Connection) {
    selectModel(connection.endpoint)
    if (running !== connection) running?.stop()
    running = connection
    active = id
    health = 'online'
    if (!invalid) warning = undefined
  }
  async function action(
    x: ModelAction,
    test: (endpoint: ModelEndpoint, apply: boolean) => Promise<void>,
    approve: (base: string, op: ModelAction['op']) => Promise<boolean>,
    pickFolder: () => Promise<string | undefined>,
  ): Promise<ModelResult> {
    if (!x || typeof x !== 'object') fail('INVALID_INPUT')
    let candidate: Connection | undefined
    try {
      if (x.op === 'folder') {
        const dir = await pickFolder()
        if (!dir) return { cancelled: true }
        if (!installed(basename(dir), dir))
          return {
            error: '请选择包含 MLX 权重、config.json 和 tokenizer_config.json 的模型文件夹。',
          }
        if (
          local.some((name) => join(root, name) === dir) ||
          library.folders?.some((m) => m.dir === dir)
        )
          return { error: '这个模型目录已添加。' }
        const id = 'folder:' + randomUUID()
        persist({ ...library, folders: [...(library.folders ?? []), { id, dir }] })
        return { saved: id }
      }
      if (x.op === 'remove') {
        if (active === x.id) return { error: '请先切换到其他模型，再移除此配置。' }
        if (
          !library.profiles.some((p) => p.id === x.id) &&
          !library.folders?.some((f) => f.id === x.id)
        )
          fail('INVALID_INPUT')
        persist({
          ...library,
          folders: library.folders?.filter((m) => m.id !== x.id),
          profiles: library.profiles.filter((p) => p.id !== x.id),
          selected: library.selected === x.id ? undefined : library.selected,
        })
        return {}
      }
      if (x.op === 'save' || x.op === 'list' || x.op === 'probe') {
        const d: ModelDraft = x.draft
        if (!d || !Object.hasOwn(services, d.provider)) fail('INVALID_INPUT')
        const previous = library.profiles.find((p) => p.id === d.id)
        if (d.id && !previous) fail('INVALID_INPUT')
        const url = serviceURL(d.baseUrl)
        if (!url || (d.provider === '本机服务' && url.remote))
          return { error: '请使用 HTTPS 服务地址。本机服务也支持 HTTP。' }
        const modelId = d.modelId.trim()
        const name = d.name.trim() || modelId
        if (x.op !== 'list' && (!validModelId(modelId) || !validName(name)))
          return { error: '请检查模型 ID 和显示名称。' }
        const profile: Stored = {
          id: previous?.id ?? randomUUID(),
          provider: d.provider,
          name,
          modelId,
          baseUrl: url.base,
        }
        const keep = previous?.encrypted && !d.clearKey && !d.key
        if (keep && previous.baseUrl !== url.base)
          return { error: '地址已改变，请重新输入 API Key 或清除原密钥。' }
        if (d.key && !/^[!-~]{1,4096}$/.test(d.key)) return { error: 'API Key 格式无效。' }
        if (x.op === 'save') {
          if (invalid) fail('IO')
          if (keep) profile.encrypted = previous.encrypted
          else if (d.key) {
            if (!(await vault.isAsyncEncryptionAvailable()))
              return { error: '系统密钥存储不可用，未保存配置。' }
            const cipher = await vault.encryptStringAsync(
              JSON.stringify({ base: url.base, key: d.key }),
            )
            profile.encrypted = cipher.toString('base64')
          }
          const profiles = previous
            ? library.profiles.map((p) => (p.id === previous.id ? profile : p))
            : [...library.profiles, profile]
          if (previous && previous.id === active) {
            if (url.remote && !(await approve(url.base, 'use'))) return { error: '已取消切换。' }
            candidate = await relay(profile, await decode(profile))
            await test(candidate.endpoint, true)
            activate(profile.id, candidate)
            try {
              persist({ ...library, profiles })
            } catch {
              library = { ...library, profiles }
              warning = '本次已切换，但更新后的配置未能保存。'
            }
          } else persist({ ...library, profiles })
          return { saved: profile.id }
        }
        if (url.remote && !(await approve(url.base, x.op))) return { error: '已取消请求。' }
        const key = keep ? await decode(previous) : (d.key ?? '')
        if (x.op === 'list') {
          try {
            return await listModels(url.base, key)
          } catch {
            return { error: '无法获取模型列表，请检查地址或手动填写模型 ID。' }
          }
        }
        candidate = await relay(profile, key)
        await test(candidate.endpoint, false)
        return {}
      }
      if (x.op !== 'check' && x.op !== 'use') fail('INVALID_INPUT')
      const entry = entries().find((p) => p.id === x.id)
      if (!entry) fail('INVALID_INPUT')
      if (entry.remote && !(await approve(entry.baseUrl!, x.op))) return { error: '已取消请求。' }
      candidate =
        active === x.id && running && running.alive?.() !== false ? running : await start(x.id)
      // Rebind a replacement service before reporting success on the active model.
      const repair = active === x.id && candidate !== running && x.id !== 'env'
      await test(candidate.endpoint, x.op === 'use' || repair)
      if (candidate.alive?.() === false) fail('MODEL_FAILED')
      if (x.op === 'check' && active === x.id && !repair) health = 'online'
      if (x.op === 'use' || repair) {
        activate(x.id, candidate)
        if (!override)
          try {
            persist({ ...library, selected: active })
          } catch {
            warning = '本次已切换，但无法保存启动选择。'
          }
      }
      return {}
    } catch (e) {
      if (
        x.op === 'check' &&
        x.id === active &&
        !(e instanceof Error && e.message === 'MODEL_BUSY')
      )
        health = 'offline'
      if (candidate?.failure?.()) return { error: candidate.failure() }
      throw e
    } finally {
      if (candidate && candidate !== running) candidate.stop()
    }
  }
  return {
    get settings(): ModelSettings {
      return { entries: entries(), active, error: warning, health }
    },
    connection(ok: boolean) {
      health = ok ? 'online' : 'offline'
      changed()
    },
    init,
    action,
    stop: () => {
      const old = running
      running = undefined
      old?.stop()
    },
  }
}
