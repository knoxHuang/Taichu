import fs from 'node:fs'
import { checkWan, wanPort } from '../shared/wanService.ts'
import { wanModel, type VideoModelResult, type VideoModelState } from '../shared/videoModels.ts'
import { launchWan, missingWanDependency } from './wanRuntime.ts'
import { profiles } from './productionServices.ts'

type Apply = (port: number | null) => Promise<void>
type Runtime = Awaited<ReturnType<typeof launchWan>>
const incompatible = '请确认 ComfyUI 仅监听本机回环，启用离线模式并禁用自定义节点。'
const offline = '本机服务无响应，请检查是否已启动及端口是否正确。'
const operationBusy = '视频模型操作正在进行。'

export function videoModelManager(file: string, save: (value: unknown) => void) {
  const inherited = wanPort(process.env.TAICHU_COMFY_PORT)
  let connection: VideoModelState['connection'] = inherited
    ? { source: 'external', health: 'unchecked', port: inherited }
    : undefined
  let savedPort: number | undefined
  let preferencesError: string | undefined
  let unreadable = false
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      savedPort = wanPort(raw?.port)
      if (raw?.model !== wanModel.id || typeof raw.port !== 'number' || !savedPort) throw Error()
    }
  } catch {
    savedPort = undefined
    unreadable = true
    preferencesError = '视频模型偏好无法读取。'
  }
  let owned: Runtime | undefined
  let override: number | null | undefined
  let pending: Promise<VideoModelResult> | undefined
  let job: AbortController | undefined

  function state(bindingError?: string): VideoModelState {
    const settings: VideoModelState = {
      model: wanModel.id,
      installed: !missingWanDependency(),
      savedPort,
      connection,
      bindingError,
      preferencesError,
      profiles: [],
    }
    try {
      settings.profiles = profiles()
    } catch {
      settings.profilesError = '无法读取已保存的自定义媒体服务。'
    }
    return settings
  }

  async function execute(action: unknown, apply: Apply, signal: AbortSignal) {
    const { op, model, port: value } = (action ?? {}) as Record<string, unknown>
    if (op === 'disconnect') {
      if (!connection) return
      if ((await owned?.queueBusy()) === true)
        throw Error('本机视频服务还有任务，完成后再停止。')
      await apply(null)
      override = null
      connection = undefined
      const runtime = owned
      owned = undefined
      await runtime?.stop()
      return
    }
    if (op === 'check') {
      if (!connection) throw Error('请先启动或连接本机服务。')
      const { port } = connection
      connection.health = await checkWan(port, signal, owned?.output)
      signal.throwIfAborted()
      if (connection.health !== 'ready')
        throw Error(connection.health === 'offline' ? offline : incompatible)
      await apply(port)
      override = port
      return
    }
    if (model !== wanModel.id || (op !== 'start' && op !== 'connect'))
      throw Error('视频模型或操作无效。')
    if (connection) throw Error('请先停止或断开当前视频服务。')
    if (op === 'connect') {
      const port = typeof value === 'number' ? wanPort(value) : undefined
      if (!port) throw Error('端口须为 1024 至 65535 的整数。')
      const health = await checkWan(port, signal)
      signal.throwIfAborted()
      if (health !== 'ready') throw Error(health === 'offline' ? offline : incompatible)
      await apply(port)
      override = port
      connection = { source: 'external', port, health }
      if (!unreadable) {
        try {
          save({ model, port })
          savedPort = port
          preferencesError = undefined
        } catch {
          preferencesError = '服务已连接，端口偏好未能保存。'
        }
      }
      return
    }
    const runtime = await launchWan({ signal, logToFile: true })
    try {
      signal.throwIfAborted()
      await apply(runtime.port)
    } catch (error) {
      await runtime.stop()
      throw error
    }
    owned = runtime
    override = runtime.port
    connection = { source: 'desktop', port: runtime.port, health: 'ready' }
    void runtime.closed.then(() => {
      if (owned === runtime && connection) connection.health = 'offline'
    })
  }

  function action(
    value: unknown,
    apply: Apply,
    bindingError?: () => string | undefined,
  ): Promise<VideoModelResult> {
    const op = (value as { op?: unknown } | undefined)?.op
    const current = () => state(bindingError?.())
    if (op === 'read') return Promise.resolve({ state: current() })
    if (pending) return Promise.resolve({ state: current(), error: operationBusy })
    const controller = new AbortController()
    job = controller
    pending = execute(value, apply, controller.signal)
      .then(() => ({ state: current() }))
      .catch((error: unknown) => ({
        state: current(),
        error: controller.signal.aborted
          ? '视频模型操作已取消。'
          : error instanceof Error
            ? error.message
            : '视频模型操作失败。',
      }))
      .finally(() => {
        pending = undefined
        job = undefined
      })
    return pending
  }

  return {
    action,
    get override() {
      return override
    },
    get closingRequired() {
      return !!owned || !!pending
    },
    async close(apply: Apply) {
      job?.abort()
      await pending
      if (owned) return (await action({ op: 'disconnect' }, apply)).error
    },
  }
}
