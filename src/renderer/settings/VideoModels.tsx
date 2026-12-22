import { Film, LoaderCircle, Power } from 'lucide-react'
import { useEffect, useState } from 'react'
import { MediaProfiles, mediaProfileKinds } from '../ui/MediaProfiles.tsx'
import {
  wanModel,
  wanPort,
  type MediaProfileDraft,
  type VideoModelAction,
  type VideoModelState,
} from '../../shared/videoModels.ts'

const healthLabel = {
  unchecked: '待检查',
  ready: '服务可用',
  offline: '连接中断',
  incompatible: '启动模式不符',
}

export function VideoModels({ busy, lock, context }: {
  busy: boolean
  lock: (value: boolean) => void
  context?: string
}) {
  const [state, setState] = useState<VideoModelState>()
  const [portText, setPort] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void window.taichu.videoModel({ op: 'read' }).then(
      ({ state, error }) => {
        if (!live) return
        setState(state)
        if (state?.savedPort) setPort((port) => port || String(state.savedPort))
        if (error) setError(error)
      },
      () => {
        if (live) setError('无法读取视频模型设置。')
      },
    )
    return () => { live = false }
  }, [context])
  async function act(action: VideoModelAction, label: string) {
    lock(true)
    setPending(label)
    setError('')
    try {
      const result = await window.taichu.videoModel(action)
      if (result.state) setState(result.state)
      if (result.error) setError(result.error)
    } catch {
      setError('视频模型操作失败，请重试。')
    } finally {
      setPending('')
      lock(false)
    }
  }
  async function configure(draft: MediaProfileDraft) {
    lock(true)
    try {
      const result = await window.taichu.configureMedia(draft)
      const latest = await window.taichu.videoModel({ op: 'read' }).catch(() => undefined)
      if (latest?.state) setState(latest.state)
      else setState((previous) => previous && { ...previous, profilesError: '无法刷新媒体服务。' })
      return result
    } finally {
      lock(false)
    }
  }
  const connection = state?.connection
  const port = wanPort(portText.trim())
  const locked = busy || !!pending || !state
  return (
    <>
      <section className="block modelGroup videoModelGroup" aria-label="本机视频模型">
        <div className="line serviceHead">
          <span className="modelGlyph"><Film /></span>
          <div className="modelDescription grow">
            <strong>{wanModel.label}</strong>
            <small>ComfyUI · 文生视频 / 图生视频 · 本机离线</small>
          </div>
          <span role="status" className={connection?.health === 'ready' ? 'using' : 'hint'}>
            {connection ? healthLabel[connection.health] : state ? '未连接' : '正在读取'}
          </span>
        </div>
        {connection ? (
          <>
            <div className="line videoModelControls">
              <span className="hint grow">
                127.0.0.1:{connection.port} · {connection.source === 'desktop' ? '由太初启动' : '独立运行'}
              </span>
              <button className="outline" disabled={locked} onClick={() => void act({ op: 'check' }, '正在检查…')}>
                检查连接
              </button>
              <button className="outline" disabled={locked} onClick={() => void act({ op: 'disconnect' }, '正在断开…')}>
                {connection.source === 'desktop' ? '停止并断开' : '断开'}
              </button>
            </div>
            <p className="hint">检查连接会读取 ComfyUI 的运行状态。开始制作后由短剧制作核对权重与结果。</p>
          </>
        ) : (
          <>
            <div className="line videoModelControls">
              <div className="grow">
                <strong>从本机安装启动</strong>
                <p className="hint">
                  {state && !state.installed
                    ? '请按 VideoPack 安装指南准备 ComfyUI、Python 环境与 Wan 权重。'
                    : '使用 ~/.taichu/video-local 中的环境和权重。退出太初时停止服务。'}
                </p>
              </div>
              <button className="outline" disabled={locked || !state?.installed} onClick={() => void act(
                { op: 'start', model: wanModel.id }, '正在启动本机服务…',
              )}>
                <Power />
                启动 Wan
              </button>
            </div>
            <form className="line videoModelControls" onSubmit={(event) => {
              event.preventDefault()
              if (port && !locked) void act({ op: 'connect', model: wanModel.id, port }, '正在连接…')
            }}>
              <div className="grow">
                <strong>连接已启动的 ComfyUI</strong>
                <p className="hint">仅接受本机端口。服务须开启离线模式并禁用自定义节点。</p>
              </div>
              <label className="line videoModelPort">
                端口
                <input inputMode="numeric" value={portText} maxLength={5} placeholder="8188" disabled={locked} onChange={(event) => setPort(event.target.value)} />
              </label>
              <button className="outline" disabled={locked || !port} type="submit">连接</button>
            </form>
          </>
        )}
        {pending && <p className="modelNotice" role="status"><LoaderCircle className="rotating" />{pending}</p>}
        {(error || state?.bindingError) && <p className="modelNotice" role="alert">{error || state?.bindingError}</p>}
        {state?.preferencesError && <p className="hint">{state.preferencesError}</p>}
      </section>
      <section className="block modelGroup" aria-label="自定义媒体服务">
        <div className="line serviceHead videoModelControls">
          <strong className="grow">自定义媒体服务</strong>
          <MediaProfiles profiles={state?.profiles ?? []} busy={locked || !!state?.profilesError} configure={configure} />
        </div>
        {state?.profilesError && <p role="alert" className="hint">{state.profilesError}</p>}
        {state?.profiles.map((profile) => (
          <div className="line listline videoModelControls" key={profile.id}>
            <div className="modelDescription grow">
              <strong>{profile.name}</strong>
              <small>{profile.model}</small>
            </div>
            <small className="hint">{mediaProfileKinds[profile.kind]}</small>
          </div>
        ))}
      </section>
    </>
  )
}
