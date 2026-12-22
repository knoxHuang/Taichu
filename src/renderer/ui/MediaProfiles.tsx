import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Settings2, X } from 'lucide-react'
import type { MediaProfile, StudioResponse } from '../../shared/studio.ts'
import type { MediaProfileDraft } from '../../shared/videoModels.ts'

export const mediaProfileKinds = { video: '生成视频', image: '参考图', review: '视听审片' }

type Props = {
  profiles: MediaProfile[]
  busy: boolean
  notice?: string
  configure: (draft: MediaProfileDraft) => Promise<Pick<StudioResponse, 'error' | 'preview' | 'cancelled'> | undefined>
  changed?: (old: string, next: string, kind: MediaProfile['kind']) => void
}

export function MediaProfiles({ profiles, busy, notice, configure, changed }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [id, choose] = useState('')
  const current = profiles.find((profile) => profile.id === id)
  const [status, report] = useState('')
  const [pending, wait] = useState(false)
  const locked = busy || pending
  function select(value: string) {
    choose(value)
    report('')
  }
  async function act(form: HTMLFormElement, remove: boolean) {
    if (locked) return
    const fields = new FormData(form)
    const read = (name: string) => String(fields.get(name) ?? '').trim()
    const kind = read('kind') as MediaProfile['kind']
    const draft = { remove, id, kind, name: read('name'), base: read('base'), model: read('model'), key: read('key') }
    wait(true)
    report('')
    try {
      const result = await configure(draft)
      if (!result || result.cancelled) return report('已取消或服务未就绪。')
      if (result.error) return report(result.error)
      const next = typeof result.preview === 'string' ? result.preview : ''
      changed?.(id, next, kind)
      choose(next)
      report(remove ? '配置已删除，媒体保留。' : '能力声明已核对，配置已保存。')
    } catch {
      report('无法更新媒体模型配置。')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <button className="outline" type="button" disabled={busy} onClick={() => modal.current?.showModal()}>
        <Settings2 />
        管理媒体模型
      </button>
      {createPortal(
        <dialog
          ref={modal}
          aria-label="媒体模型"
          onCancel={(event) => {
            if (pending) event.preventDefault()
          }}
          onClose={(event) => {
            event.currentTarget.querySelector('form')?.reset()
            select('')
          }}
        >
          <form className="dialogBody mediaProfileForm" onSubmit={(event) => {
            event.preventDefault()
            void act(event.currentTarget, false)
          }}>
            <div className="line">
              <h2 className="grow">媒体模型</h2>
              <button className="icon" type="button" title="关闭设置" disabled={pending} onClick={() => modal.current?.close()}>
                <X />
              </button>
            </div>
            <p className="hint">太初媒体协议 v1。服务须声明零服务费。只有本机回环地址可以使用 HTTP。</p>
            <label>
              选择配置
              <select value={id} disabled={locked} onChange={(event) => select(event.target.value)}>
                <option value="">新增连接</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>{profile.name} · {profile.model}</option>
                ))}
              </select>
            </label>
            <fieldset disabled={locked} key={id}>
              <label>
                用途
                <select name="kind" defaultValue={current?.kind ?? 'video'}>
                  {Object.entries(mediaProfileKinds).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                显示名称
                <input name="name" maxLength={96} defaultValue={current?.name} />
              </label>
              <label>
                API 地址
                <input name="base" placeholder="https://…" defaultValue={current?.base} />
              </label>
              <label>
                模型 ID
                <input name="model" defaultValue={current?.model} />
              </label>
              <label>
                密钥
                <input name="key" type="password" autoComplete="off" placeholder={current?.hasKey ? '沿用原地址密钥，换地址后重新输入' : '选填'} />
              </label>
            </fieldset>
            {current && (
              <small className="hint">
                探测时的能力 · {current.kind === 'video'
                  ? (current.reference ? '可用首帧' : '仅文字') + ' · ' + current.maxFrames + ' 帧上限'
                  : mediaProfileKinds[current.kind]}
              </small>
            )}
            {(pending || notice || status) && <p role="status">{pending ? '正在更新配置…' : notice || status}</p>}
            <div className="dialogActions">
              {current && (
                <button type="button" className="outline" disabled={locked} onClick={(event) => {
                  if (event.currentTarget.form) void act(event.currentTarget.form, true)
                }}>
                  删除配置
                </button>
              )}
              <button type="submit" disabled={locked} className="primary">检查连接并保存</button>
            </div>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  )
}
