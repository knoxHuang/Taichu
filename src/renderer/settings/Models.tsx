import { ModelIcon } from '../ui/Icons.tsx'
import { useOverlay } from '../ui/motion.ts'
import { useState, useLayoutEffect, useEffect } from 'react'
import {
  Bird,
  Cloud,
  Cpu,
  Server,
  Info,
  ChevronRight,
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
  compatible,
  modelLabel,
  agentNames,
  serviceURL,
  validModelId,
  validName,
  type ModelEntry,
  type ModelDraft,
  type Service,
  type ModelAction,
} from '../../shared/models.ts'

type Props = {
  agents: () => void
  state: DesktopState
  busy: boolean
  lock: (value: boolean) => void
}
const blank: ModelDraft = { id: '', provider: 'OpenAI 兼容', name: '', baseUrl: '', modelId: '' }

export function Models({ state, busy, lock, agents }: Props) {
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
  const [query, search] = useState('')
  const [testChoice, setTestChoice] = useState('')
  const [found, discover] = useState(false)
  const runner = state.models?.runner ?? 'pi'
  useEffect(() => {
    let live = true
    void window.taichu.model({ op: 'discover' }).then(
      (result) => {
        if (live) discover(!!result.magpie)
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  const [pending, wait] = useState('')
  const [notice, notify] = useState({ text: '', error: false })
  const dialog = dialogProps.ref
  const opened = activeForm !== null
  const offline = state.models?.health === 'offline'
  const current = entries.find((e) => e.id === active)
  const original = entries.find((e) => e.id === draft?.id)
  const changing = !!original && original.serviceId === current?.serviceId
  const choices = draft?.selected ?? []
  const testId = choices.includes(testChoice) ? testChoice : (draft?.modelId ?? '')
  const magpie = draft?.provider === 'Magpie'
  const custom = new Map<string, ModelEntry[]>()
  for (const entry of entries)
    if (entry.serviceId) {
      if (!custom.has(entry.serviceId)) custom.set(entry.serviceId, [])
      custom.get(entry.serviceId)!.push(entry)
    }
  const groups = [...custom.values()]
  const local = entries.filter((m) => !m.custom)
  const saved = original ? (custom.get(original.serviceId!) ?? []) : []
  const options = [...new Set([...ids, ...choices])]
  const filtered = options.filter((id) =>
    (id + ' ' + modelLabel(id)).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const validBase = !!draft && serviceURL(draft.baseUrl)
  const valid =
    !!draft &&
    validBase &&
    choices.length > 0 &&
    validModelId(draft.modelId.trim()) &&
    validName(draft.name.trim() || draft.modelId.trim())
  const connected = !!state.snapshot && state.online
  useLayoutEffect(() => {
    if (opened) dialog.current?.showModal()
    else dialog.current?.close()
  }, [opened, dialog])
  function reset() {
    setForm(null)
    setTestChoice('')
    list([])
    search('')
    notify({ text: '', error: false })
  }
  function update(patch: Partial<ModelDraft>) {
    if (!draft) return
    const changed = ['baseUrl', 'key', 'provider', 'clearKey'].some((k) => k in patch)
    if (changed) {
      setTestChoice('')
      list([])
      search('')
      if ('baseUrl' in patch) patch.key = ''
      const next = { ...draft, ...patch }
      const same =
        original &&
        next.provider === original.provider &&
        serviceURL(next.baseUrl)?.base === original.baseUrl &&
        !next.key &&
        !next.clearKey
      patch.modelId = same ? original.modelId : ''
      patch.selected = same ? saved.map((m) => m.modelId) : []
      if (same) patch.name = original.name
    }
    setForm({ draft: { ...draft, ...patch } })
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
      if (result.error) {
        if (action.op === 'list') list([])
        return notify({ text: result.error, error: true })
      }
      if (result.ids) {
        list(result.ids)
        search('')
        return notify({
          text: '已获取 ' + result.ids.length + ' 个模型，勾选后保存。',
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
  function edit(entry: ModelEntry, refresh = false) {
    reset()
    const draft: ModelDraft = {
      id: entry.id,
      name: entry.name,
      modelId: entry.modelId,
      provider: entry.provider as Service,
      baseUrl: entry.baseUrl!,
      selected: custom.get(entry.serviceId!)!.map((m) => m.modelId),
    }
    setForm({ draft })
    if (refresh) void act({ op: 'list', draft }, '正在获取列表…', '')
  }
  function addMagpie() {
    reset()
    const draft: ModelDraft = { ...blank, provider: 'Magpie', baseUrl: services.Magpie }
    setForm({ draft })
    void act({ op: 'list', draft }, '正在连接 Magpie…', '')
  }
  function toggle(id: string) {
    if (!draft) return
    const selected = choices.includes(id) ? choices.filter((x) => x !== id) : [...choices, id]
    const modelId = selected.includes(draft.modelId) ? draft.modelId : (selected[0] ?? '')
    const name =
      modelId !== draft.modelId && (draft.modelId || original)
        ? (saved.find((m) => m.modelId === modelId)?.name ?? '')
        : draft.name
    if (!selected.includes(testChoice)) setTestChoice('')
    update({ modelId, selected, name })
  }
  function section(rows: ModelEntry[], service?: ModelEntry) {
    const gateway = service?.provider === 'Magpie'
    return (
      <section className="block modelGroup" key={service?.serviceId ?? 'local'}>
        <div className="line serviceHead">
          <div className={'modelGlyph ' + (gateway ? 'magpie' : '')}>
            {gateway ? <Bird /> : service ? <Server /> : <Cpu />}
          </div>
          <div className="grow modelDescription">
            <strong>
              {service?.provider ?? '本地模型'} <small>{rows.length} 个模型</small>
            </strong>
            <small className="cut" title={service?.baseUrl}>
              {service?.baseUrl ?? 'MLX · 本机运行'}
            </small>
          </div>
          {gateway && (
            <small className="gatewayState">
              {current?.serviceId === service.serviceId && offline ? '连接中断' : '本机网关'}
            </small>
          )}
          {service ? (
            <button
              className="outline"
              disabled={busy}
              onClick={() => edit(rows.find((r) => r.id === active) ?? service, true)}
            >
              管理模型
            </button>
          ) : (
            <button
              className="outline"
              disabled={busy}
              onClick={() =>
                act({ op: 'folder' }, '正在检查目录…', '已添加本地权重目录。切换时将加载模型。')
              }
            >
              <FolderPlus />
              添加本地目录
            </button>
          )}
        </div>
        {rows.map((m) => {
          const selected = active === m.id
          const target = compatible(runner, m) ? runner : 'pi'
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
                  {m.custom
                    ? m.name === m.modelId
                      ? new URL(m.baseUrl!).host
                      : m.modelId
                    : m.provider === 'MLX'
                      ? 'MLX · 本地权重'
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
                      '连接正常，已收到模型回复。',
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
                    act(
                      { op: 'use', id: m.id, agent: target },
                      '正在切换到 ' + m.name,
                      '已切换到 ' + m.name,
                    )
                  }
                >
                  {target !== runner ? '切换至 Pi' : '切换'}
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
                    onClick={() => edit(m)}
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
        {gateway && (
          <p className="gatewayNote hint">
            <Info />
            本机网关可能把对话转发至云端，消耗订阅额度或产生费用。
          </p>
        )}
        {!rows.length && <p className="hint">本机没有检测到 MLX 权重。</p>}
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
      <p className="hint">连接服务，从返回的模型列表中选择一个或多个模型。</p>
      <div className="line modelRoute">
        <button disabled={busy} onClick={agents}>
          {agentNames[runner]}
          <ChevronRight />
        </button>
        {current && (
          <>
            <span>{current.provider}</span>
            <ChevronRight />
          </>
        )}
        <span className="cut grow">{current ? '当前使用 ' + current.name : '尚未选择模型'}</span>
        {current?.remote && (
          <small className="line">
            <Cloud />
            远程服务
          </small>
        )}
      </div>
      {!opened && feedback}
      {state.models?.error && <p role="alert">{state.models.error}</p>}
      {!connected && <p>可先测试和保存模型，打开工作区后再切换。</p>}
      <h3 className="modelHeading">
        模型服务 <small>{groups.length}</small>
      </h3>
      {!groups.some((g) => g[0].provider === 'Magpie') && (
        <div className="block line serviceHead">
          <span className="modelGlyph magpie">
            <Bird />
          </span>
          <div className="grow">
            <strong>{found ? '发现 Magpie' : 'Magpie'}</strong>
            <p className="hint">{found ? services.Magpie : '连接本机网关，使用已有订阅。'}</p>
          </div>
          <button className="outline" onClick={addMagpie} disabled={busy}>
            连接 Magpie
          </button>
        </div>
      )}
      {groups.map((rows) => section(rows, rows[0]))}
      {section(local)}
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
                        update({
                          provider,
                          baseUrl: services[provider],
                          key: '',
                          modelId: '',
                          clearKey: false,
                        })
                      }}
                    >
                      {Object.keys(services).map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    显示名称{choices.length > 1 ? '（首选模型）' : ''}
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
                {!magpie && (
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
                )}
                {!magpie && original?.hasKey && !draft.key && (
                  <label className="clearKey">
                    <input
                      type="checkbox"
                      checked={!!draft.clearKey}
                      onChange={(e) => update({ clearKey: e.target.checked })}
                    />
                    清除原密钥
                  </label>
                )}
                <div className="line">
                  <strong className="grow">已选 {choices.length} 个模型</strong>
                  <button
                    className="outline"
                    disabled={!validBase}
                    onClick={() => act({ op: 'list', draft }, '正在获取列表…', '')}
                  >
                    <Download />
                    {ids.length ? '刷新列表' : '获取列表'}
                  </button>
                  <button
                    className="outline"
                    disabled={!validBase || !testId || (!!state.snapshot && !connected)}
                    onClick={() =>
                      act(
                        { op: 'probe', draft: { ...draft, modelId: testId, name: '' } },
                        '正在测试 ' + testId + '…',
                        testId + ' 连接正常，已收到模型回复。',
                      )
                    }
                  >
                    <Power />
                    测试连接
                  </button>
                </div>
                {state.snapshot && !connected ? (
                  <small>工作区连接中断，请在重连后测试模型。</small>
                ) : !testId ? (
                  <small>
                    {ids.length ? '勾选模型后可测试对话。' : '先获取列表，再勾选模型测试连接。'}
                    测试可跳过。
                  </small>
                ) : choices.length > 1 ? (
                  <div className="line">
                    <span>测试模型</span>
                    <select
                      className="grow"
                      aria-label="测试模型"
                      value={testId}
                      onChange={(e) => {
                        setTestChoice(e.target.value)
                        notify({ text: '', error: false })
                      }}
                    >
                      {choices.map((id) => (
                        <option key={id}>{id}</option>
                      ))}
                    </select>
                  </div>
                ) : null}
                {opened && feedback}
                {options.length > 0 && (
                  <>
                    <input
                      type="search"
                      placeholder="搜索列表中的模型"
                      aria-label="搜索模型"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <div className="choices" role="group" aria-label="选择服务模型">
                      {filtered.map((id) => (
                        <label key={id}>
                          <input
                            type="checkbox"
                            aria-label={id}
                            checked={choices.includes(id)}
                            disabled={changing && current?.modelId === id && choices.includes(id)}
                            onChange={() => toggle(id)}
                          />
                          <span className="grow cut" title={id}>
                            {id}
                          </span>
                          {changing && current?.modelId === id ? (
                            <small>使用中</small>
                          ) : ids.length > 0 && !ids.includes(id) ? (
                            <small>列表中未找到</small>
                          ) : null}
                        </label>
                      ))}
                      {!filtered.length && <p className="hint">没有匹配的模型。</p>}
                    </div>
                  </>
                )}
                {changing && current && !choices.includes(current.modelId) && (
                  <small className="incompatible">
                    请保留当前模型 {current.modelId}，或先切换到其他模型。
                  </small>
                )}
                <small>
                  {magpie
                    ? '本机网关可能转发至云端。由 Magpie 管理授权和用量。'
                    : validBase && validBase.remote
                      ? '远程服务可能收费。切换后，消息和引用内容会发送到该地址。'
                      : '支持 OpenAI Chat Completions 流式接口。'}
                </small>
              </fieldset>
              <div className="modelActions">
                <button onClick={reset} disabled={busy}>
                  取消
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    !valid ||
                    (changing && (!connected || !current || !choices.includes(current.modelId)))
                  }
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
