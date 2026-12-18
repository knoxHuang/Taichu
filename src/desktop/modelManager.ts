import { root, models, pi, installed, launch } from './mlx.ts'
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join, basename, isAbsolute } from 'node:path'

import { modelEndpoint, selectModel } from '../shared/piRuntime.ts'
import { validEndpoint, tokenCount, fail, type ModelEndpoint } from '../shared/protocol.ts'
import type { ModelSettings } from './bridge.ts'
import {
  compatible,
  runnersFor,
  modelLabel,
  type Runner,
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
import { scanAgents } from '../shared/agentInstall.ts'
import { listModels, relay, magpieAvailable } from './modelService.ts'

type Stored = Profile & { encrypted?: string; serviceId?: string; contextWindow?: number }
type Library = {
  version: 2
  runner?: Runner
  selected?: string
  profiles: Stored[]
  folders?: { id: string; dir: string }[]
}
type Connection = {
  contextWindow?: number
  endpoint: ModelEndpoint
  stop: () => void
  failure?: () => string
  watchFailure?: () => () => string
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
    (raw.runner !== undefined && raw.runner !== 'pi' && raw.runner !== 'codex') ||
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
        (p.serviceId !== undefined && !/^[a-f0-9-]{36}$/.test(p.serviceId)) ||
        !Object.hasOwn(services, p.provider) ||
        (p.provider === 'Magpie' && serviceURL(p.baseUrl)?.remote !== false) ||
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
  let agents: ModelSettings['agents'] = []
  let runner: Runner = 'pi'
  let catalog: { source: string; windows: Map<string, number | undefined> } | undefined
  const refreshAgents = async () => {
    agents = await scanAgents(process.env.TAICHU_PI_DIR || pi)
  }
  const available = (id: Runner) => agents.some((a) => a.id === id && a.installed && !a.issue)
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
    ...library.profiles.map(({ id, name, provider, baseUrl, modelId, encrypted, serviceId }) => ({
      serviceId: serviceId ?? id,
      id,
      name,
      provider,
      baseUrl,
      modelId,
      custom: true,
      hasKey: !!encrypted,
      remote: provider === 'Magpie' || !!serviceURL(baseUrl)?.remote,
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
  async function start(id: string, agent: Runner): Promise<Connection> {
    const entry = entries().find((m) => m.id === id)
    if (!entry || !compatible(agent, entry) || !available(agent)) fail('MODEL_FAILED')
    if (id === 'env' && override && validEndpoint(initial))
      return { endpoint: initial, stop: () => {} }
    const folder = library.folders?.find((f) => f.id === id)
    if (folder || (id.startsWith('mlx:') && local.includes(id.slice(4)))) {
      const { service, endpoint, contextWindow } = folder
        ? await launch(basename(folder.dir), folder.dir)
        : await launch(id.slice(4))
      const connection = {
        contextWindow,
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
    return relay(
      profile,
      profile.provider === 'Magpie' ? 'magpie-taichu' : await decode(profile),
      agent,
    )
  }
  async function init() {
    try {
      library = readLibrary(file)
    } catch {
      invalid = true
      warning = '模型配置文件无法读取。已保留原文件并停止写入。'
    }
    await refreshAgents()
    if (override) {
      if (validEndpoint(initial)) active = 'env'
      return
    }
    if (!invalid && !available('pi') && !available('codex'))
      warning = '尚无可用 Agent。请在 Agent 设置中检查安装。'
    process.env.TAICHU_PI_DIR = pi
    const selected = library.selected ?? (local.length ? 'mlx:' + local[0] : undefined)
    if (!selected) return
    try {
      const chosen = library.runner ?? 'pi'
      activate(selected, await start(selected, chosen))
      void recoverWindow()
    } catch {
      warning = '未能启动已保存的模型。请选择其他模型或检查配置。'
    }
  }

  // Older Magpie profiles lack capacity. Read local metadata without delaying activation.
  async function recoverWindow() {
    const connection = running
    const profile = library.profiles.find((p) => p.id === active)
    if (
      !connection ||
      connection.contextWindow ||
      profile?.provider !== 'Magpie' ||
      tokenCount(profile.contextWindow)
    )
      return
    if (!(await magpieAvailable(profile.baseUrl)) || running !== connection) return
    const list = await listModels(profile.baseUrl, 'magpie-taichu').catch(() => undefined)
    const limit = list?.windows?.get(profile.modelId)
    if (limit && running === connection && library.profiles.includes(profile)) {
      connection.contextWindow = limit
      changed()
    }
  }
  function activate(id: string, connection: Connection) {
    selectModel(connection.endpoint)
    if (running !== connection) running?.stop()
    running = connection
    active = id
    runner = connection.endpoint.agent ?? 'pi'
    health = 'unknown'
    if (!invalid) warning = undefined
  }
  async function action(
    x: ModelAction,
    connect: (endpoint: ModelEndpoint, apply: boolean) => Promise<void>,
    approve: (base: string, op: 'list' | 'probe' | 'check') => Promise<boolean>,
    pickFolder: () => Promise<string | undefined>,
  ): Promise<ModelResult> {
    if (!x || typeof x !== 'object') fail('INVALID_INPUT')
    let candidate: Connection | undefined
    try {
      if (x.op === 'scan') {
        await refreshAgents()
        if (active && !available(runner)) health = 'offline'
        if ((available('pi') || available('codex')) && !invalid && !active) warning = undefined
        return {}
      }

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
        if (
          !d ||
          typeof d.id !== 'string' ||
          typeof d.name !== 'string' ||
          typeof d.modelId !== 'string' ||
          typeof d.provider !== 'string' ||
          !Object.hasOwn(services, d.provider) ||
          (d.key !== undefined && typeof d.key !== 'string') ||
          (d.clearKey !== undefined && typeof d.clearKey !== 'boolean')
        )
          fail('INVALID_INPUT')
        const previous = library.profiles.find((p) => p.id === d.id)
        if (d.id && !previous) fail('INVALID_INPUT')
        const url = serviceURL(d.baseUrl)
        if (!url || (d.provider === '本机服务' && url.remote))
          return { error: '请使用 HTTPS 服务地址。本机服务也支持 HTTP。' }
        const magpie = d.provider === 'Magpie'
        if (magpie && (url.remote || new URL(url.base).pathname !== '/v1' || d.key))
          return { error: '请填写本机 Magpie 的 /v1 地址。' }
        const modelId = d.modelId.trim()
        const name = d.name.trim() || modelLabel(modelId)
        if (x.op !== 'list' && (!validModelId(modelId) || !validName(name)))
          return { error: '请检查模型 ID 和显示名称。' }
        const profile: Stored = {
          id: previous?.id ?? randomUUID(),
          provider: d.provider,
          name,
          modelId,
          baseUrl: url.base,
        }
        const keep = previous?.encrypted && !d.clearKey && !d.key && !magpie
        if (keep && previous.baseUrl !== url.base)
          return { error: '地址已改变，请重新输入 API Key 或清除原密钥。' }
        if (d.key && !/^[!-~]{1,4096}$/.test(d.key)) return { error: 'API Key 格式无效。' }
        const key = magpie ? 'magpie-taichu' : keep ? await decode(previous) : (d.key ?? '')
        const source = createHash('sha256')
          .update(JSON.stringify([profile.provider, url.base, key]))
          .digest('hex')
        const group = previous?.serviceId ?? previous?.id ?? profile.id
        const old = library.profiles.filter((p) => (p.serviceId ?? p.id) === group)
        const same =
          previous?.baseUrl === url.base &&
          previous.provider === profile.provider &&
          !d.key &&
          !d.clearKey
        const listed = (id: string) =>
          (catalog?.source === source && catalog.windows.has(id)) ||
          (same && old.some((p) => p.modelId === id))
        if (x.op === 'list') {
          catalog = undefined
          if (url.remote && !(await approve(url.base, 'list'))) return { error: '已取消请求。' }
          if (magpie && !(await magpieAvailable(url.base)))
            return { error: '未连接到 Magpie，请启动网关后重试。' }
          try {
            const result = await listModels(url.base, key)
            if (!result.ids) return result
            catalog = { source, windows: result.windows }
            return { ids: result.ids }
          } catch {
            return { error: '无法获取模型列表，请检查服务地址或重试。' }
          }
        }
        if (!listed(modelId)) return { error: '请重新获取列表并选择模型。' }
        if (x.op === 'save') {
          if (invalid) fail('IO')
          const ids = d.selected ?? [modelId]
          if (
            !Array.isArray(ids) ||
            !ids.includes(modelId) ||
            new Set(ids).size !== ids.length ||
            !ids.every((id) => validModelId(id) && listed(id))
          )
            return { error: '请从服务列表中选择模型。' }
          if (
            d.aliases !== undefined &&
            (!d.aliases ||
              typeof d.aliases !== 'object' ||
              Array.isArray(d.aliases) ||
              Object.entries(d.aliases).some(
                ([id, value]) =>
                  !ids.includes(id) ||
                  typeof value !== 'string' ||
                  (value !== '' && !validName(value)),
              ))
          )
            fail('INVALID_INPUT')
          if (keep) profile.encrypted = previous.encrypted
          else if (d.key) {
            if (!(await vault.isAsyncEncryptionAvailable()))
              return { error: '系统密钥存储不可用，未保存配置。' }
            const cipher = await vault.encryptStringAsync(
              JSON.stringify({ base: url.base, key: d.key }),
            )
            profile.encrypted = cipher.toString('base64')
          }
          const rows = ids.map((id) => {
            const item = old.find((p) => p.modelId === id)
            return {
              ...profile,
              serviceId: group,
              id: item?.id ?? (!previous && id === modelId ? profile.id : randomUUID()),
              modelId: id,
              contextWindow:
                catalog?.source === source
                  ? catalog.windows.get(id)
                  : same
                    ? tokenCount(item?.contextWindow)
                    : undefined,
              name:
                d.aliases && Object.hasOwn(d.aliases, id)
                  ? d.aliases[id].trim() || modelLabel(id)
                  : id === modelId
                    ? name
                    : (item?.name ?? modelLabel(id)),
            }
          })
          const profiles = library.profiles.filter((p) => !old.includes(p)).concat(rows)
          const current = old.find((p) => p.id === active)
          if (current) {
            const next = rows.find((p) => p.id === active)
            if (!next || !compatible(runner, next))
              return { error: '请先切换到其他模型，再移除或更换当前模型。' }
            if (!same || current.name !== next.name) {
              candidate = await relay(next, key, runner)
              await connect(candidate.endpoint, true)
              activate(next.id, candidate)
            }
          }
          try {
            persist({ ...library, profiles })
          } catch {
            if (!candidate) fail('IO')
            library = { ...library, profiles }
            warning = '本次已应用，但更新后的配置未能保存。'
          }
          return { saved: rows.find((p) => p.modelId === modelId)!.id }
        }
        const supported = runnersFor(agents, profile, runner)
        const probeRunner = x.agent ?? supported[0]
        if (!probeRunner || !supported.includes(probeRunner))
          return { error: '没有可用于测试的 Agent，请在 Agent 设置中检查安装。' }
        if ((url.remote || magpie) && !(await approve(url.base, 'probe')))
          return { error: '已取消请求。' }
        candidate = await relay(profile, key, probeRunner)
        await connect(candidate.endpoint, false)
        return {}
      }
      if (x.op !== 'check' && x.op !== 'use') fail('INVALID_INPUT')
      const entry = entries().find((p) => p.id === x.id)
      if (!entry) fail('INVALID_INPUT')
      const agent = x.op === 'use' ? (x.agent ?? runnersFor(agents, entry, runner)[0]) : runner
      if ((agent !== 'pi' && agent !== 'codex') || !available(agent) || !compatible(agent, entry))
        return { error: '当前 Agent 不可用或不支持该模型。请重新扫描。' }
      if (x.op === 'check' && entry.remote && !(await approve(entry.baseUrl ?? entry.name, x.op)))
        return { error: '已取消请求。' }
      candidate =
        active === x.id && runner === agent && running && running.alive?.() !== false
          ? running
          : await start(x.id, agent)
      // Rebind a replacement service before reporting success on the active model.
      const repair = active === x.id && candidate !== running && x.id !== 'env'
      await connect(candidate.endpoint, x.op === 'use' || repair)
      if (candidate.alive?.() === false) fail('MODEL_FAILED')
      if (x.op === 'use' || repair) {
        activate(x.id, candidate)
        void recoverWindow()
        if (!override)
          try {
            persist({ ...library, selected: active, runner })
          } catch {
            warning = '本次已切换，但无法保存启动选择。'
          }
      }
      if (x.op === 'check' && active === x.id) health = 'online'
      return {}
    } catch (e) {
      if (
        x.op === 'check' &&
        x.id === active &&
        !(e instanceof Error && e.message === 'MODEL_BUSY')
      )
        health = 'offline'
      if (candidate?.failure?.()) return { error: candidate.failure() }
      if (x.op === 'probe' && e instanceof Error && e.message === 'MODEL_FAILED')
        return { error: '所选 Agent 未收到有效回复，请核对模型和接口兼容性。' }
      throw e
    } finally {
      if (candidate && candidate !== running) candidate.stop()
    }
  }
  return {
    get settings(): ModelSettings {
      const profile = library.profiles.find((p) => p.id === active)
      const contextWindow = tokenCount(profile?.contextWindow) ?? running?.contextWindow
      return { entries: entries(), active, error: warning, health, agents, runner, contextWindow }
    },
    watchFailure: () => running?.watchFailure?.(),
    connection(ok: boolean) {
      if (ok && health !== 'online') void recoverWindow()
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
