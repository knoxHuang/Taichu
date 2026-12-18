import { useState, useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, Check, LayoutGrid, ShieldCheck, Sparkles } from 'lucide-react'
import {
  templates,
  validSlug,
  components,
  type Composition,
  type Plan,
  type Template,
  type Part,
} from '../../shared/composition.ts'
import type { Snapshot, ContextUsage } from '../../shared/protocol.ts'
import { libraryCall, packIcons } from './libraryClient.ts'
import type { ModelControls } from '../ui/ComposerModels.tsx'
import { PackComposer } from './PackComposer.tsx'
import { PackEditor } from './PackEditor.tsx'

import type { Draft } from './wizardDraft.ts'
import { emptyDraft } from './wizardDraft.ts'
const samples = [
  ['学习助手', '做一个学习助手，能回答问题、切换会话和显示常用提问。'],
  ['项目任务表', '用表格管理项目任务，可以搜索、按状态筛选，并能新增和修改记录。'],
  ['文本去重', '做一个后台工具，移除重复的文本行，保留第一次出现的顺序。'],
]
const defaults: Record<Template, string> = {
  blank: '我的能力包',
  chat: '学习助手',
  doc: '工作笔记',
  data: '项目任务表',
  canvas: '灵感画布',
  tool: '文本工具',
}
function Preview({ pack }: { pack: Composition }) {
  const side = pack.parts.find((p) => p === 'outline' || p === 'history')
  const assistant = pack.parts.includes('assistant')
  return (
    <div className="packMock">
      <div className="bar">
        <strong>{pack.name || '未命名'}</strong>
      </div>
      <div className="mockSurface">
        {side && <small>{components[side]}</small>}
        <div className="mockBody">
          {pack.kind === 'data' ? (
            <>
              <div className="line">
                {pack.parts.includes('search') && <span>搜索</span>}
                {pack.parts.includes('filter') && <span>状态</span>}
                {pack.parts.includes('form') && <span>＋ 新增</span>}
              </div>
              {['确认范围', '整理访谈', '检查布局'].map((n, i) => (
                <p key={n}>
                  {n}　·　{['已完成', '进行中', '待开始'][i]}
                </p>
              ))}
            </>
          ) : pack.kind === 'tool' ? (
            <>
              <small>无独立页面</small>
              <p>输入文本 → {components[pack.parts[0]]} → 返回结果</p>
            </>
          ) : pack.kind === 'chat' ? (
            <>
              <Sparkles />
              <b>有什么可以帮你？</b>
              {pack.parts.includes('quick') && <small>帮我制定学习计划</small>}
              <span>输入问题…</span>
            </>
          ) : pack.kind === 'canvas' ? (
            <div className={pack.parts.includes('grid') ? 'dotted' : ''}>
              <span>收集想法</span>　<span>验证方案</span>
            </div>
          ) : pack.kind === 'doc' || pack.parts.includes('note') ? (
            <>
              <b>文档标题</b>
              <p>从这里开始输入…</p>
            </>
          ) : !assistant ? (
            '空白项目'
          ) : null}
        </div>
        {assistant && <small>对话面板</small>}
      </div>
    </div>
  )
}
export function PackWizard({
  connection,
  s,
  draft,
  update,
  back,
  created,
  temporary,
}: {
  connection: ModelControls
  s: Snapshot
  draft: Draft
  update: (d: Draft) => void
  back: () => void
  created: (pack: Composition, enabled: boolean) => void
  temporary: boolean
}) {
  const [busy, wait] = useState(false),
    [error, warn] = useState(''),
    [preview, test] = useState(false)
  const [lastPlan, record] = useState<{ generation?: string; usage?: ContextUsage }>()
  const planning = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      planning.current?.abort()
    }
  }, [])
  const { ai, step, text, plans, selected, enable } = draft
  const pack = plans[selected]
  function change(patch: Partial<Draft>) {
    warn('')
    update({ ...draft, ...patch })
  }
  function edit(patch: Partial<Composition>) {
    change({ plans: { ...plans, [selected]: { ...pack, ...patch } } })
  }
  function choose(plan: Plan, source: string) {
    const config = plans[source] ?? {
      name: plan.name,
      id: plan.kind + '-' + crypto.randomUUID().slice(0, 6),
      kind: plan.kind,
      parts: plan.parts,
      purpose: '',
    }
    change({
      step: 'configure',
      selected: source,
      todo: plan.todo,
      plans: { ...plans, [source]: config },
    })
  }
  async function plan() {
    if (busy || !s.nativeTools || !text.trim()) return
    const controller = (planning.current = new AbortController())
    wait(true)
    warn('')
    const r = await libraryCall(s, { type: 'plan', text }, controller.signal)
    if (!mounted.current) return
    planning.current = null
    wait(false)
    if (controller.signal.aborted) return
    if (r.plan) {
      record({ generation: s.modelGeneration, usage: r.usage })
      choose(r.plan, 'ai:' + text)
    } else warn(r.error || '没有生成可用方案。')
  }
  async function create() {
    wait(true)
    const target = { ...pack, name: pack.name.trim() }
    const r = await libraryCall(s, { type: 'create', pack: target, enable })
    if (!mounted.current) return
    wait(false)
    if (r.error) warn(r.error)
    else created(target, enable)
  }
  if (preview)
    return <PackEditor preview connection={connection} s={s} pack={pack} back={() => test(false)} />
  const duplicate =
    !!pack && s.library?.entries.some((p) => p.id === pack.id || p.name === pack.name.trim())
  const tools = pack?.kind === 'tool'
  const options = pack ? templates[pack.kind][2] : []
  return (
    <section className="packWizard" aria-label="创建能力包">
      <div className="line wizardTop">
        <button
          disabled={busy}
          onClick={() =>
            step === 'start'
              ? back()
              : change({ step: step === 'configure' ? 'start' : 'configure' })
          }
        >
          <ArrowLeft />
          {step === 'start' ? '能力管理器' : '返回'}
        </button>
        <div className="grow" />
        {['选择方式', '组合配置', '确认创建'].map((label, i) => (
          <small
            key={label}
            className={step === ['start', 'configure', 'confirm'][i] ? 'active' : ''}
          >
            {i + 1}　{label}
          </small>
        ))}
        <div className="grow" />
        <button
          disabled={busy}
          onClick={() => {
            if (window.confirm('放弃本次配置？')) {
              update(emptyDraft())
              back()
            }
          }}
        >
          放弃
        </button>
      </div>
      <div className="wizardBody" key={step}>
        {step === 'start' ? (
          <div className="wizardStart">
            <h1>你想创建什么能力？</h1>
            <div className="line packModes">
              <button aria-pressed={ai} disabled={busy} onClick={() => change({ ai: true })}>
                <Sparkles />
                AI 描述需求
              </button>
              <button aria-pressed={!ai} disabled={busy} onClick={() => change({ ai: false })}>
                <LayoutGrid />
                手动选择模板
              </button>
            </div>
            {ai ? (
              <>
                <PackComposer
                  connection={connection}
                  value={text}
                  set={(text) => change({ text })}
                  send={plan}
                  usage={lastPlan?.generation === s.modelGeneration ? lastPlan?.usage : undefined}
                  stop={busy ? () => planning.current?.abort() : undefined}
                  details="仅将需求描述发送给本机模型。生成方案后，需确认才能创建。"
                />
                <h3>试试这些需求</h3>
                <div className="templateGrid">
                  {samples.map(([name, body]) => (
                    <button disabled={busy} key={name} onClick={() => change({ text: body })}>
                      <b>{name}</b>
                      <p>{body}</p>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="templateGrid">
                {(Object.keys(templates) as Template[]).map((kind) => {
                  const [title, desc, parts] = templates[kind],
                    Icon = packIcons[kind]
                  return (
                    <button
                      key={kind}
                      onClick={() =>
                        choose(
                          {
                            kind,
                            name: defaults[kind],
                            parts:
                              kind === 'tool'
                                ? ['dedupe']
                                : kind === 'blank'
                                  ? []
                                  : parts.filter((p) => kind !== 'data' || p !== 'assistant'),
                          },
                          kind,
                        )
                      }
                    >
                      <Icon />
                      <b>{title}</b>
                      <p>{desc}</p>
                    </button>
                  )
                })}
              </div>
            )}
            <small>只使用宿主提供的组件。项目中的脚本不会自动运行。</small>
          </div>
        ) : step === 'configure' ? (
          <>
            <h1>组合能力包</h1>
            {ai && (
              <p>
                本机模型推荐「{templates[pack.kind][0]}」　{text}
              </p>
            )}
            <div className="packColumns">
              <div>
                <label>
                  能力包名称
                  <input
                    value={pack.name}
                    maxLength={40}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                </label>
                <h3>{tools ? '选择动作' : '基础组件'}</h3>
                {pack.kind !== 'blank' && (
                  <p className="line">
                    <strong className="grow">
                      {tools ? '文本输入与结果回执' : templates[pack.kind][0]}
                    </strong>
                    <small>必需</small>
                  </p>
                )}
                {options.map((part: Part) => (
                  <label className="line partOption" key={part}>
                    {components[part]}
                    <div className="grow" />
                    <input
                      type={tools ? 'radio' : 'checkbox'}
                      checked={pack.parts.includes(part)}
                      onChange={() =>
                        edit({
                          parts: tools
                            ? [part]
                            : pack.parts.includes(part)
                              ? pack.parts.filter((p) => p !== part)
                              : [...pack.parts, part],
                        })
                      }
                    />
                  </label>
                ))}
                {(pack.kind === 'chat' || pack.parts.includes('assistant')) && (
                  <label>
                    助手说明（可选，随每次提问发送）
                    <input
                      maxLength={1000}
                      placeholder="例如，用简明中文讲解"
                      value={pack.purpose}
                      onChange={(e) => edit({ purpose: e.target.value })}
                    />
                  </label>
                )}
                <h3>所需服务</h3>
                <p>
                  {tools
                    ? '本地文本处理'
                    : (pack.kind === 'chat' || pack.parts.includes('assistant')
                        ? '本机模型 · 会话 · '
                        : '') + '本地存储'}
                </p>
              </div>
              <div>
                <h3>{tools ? '调用预览' : '界面预览'}</h3>
                <Preview pack={pack} />
                {draft.todo && <p>仍需开发或确认　{draft.todo}</p>}
              </div>
            </div>
            <div className="line packFoot">
              <small className="grow">试用数据不会带入新项目</small>
              <button className="outline" disabled={!pack.name.trim()} onClick={() => test(true)}>
                先试用
              </button>
              <button
                disabled={!pack.name.trim()}
                className="primary"
                onClick={() => change({ step: 'confirm' })}
              >
                下一步
                <ArrowRight />
              </button>
            </div>
          </>
        ) : (
          <>
            <h1>确认创建</h1>
            <div className="block">
              <h2>{pack.name}</h2>
              <p>
                {templates[pack.kind][0]}　{pack.parts.map((k) => components[k]).join(' · ')}
              </p>
              <label>
                包标识
                <input
                  disabled={busy}
                  value={pack.id}
                  maxLength={48}
                  onChange={(e) => edit({ id: e.target.value })}
                />
              </label>
              {!validSlug(pack.id) ? (
                <p role="alert">请以小写字母开头，仅使用小写字母、数字和连字符。</p>
              ) : (
                <p>
                  项目目录　{s.library?.directory}/{pack.id}
                </p>
              )}
              {duplicate && <p role="alert">名称或标识已被使用，请检查已有项目和回收站。</p>}
            </div>
            <label className="line">
              <input
                type="checkbox"
                disabled={busy}
                checked={enable}
                onChange={(e) => change({ enable: e.target.checked })}
              />
              创建后在当前{temporary ? '临时会话' : '工作区'}启用
            </label>
            <p>
              {temporary ? '临时会话退出后不保留内容。' : ''}
              源码项目保留在本机。启用使用本次确认的组件配置，修改源码需要另行审核构建。
            </p>
            <div className="line packFoot">
              <ShieldCheck />
              <small className="grow">不会覆盖已有目录或安装依赖</small>
              <button
                className="primary"
                disabled={busy || duplicate || !validSlug(pack.id)}
                onClick={create}
              >
                <Check />
                确认创建
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  )
}
