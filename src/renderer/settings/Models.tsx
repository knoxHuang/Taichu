import { ModelIcon } from '../ui/Icons.tsx'
import { useOverlay } from '../ui/motion.ts'
import { useState, useLayoutEffect } from 'react'
import {
  Check,
  Power,
  Plus,
  Pencil,
  Trash2,
  X,
  Download,
  ArrowRight,
  LoaderCircle,
  FolderPlus,
} from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import {
  services,
  serviceURL,
  validModelId,
  validName,
  type ModelEntry,
  type ModelDraft,
  type Service,
  type ModelAction,
} from '../../shared/models.ts'

type Props = { state: DesktopState; busy: boolean; lock: (value: boolean) => void }
const blank: ModelDraft = { id: '', provider: 'OpenAI 兼容', name: '', baseUrl: '', modelId: '' }

export function Models({ state, busy, lock }: Props) {
  const entries = state.models?.entries ?? []
  const active = state.models?.active
  const {
    active: activeForm,
    value: form,
    show: setForm,
    props: dialogProps,
  } = useOverlay<{ draft: ModelDraft } | { removal: ModelEntry }, HTMLDialogElement>()
  const removal = form && 'removal' in form ? form.removal : null
  const draft = form && 'draft' in form ? form.draft : null
  const [ids, list] = useState<string[]>([])
  const [pending, wait] = useState('')
  const [notice, notify] = useState({ text: '', error: false })
  const dialog = dialogProps.ref
  const opened = activeForm !== null
  const offline = state.models?.health === 'offline'
  const current = entries.find((e) => e.id === active)
  const original = entries.find((e) => e.id === draft?.id)
  const changing = !!original && original.id === active
  const validBase = !!draft && serviceURL(draft.baseUrl)
  const valid =
    !!draft &&
    validBase &&
    validModelId(draft.modelId.trim()) &&
    validName(draft.name.trim() || draft.modelId.trim())
  const connected = !!state.snapshot && state.online
  useLayoutEffect(() => {
    if (opened) dialog.current?.showModal()
    else dialog.current?.close()
  }, [opened, dialog])
  function reset() {
    setForm(null)
    list([])
    notify({ text: '', error: false })
  }
  function update(patch: Partial<ModelDraft>) {
    if (!draft) return
    if ('baseUrl' in patch || 'key' in patch || 'provider' in patch || 'clearKey' in patch) list([])
    setForm({ draft: { ...draft, ...patch, ...('baseUrl' in patch ? { key: '' } : {}) } })
    notify({ text: '', error: false })
  }
  async function act(action: ModelAction, label: string, success: string) {
    if (busy) return
    wait(label)
    lock(true)
    notify({ text: '', error: false })
    try {
      const result = await window.taichu.model(action)
      if (result.cancelled) return
      if (result.error) return notify({ text: result.error, error: true })
      if (result.ids) {
        list(result.ids)
        return notify({
          text: '已获取 ' + result.ids.length + ' 个模型，请选择模型 ID。',
          error: false,
        })
      }
      if (action.op === 'save' || action.op === 'remove') reset()
      notify({ text: success, error: false })
    } catch {
      notify({ text: '操作失败，请检查配置后重试。', error: true })
    } finally {
      wait('')
      lock(false)
    }
  }
  const feedback = pending ? (
    <p className="modelNotice" role="status">
      <LoaderCircle className="rotating" />
      {pending}
    </p>
  ) : (
    notice.text && (
      <p role={notice.error ? 'alert' : 'status'} className="modelNotice">
        {notice.text}
      </p>
    )
  )
  function section(custom: boolean) {
    const rows = entries.filter((m) => !!m.custom === custom)
    return (
      <section className="block modelGroup">
        <h3 className="line">
          {custom ? '自定义模型' : '本地模型'}
          {!custom && (
            <>
              <div className="grow" />
              <button
                className="importModel"
                disabled={busy}
                onClick={() =>
                  act({ op: 'folder' }, '正在检查目录…', '已添加本地权重目录。切换时将加载模型。')
                }
              >
                <FolderPlus />
                添加本地目录
              </button>
            </>
          )}
        </h3>
        {rows.map((m) => {
          const selected = active === m.id
          return (
            <div key={m.id} className="modelRow listline">
              <div className="modelGlyph">
                <ModelIcon item={m} />
              </div>
              <div className="modelDescription grow">
                <strong className="cut" title={m.name}>
                  {m.name}
                </strong>
                <small className="cut" title={m.baseUrl}>
                  {m.provider} ·{' '}
                  {m.custom
                    ? [m.modelId, new URL(m.baseUrl!).host].join(' · ')
                    : m.provider === 'MLX'
                      ? '本地权重'
                      : m.modelId}
                </small>
              </div>
              {selected ? (
                <button
                  className={'checkModel' + (offline ? ' reconnect' : '')}
                  title={offline ? '重新连接' : '检查连接'}
                  aria-label={offline ? '重新连接' : '检查连接'}
                  disabled={busy || !connected}
                  onClick={() =>
                    act(
                      { op: 'check', id: m.id },
                      '正在检查 ' + m.name,
                      '连接正常，Pi 已收到模型回复。',
                    )
                  }
                >
                  {!offline && (
                    <span className="using">
                      <Check />
                      使用中
                    </span>
                  )}
                  <span className="testConnection">
                    <Power />
                    {offline ? '重新连接' : '检查连接'}
                  </span>
                </button>
              ) : (
                <button
                  className="outline"
                  disabled={busy || !connected}
                  aria-label={'切换到 ' + m.name}
                  onClick={() =>
                    act({ op: 'use', id: m.id }, '正在检查并切换到 ' + m.name, '已切换到 ' + m.name)
                  }
                >
                  切换
                  <ArrowRight />
                </button>
              )}
              {m.custom && (
                <>
                  <button
                    className="icon"
                    title="编辑"
                    aria-label={'编辑 ' + m.name}
                    disabled={busy}
                    onClick={() => {
                      reset()
                      setForm({
                        draft: {
                          id: m.id,
                          provider: m.provider as Service,
                          modelId: m.modelId,
                          name: m.name,
                          baseUrl: m.baseUrl!,
                        },
                      })
                    }}
                  >
                    <Pencil />
                  </button>
                </>
              )}
              {(m.imported || m.custom) && (
                <>
                  <button
                    className="icon"
                    title={selected ? '请先切换到其他模型' : '移除'}
                    aria-label={'移除 ' + m.name}
                    disabled={busy || selected}
                    onClick={() => {
                      reset()
                      setForm({ removal: m })
                    }}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
          )
        })}
        {!rows.length &&
          (custom ? (
            <p className="hint">可添加 OpenAI、DeepSeek 或兼容服务。</p>
          ) : (
            <p>本机没有检测到 MLX 权重。</p>
          ))}
      </section>
    )
  }
  return (
    <section className="settingsPage modelPage">
      <div className="line pageTitle">
        <h1 className="grow">模型</h1>
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            reset()
            setForm({ draft: blank })
          }}
        >
          <Plus />
          添加模型
        </button>
      </div>
      <p className="hint">
        {state.snapshot?.agent?.name ?? 'Pi'} ·{' '}
        {current ? '当前使用 ' + current.name : '尚未选择模型'}
      </p>
      {!opened && feedback}
      {state.models?.error && <p role="alert">{state.models.error}</p>}
      {!connected && <p>可先保存模型配置，打开工作区后再测试或切换。</p>}
      {section(false)}
      {section(true)}
      <dialog
        className="modelDialog"
        {...dialogProps}
        aria-label={removal ? '移除模型' : original ? '编辑模型' : '添加模型'}
        onCancel={(e) => {
          e.preventDefault()
          if (!busy) reset()
        }}
      >
        <div className="dialogBody">
          <div className="line">
            <h2 className="grow">{removal ? '移除模型' : original ? '编辑模型' : '添加模型'}</h2>
            <button className="icon close" aria-label="关闭" disabled={busy} onClick={reset}>
              <X />
            </button>
          </div>
          {removal && (
            <>
              <p>
                移除「{removal.name}」
                {removal.imported
                  ? '的目录引用？不会删除权重文件。'
                  : '及其保存的密钥？现有对话保持不变。'}
              </p>
              {opened && feedback}
              <div className="modelActions">
                <button onClick={reset} disabled={busy}>
                  取消
                </button>
                <button
                  className="danger outline"
                  disabled={busy}
                  onClick={() =>
                    act({ op: 'remove', id: removal.id }, '正在移除', '已移除 ' + removal.name)
                  }
                >
                  确认移除
                </button>
              </div>
            </>
          )}
          {draft && (
            <>
              <fieldset className="modelForm" disabled={busy}>
                <div className="modelFields line">
                  <label>
                    服务提供商
                    <select
                      value={draft.provider}
                      onChange={(e) => {
                        const provider = e.target.value as Service
                        update({ provider, baseUrl: services[provider], key: '', modelId: '' })
                      }}
                    >
                      {Object.keys(services).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    显示名称
                    <input
                      maxLength={96}
                      value={draft.name}
                      placeholder="默认使用模型 ID"
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </label>
                </div>
                <label>
                  Base URL
                  <input
                    value={draft.baseUrl}
                    placeholder="https://example.com/v1"
                    autoComplete="off"
                    onChange={(e) => update({ baseUrl: e.target.value })}
                  />
                </label>
                {draft.baseUrl && !validBase && (
                  <small className="danger">请填写完整的 HTTPS 地址。本机也支持 HTTP。</small>
                )}
                <label>
                  API Key
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={draft.key ?? ''}
                    placeholder={
                      original?.hasKey ? '已加密保存，留空保留原密钥' : '服务不需要密钥时可留空'
                    }
                    onChange={(e) => update({ key: e.target.value, clearKey: false })}
                  />
                </label>
                {original?.hasKey && !draft.key && (
                  <label className="clearKey">
                    <input
                      type="checkbox"
                      checked={!!draft.clearKey}
                      onChange={(e) => update({ clearKey: e.target.checked })}
                    />
                    清除原密钥
                  </label>
                )}
                <div className="modelIdentifier">
                  <label>
                    模型 ID
                    <input
                      value={draft.modelId}
                      placeholder="输入模型 ID"
                      onChange={(e) => update({ modelId: e.target.value })}
                    />
                  </label>
                  {validBase && (
                    <button
                      className="outline"
                      onClick={() => act({ op: 'list', draft }, '正在获取列表', '')}
                    >
                      <Download />
                      获取列表
                    </button>
                  )}
                </div>
                {!!ids.length && (
                  <select
                    aria-label="选择服务模型"
                    value={ids.includes(draft.modelId) ? draft.modelId : ''}
                    onChange={(e) => {
                      update({ modelId: e.target.value })
                      list([])
                    }}
                  >
                    <option value="" disabled>
                      请选择模型
                    </option>
                    {ids.map((id) => (
                      <option key={id}>{id}</option>
                    ))}
                  </select>
                )}
                {draft.modelId && !validModelId(draft.modelId.trim()) && (
                  <small>模型 ID 仅支持字母、数字及 . _ : / -，不能以符号开头。</small>
                )}
                <small>
                  {validBase && validBase.remote
                    ? '远程服务可能收费。切换后，消息和引用内容会发送到该地址。'
                    : '支持 OpenAI Chat Completions 流式接口。'}
                  {changing ? ' 正在使用此模型，保存时将测试并重新连接。' : ''}
                </small>
              </fieldset>
              {opened && feedback}
              <div className="modelActions">
                <button
                  disabled={busy || !valid || !connected}
                  onClick={() =>
                    act({ op: 'probe', draft }, '正在检查连接…', '连接正常，Pi 已收到模型回复。')
                  }
                >
                  <Power />
                  检查连接
                </button>
                <div className="grow" />
                <button onClick={reset} disabled={busy}>
                  取消
                </button>
                <button
                  className="primary"
                  disabled={busy || !valid || (changing && !connected)}
                  onClick={() =>
                    act(
                      { op: 'save', draft },
                      '正在保存…',
                      original ? '模型配置已更新。' : '已添加模型，可在列表中切换。',
                    )
                  }
                >
                  {changing ? '保存并应用' : '保存'}
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </section>
  )
}
