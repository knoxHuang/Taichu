import { ModelIcon } from '../ui/Icons.tsx'
import { VideoModels } from './VideoModels.tsx'
import { wanModel } from '../../shared/videoModels.ts'
import { useOverlay } from '../ui/motion.ts'
import { useState, useLayoutEffect, useEffect, useRef } from 'react'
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
  FolderOpen,
  MessageCircle,
} from 'lucide-react'
import type { DesktopState } from '../../desktop/bridge.ts'
import {
  services,
  runnersFor,
  modelSource,
  inferenceLabel,
  matchesModelQuery,
  type Runner,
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
  locate?: string
  workspace: (dest: 'open' | 'create') => void
  state: DesktopState
  busy: boolean
  lock: (value: boolean) => void
}
const blank: ModelDraft = { id: '', provider: 'OpenAI 兼容', name: '', baseUrl: '', modelId: '' }

export function Models(props: Props) {
  const { busy, locate, lock, state } = props
  const [video, showVideo] = useState(locate === wanModel.id)
  useLayoutEffect(() => {
    if (locate) showVideo(locate === wanModel.id)
  }, [locate])
  return (
    <section className="settingsPage modelPage">
      <h1>模型</h1>
      <div className="line modelModes" role="group" aria-label="模型用途">
        <button disabled={busy} aria-pressed={!video} onClick={() => showVideo(false)}>
          语言模型
        </button>
        <button disabled={busy} aria-pressed={video} onClick={() => showVideo(true)}>
          视频模型
        </button>
      </div>
      {video ? (
        <VideoModels
          busy={busy}
          lock={lock}
          context={state.online ? state.snapshot?.epoch : undefined}
        />
      ) : (
        <LanguageModels {...props} />
      )}
    </section>
  )
}

function LanguageModels({ state, busy, lock, agents, workspace, locate }: Props) {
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
  const [preferred, prefer] = useState<Runner>()
  const [restoring, restore] = useState(false)
  const [confirmed, confirmRemoval] = useState(false)
  const [found, discover] = useState(false)
  const installs = state.models?.agents ?? []
  const firstUse = !state.snapshot || (!!state.temporary && !state.snapshot.agent)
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
  const runners =
    draft && testId
      ? runnersFor(installs, { provider: draft.provider, modelId: testId }, runner)
      : []
  const agent = preferred && runners.includes(preferred) ? preferred : runners.at(0)
  const focusId = locate ?? (offline ? active : undefined)
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (focusId && row.current) {
      row.current.scrollIntoView({ block: 'center' })
      row.current.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [focusId])
  const custom = new Map<string, ModelEntry[]>()
  for (const entry of entries)
    if (entry.serviceId) {
      if (!custom.has(entry.serviceId)) custom.set(entry.serviceId, [])
      custom.get(entry.serviceId)!.push(entry)
    }
  const groups = [...custom.values()]
  const local = entries.filter((m) => !m.custom)
  const saved = original ? (custom.get(original.serviceId!) ?? []) : []
  function sameService(next: ModelDraft) {
    return (
      !!original &&
      next.provider === original.provider &&
      serviceURL(next.baseUrl)?.base === original.baseUrl
    )
  }
  const options = [...new Set([...ids, ...choices])]
  const removed = saved.filter((m) => !choices.includes(m.modelId))
  const filtered = options.filter((id) =>
    matchesModelQuery(query, id, modelLabel(id), saved.find((m) => m.modelId === id)?.name ?? ''),
  )
  const validBase = !!draft && serviceURL(draft.baseUrl)
  const valid =
    !!draft &&
    validBase &&
    choices.length > 0 &&
    !restoring &&
    validModelId(draft.modelId.trim()) &&
    validName(draft.name.trim() || draft.modelId.trim()) &&
    Object.values(draft.aliases ?? {}).every((name) => !name || validName(name.trim())) &&
    (!removed.length || confirmed) &&
    (!changing || (!!current && choices.includes(current.modelId)))
  const connected = !!state.snapshot && state.online
  useLayoutEffect(() => {
    if (opened) dialog.current?.showModal()
    else dialog.current?.close()
  }, [opened, dialog])
  function reset() {
    setForm(null)
    setTestChoice('')
    prefer(undefined)
    confirmRemoval(false)
    restore(false)
    list([])
    search('')
    notify({ text: '', error: false })
  }
  function update(patch: Partial<ModelDraft>) {
    if (!draft) return
    if ('selected' in patch) confirmRemoval(false)
    const changed = ['baseUrl', 'key', 'provider', 'clearKey'].some((k) => k in patch)
    if (changed) {
      setTestChoice('')
      confirmRemoval(false)
      list([])
      search('')
      if ('baseUrl' in patch) patch.key = ''
      const next = { ...draft, ...patch }
      const sameAddress = sameService(next)
      const same = original && sameAddress && !next.key && !next.clearKey
      restore(sameAddress && !same)
      patch.modelId = same ? original.modelId : ''
      patch.selected = same ? saved.map((m) => m.modelId) : []
      if (original) patch.name = same ? original.name : ''
      patch.aliases = undefined
    }
    setForm({ draft: { ...draft, ...patch } })
    notify({ text: '', error: false })
  }
  async function act(action: ModelAction, label: string, success: string, useSaved = false) {
    if (busy) return
    wait(label)
    lock(true)
    notify({ text: '', error: false })
    try {
      const result = await window.taichu.model(action)
      if (result.cancelled) return
      if (result.error) {
        if (action.op === 'list') {
          list([])
          if (sameService(action.draft) && (action.draft.key || action.draft.clearKey))
            restore(true)
        }
        return notify({ text: result.error, error: true })
      }
      if (result.ids) {
        const fetched = result.ids
        list(fetched)
        search('')
        let restored = ''
        if (restoring && action.op === 'list' && original && sameService(action.draft)) {
          const kept = saved.filter((m) => fetched.includes(m.modelId))
          const primary = kept.find((m) => m.id === original.id) ?? kept[0]
          update({
            selected: kept.map((m) => m.modelId),
            modelId: primary?.modelId ?? '',
            name: primary?.name ?? '',
          })
          restore(false)
          restored = '已恢复 ' + kept.length + ' 个原有选择。'
        }
        return notify({
          text: '已获取 ' + fetched.length + ' 个模型。' + restored,
          error: false,
        })
      }
      if (action.op === 'save' || action.op === 'remove') reset()
      if (action.op === 'save' && useSaved && result.saved && agent) {
        wait('正在启用模型…')
        const applied = await window.taichu.model({
          op: 'use',
          id: result.saved,
          agent,
          temporary: firstUse,
        })
        if (applied.error) return notify({ text: '已保存。' + applied.error, error: true })
        return notify({
          text:
            '已启用 ' +
            agentNames[agent] +
            ' · ' +
            (action.draft.aliases?.[action.draft.modelId] || modelLabel(action.draft.modelId)),
          error: false,
        })
      }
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
      modelId !== draft.modelId && (draft.modelId || original) ? alias(modelId) : draft.name
    if (!selected.includes(testChoice)) setTestChoice('')
    const aliases = Object.fromEntries(
      Object.entries(draft.aliases ?? {}).filter(
        ([key]) => selected.includes(key) && key !== modelId,
      ),
    )
    update({ modelId, selected, name, aliases })
  }
  function alias(id: string) {
    if (!draft) return ''
    if (id === draft.modelId) return draft.name
    if (draft.aliases && Object.hasOwn(draft.aliases, id)) return draft.aliases[id]
    return sameService(draft) ? (saved.find((m) => m.modelId === id)?.name ?? '') : ''
  }
  function save(useSaved = false) {
    if (!draft) return
    const aliases = Object.fromEntries(choices.map((id) => [id, alias(id).trim()]))
    void act(
      { op: 'save', draft: { ...draft, aliases, modelId: useSaved ? testId : draft.modelId } },
      '正在保存…',
      original
        ? '模型配置已更新。'
        : firstUse
          ? agent
            ? '已保存。选择「试用」开始临时对话，或先打开工作区。'
            : '已保存。请在 Agent 设置中检查所需的运行环境。'
          : '已添加模型，可在列表中切换。',
      useSaved,
    )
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
          {service && (
            <small className="gatewayState">
              {current?.serviceId === service.serviceId && offline
                ? '连接中断'
                : inferenceLabel(service)}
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
          const target = runnersFor(installs, m, runner).at(0)
          return (
            <div
              key={m.id}
              ref={m.id === focusId ? row : undefined}
              className={
                'modelRow listline' +
                (m.id === focusId && (!selected || offline) ? ' modelProblem' : '')
              }
            >
              <div className="modelGlyph">
                <ModelIcon item={m} />
              </div>
              <div className="modelDescription grow">
                <strong className="cut" title={m.name}>
                  {m.name}
                </strong>
                <small className="cut" title={m.baseUrl}>
                  {selected && offline
                    ? m.modelId + ' · 重新连接会发送测试消息，也可返回重试。'
                    : m.custom
                      ? m.name === m.modelId
                        ? inferenceLabel(m)
                        : m.modelId
                      : m.provider === 'MLX'
                        ? 'MLX · 本机推理'
                        : m.modelId}
                </small>
              </div>
              {m.id === focusId && (!selected || offline) && (
                <small className="incompatible">{selected ? '连接中断' : '上次出错'}</small>
              )}
              {selected && !offline && (
                <span className="using">
                  <Check />
                  使用中
                </span>
              )}
              {selected ? (
                <button
                  className={'checkModel' + (offline ? ' reconnect' : '')}
                  title={offline ? '发送一次测试消息，或返回对话直接重试' : '检查连接'}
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
                  <span className="testConnection">
                    <Power />
                    {offline ? '重新连接' : '检查连接'}
                  </span>
                </button>
              ) : !target ? (
                <button className="outline" disabled={busy} onClick={agents}>
                  查看 Agent
                </button>
              ) : (
                <button
                  className="outline"
                  disabled={busy || (!firstUse && !connected)}
                  aria-label={(firstUse ? '试用 ' : '切换到 ') + m.name}
                  title={
                    agentNames[target] + (target !== runner && active ? ' · 新对话，保留草稿' : '')
                  }
                  onClick={() =>
                    act(
                      { op: 'use', id: m.id, agent: target, temporary: firstUse },
                      '正在切换到 ' + m.name,
                      '已切换到 ' + m.name,
                    )
                  }
                >
                  {firstUse
                    ? '试用 · ' + agentNames[target]
                    : target !== runner
                      ? '切换至 ' + agentNames[target]
                      : '切换'}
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
        {service && (gateway || !service.remote) && (
          <p className="gatewayNote hint">
            <Info />
            {gateway
              ? '本机网关可能把对话转发至云端，消耗订阅额度或产生费用。'
              : '此地址仅表示接口在本机。推理位置未知，服务可能将内容转发至云端。'}
          </p>
        )}

        {!rows.length && <p className="hint">本机没有检测到 MLX 权重。</p>}
      </section>
    )
  }
  return (
    <>
      <div className="line languageModelTitle">
        <p className="hint grow">连接服务，从返回的模型列表中选择一个或多个模型。</p>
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
      {firstUse ? (
        <div className="line modelRoute">
          <MessageCircle />
          <div className="grow">
            <b>先试用，或保留对话</b>
            <small>临时对话退出后清除，模型配置会保留。</small>
          </div>
          <button disabled={busy} onClick={() => workspace('create')}>
            <FolderPlus />
            新建工作区
          </button>
          <button disabled={busy} onClick={() => workspace('open')}>
            <FolderOpen />
            打开工作区
          </button>
        </div>
      ) : (
        <div className="line modelRoute">
          <button disabled={busy} onClick={agents}>
            {active ? agentNames[runner] : 'Agent 设置'}
            <ChevronRight />
          </button>
          {current && (
            <>
              <span className="cut">{modelSource(current)}</span>
              <ChevronRight />
            </>
          )}
          <span className="cut grow">{current ? '当前使用 ' + current.name : '尚未选择模型'}</span>
          {current && (
            <small className="line">
              {current.provider === 'MLX' ? <Cpu /> : <Cloud />}
              {inferenceLabel(current)} ·{' '}
              {offline ? '中断' : state.models?.health === 'online' ? '已响应' : '待验证'}
            </small>
          )}
        </div>
      )}
      {!opened && feedback}
      {state.models?.error && <p role="alert">{state.models.error}</p>}
      {!firstUse && !connected && <p>工作区连接已中断。重连后可以切换模型。</p>}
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
                  {choices.length < 2 && (
                    <label>
                      显示名称（可选）
                      <input
                        aria-label="显示名称"
                        maxLength={96}
                        value={draft.name}
                        placeholder="默认使用模型名"
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </label>
                  )}
                  {choices.length > 1 && (
                    <label>
                      {original ? '测试模型' : '测试与启用的模型'}
                      <select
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
                    </label>
                  )}
                </div>
                <div className="modelFields line">
                  <label>
                    Base URL
                    <input
                      value={draft.baseUrl}
                      placeholder="https://example.com/v1"
                      autoComplete="off"
                      title={draft.baseUrl}
                      onChange={(e) => update({ baseUrl: e.target.value })}
                    />
                  </label>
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
                </div>
                {draft.baseUrl && !validBase && (
                  <small className="danger">请填写完整的 HTTPS 地址。本机也支持 HTTP。</small>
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
                    disabled={!validBase || !testId || !agent || (!firstUse && !connected)}
                    onClick={() =>
                      act(
                        { op: 'probe', agent, draft: { ...draft, modelId: testId, name: '' } },
                        '正在测试 ' + testId + '…',
                        testId + ' 连接正常，已收到模型回复。',
                      )
                    }
                  >
                    <Power />
                    测试连接
                  </button>
                </div>
                {!firstUse && !connected ? (
                  <small>工作区连接中断，请在重连后测试模型。</small>
                ) : !testId ? (
                  <small>
                    {ids.length ? '勾选模型后可测试对话。' : '先获取列表，再勾选模型测试连接。'}
                    测试可跳过。
                  </small>
                ) : !agent ? (
                  <div className="line">
                    <small className="grow incompatible">
                      没有适配此模型的可用 Agent。可先保存。
                    </small>
                    <button
                      className="outline"
                      onClick={() => {
                        reset()
                        agents()
                      }}
                    >
                      Agent 设置
                    </button>
                  </div>
                ) : (
                  <div className="line probeRoute">
                    <span>{original ? '测试使用' : '运行方式'}</span>
                    {runners.length === 1 ? (
                      <b>{agentNames[agent]}</b>
                    ) : (
                      <select
                        aria-label="选择 Agent"
                        value={agent}
                        onChange={(e) => {
                          prefer(e.target.value as Runner)
                          notify({ text: '', error: false })
                        }}
                      >
                        {runners.map((r) => (
                          <option key={r} value={r}>
                            {agentNames[r]}
                          </option>
                        ))}
                      </select>
                    )}
                    <small className="grow">
                      {agent === 'codex' ? '仅文本对话' : '普通对话'}
                      {choices.length > 1 ? ' · 每行可改显示名称' : ''}
                    </small>
                  </div>
                )}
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
                      {filtered.map((id) => {
                        const selected = choices.includes(id)
                        const name = alias(id)
                        return (
                          <div className="line modelChoice" key={id}>
                            <label>
                              <input
                                type="checkbox"
                                aria-label={id}
                                checked={selected}
                                disabled={changing && current?.modelId === id && selected}
                                onChange={() => toggle(id)}
                              />
                              <span className="grow" title={id}>
                                {id}
                              </span>
                              {changing && current?.modelId === id ? (
                                <small>使用中</small>
                              ) : ids.length > 0 && !ids.includes(id) ? (
                                <small>列表中未找到</small>
                              ) : null}
                            </label>
                            {selected && choices.length > 1 && (
                              <input
                                className="alias"
                                aria-label={'显示名称 ' + id}
                                placeholder="显示名称（可选）"
                                title={'显示名称 · ' + id}
                                maxLength={96}
                                value={name}
                                onChange={(e) =>
                                  update(
                                    id === draft.modelId
                                      ? { name: e.target.value }
                                      : { aliases: { ...draft.aliases, [id]: e.target.value } },
                                  )
                                }
                              />
                            )}
                          </div>
                        )
                      })}
                      {!filtered.length && <p className="hint">没有匹配的模型。</p>}
                    </div>
                  </>
                )}
                {changing && current && !choices.includes(current.modelId) ? (
                  <small className="incompatible">
                    请保留当前模型 {current.modelId}，或先切换到其他模型。
                  </small>
                ) : (
                  removed.length > 0 &&
                  choices.length > 0 && (
                    <label className="clearKey incompatible">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(e) => confirmRemoval(e.target.checked)}
                      />
                      <span>确认保存后移除 {removed.map((m) => m.modelId).join('、')}</span>
                    </label>
                  )
                )}
                <small>
                  {magpie
                    ? 'Magpie 管理授权和用量，可能转发至云端。'
                    : validBase
                      ? validBase.remote
                        ? '远程服务可能收费。发送时会包含对话上下文。'
                        : '本机接口 · 上游未知，可能向云端转发内容。'
                      : '支持 OpenAI Chat Completions 流式接口。'}
                  {firstUse && !original ? ' 试用时开启临时对话，退出后清除。' : ''}
                  {!original &&
                    active &&
                    agent &&
                    agent !== runner &&
                    ' 切换 Agent 将新建对话并保留草稿。'}
                </small>
              </fieldset>
              <div className="modelActions">
                <button onClick={reset} disabled={busy}>
                  取消
                </button>
                <button
                  className={original || !testId || !agent ? 'primary' : 'outline'}
                  disabled={busy || !valid || (changing && !connected)}
                  onClick={() => save()}
                >
                  {changing ? '保存并应用' : '保存'}
                </button>
                {!original && !!testId && agent && (
                  <button
                    className="primary"
                    disabled={busy || !valid || (!firstUse && !connected)}
                    onClick={() => save(true)}
                  >
                    {firstUse ? '保存并试用' : '保存并启用'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
