import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Settings2, X } from 'lucide-react'
import type { Studio } from './useStudio.ts'
import type { MediaProfile } from '../../shared/studio.ts'

export function ServiceProfiles({
  studio: st,
  changed,
}: {
  studio: Studio
  changed: (old: string, next: string, kind: string) => void
}) {
  const profiles = st.state?.profiles ?? []
  const modal = useRef<HTMLDialogElement>(null)
  const [id, choose] = useState('')
  const current = profiles.find((x) => x.id === id)
  const [status, report] = useState('')
  const select = (v: string) => {
    choose(v)
    report('')
  }
  async function act(remove: boolean) {
    const fields = modal.current!
    const read = (name: string) =>
      fields.querySelector<HTMLInputElement>('[name="' + name + '"]')!.value.trim()
    const kind = read('kind') as MediaProfile['kind']
    const response = await st.perform('configureMedia', {
      remove,
      id,
      kind,
      name: read('name'),
      base: read('base'),
      model: read('model'),
      key: read('key'),
    })
    if (!response) {
      report('已取消或服务未就绪。未更改选择。')
      return
    }
    const next = typeof response.preview === 'string' ? response.preview : ''
    changed(id, next, kind)
    choose(next)
    report(remove ? '配置已删除，媒体保留。' : '协议探测成功。未发送工程或启动推理。')
  }
  return (
    <>
      <button type="button" onClick={() => modal.current?.showModal()}>
        <Settings2 />
        管理媒体模型
      </button>
      {createPortal(
        <dialog
          ref={modal}
          className="dd-profiles"
          aria-label="媒体模型"
          onClose={() => {
            select('')
            modal.current?.querySelectorAll('input').forEach((x) => (x.value = ''))
          }}
        >
          <div className="dd-bar">
            <h2>媒体模型</h2>
            <button title="关闭设置" onClick={() => modal.current?.close()}>
              <X />
            </button>
          </div>
          <p>
            太初媒体协议 v1 · 只接受零服务费声明。视频、图像和视听检查独立配置。仅本机回环允许
            HTTP。
          </p>
          <label>
            选择配置
            <select value={id} onChange={(e) => select(e.target.value)}>
              <option value="">新增连接</option>
              {profiles.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.model}
                </option>
              ))}
            </select>
          </label>
          <div key={id}>
            <label>
              用途
              <select name="kind" defaultValue={current?.kind ?? 'video'}>
                <option value="video">生成视频</option>
                <option value="image">参考图</option>
                <option value="review">视听审片</option>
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
              <input
                name="key"
                type="password"
                autoComplete="off"
                placeholder={current?.hasKey ? '沿用原地址密钥，换地址后重新输入' : '选填'}
              />
            </label>
          </div>
          {current && (
            <small>
              探测时的能力 ·{' '}
              {current.kind === 'video'
                ? (current.reference ? '可用首帧' : '仅文字') +
                  ' · ' +
                  current.maxFrames +
                  ' 帧上限'
                : current.kind}
            </small>
          )}
          <p role="status">{st.notice || status}</p>
          <div className="dd-bar">
            {current && (
              <button disabled={st.busy} onClick={() => void act(true)}>
                删除配置
              </button>
            )}
            <div className="grow" />
            <button disabled={st.busy} className="primary" onClick={() => void act(false)}>
              检查连接并保存
            </button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
