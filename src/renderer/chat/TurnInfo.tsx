import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { autoPreview, type Snapshot } from '../../shared/protocol.ts'
import { allowsProposal, plainMessage } from '../../shared/chatContext.ts'
import { editorCommand, readOnlyTools, route } from '../../shared/editorCommand.ts'
import type { Chat } from './useChat.ts'

// A draft is only a preview. Core resolves references and validates the live target again.
export function turnInfo(chat: Chat, s: Snapshot | undefined, connected: boolean) {
  const { text, plan, files, picks } = chat.input
  const ids = picks.map((p) => p.item)
  const { canvases, editor } = chat.canvasContext(chat.input)
  const request = { text, plan, files, picks: ids, canvases, editor }
  const native = ids.includes('/tools')
  const compact = ids.includes('/compact')
  const count = chat.history.recent.length
  const result = (
    mode: 'blocked' | 'chat' | 'local' | 'tools' | 'proposal',
    label: string,
    rule: string,
    details: string,
    warn = false,
  ) => ({
    mode,
    label,
    rule,
    details,
    local: mode === 'local',
    warn,
    history: mode === 'chat',
    canvases,
  })
  if (!connected || !s?.agent)
    return result('blocked', '上下文', '未连接', '连接模型后才能发送。草稿仍会保留。')
  const automatic = autoPreview(chat.approval?.mode ?? 'ask')
  if (chat.textOnly && ids.some((id) => id !== '/compact' && !id.startsWith('$')))
    return result(
      'blocked',
      '仅对话',
      '无法发送',
      '仅对话不使用工具和工作区引用。请移除对应标签或切换批准策略。',
    )
  if (native && !s.nativeTools)
    return result(
      'blocked',
      '工具不可用',
      '无法发送',
      '当前模型不支持 Agent 工具。请移除工具标签或切回本机直连模型。',
    )
  if (chat.selected)
    return result(
      'tools',
      '当前选区',
      readOnlyTools(text) ? '只读工具' : '修改前确认',
      '只提供当前选区的获准属性。改动需在对话中确认，可撤销，不自动保存。',
    )
  if (chat.directing)
    return result(
      'proposal',
      chat.directing.label,
      '导演委托',
      '按当前目标和制作选项提交。需要批准时会先显示范围，生成的候选由你决定是否采用。',
    )
  const explicit = editorCommand(request, s)
  if (native)
    return readOnlyTools(text, explicit)
      ? result('tools', '仅本轮', '只读工具', '可读取获准的状态或计算。本轮不提供修改预览的工具。')
      : result(
          'tools',
          '仅本轮',
          automatic ? '自动预览' : '预览前确认',
          automatic
            ? '工具可在当前画布应用一次可撤销预览。不会另存或发布。'
            : '读取获准的状态和计算无需逐次确认。工具申请修改时，先核对目标和数值。拒绝后停止，不会自动重试。',
        )
  if (plainMessage(request) && explicit) {
    if (explicit.adjustment)
      return result(
        'local',
        '不发模型',
        automatic ? '直接预览' : '预览前确认',
        automatic
          ? '发送后，太初会直接将当前画布调到 ' +
              explicit.adjustment.value +
              '，无需再次确认。可撤销，不会另存或发布。'
          : '太初会在本机请求确认，批准后才将当前画布调到 ' + explicit.adjustment.value + '。',
        true,
      )
    return result(
      'local',
      '不发模型',
      explicit.expected ? '本机核对' : '不调整',
      explicit.expected ? '太初只核对当前画布数值，不修改画布。' : explicit.reply,
    )
  }
  const proposal =
    !chat.textOnly && s.agent.name !== 'Codex' && allowsProposal(ids, canvases) && route(request, s)
  if (proposal) {
    if (
      !proposal.matches.some(
        (p) => p.ready && p.enabled && canvases.some((c) => c.generation === p.generation),
      )
    )
      return result('local', '不发模型', '画布未就绪', '没有匹配的可用画布。请检查画布和能力状态。')
    return result(
      'proposal',
      '画布资料',
      automatic && editor ? '自动预览' : '提案待审',
      automatic && editor
        ? '可自动应用当前画布上通过校验的提案，预览可撤销。'
        : 'Pi 可以生成画布提案。你可以调整或拒绝，批准后才应用预览。目标变化后需重新核对。',
    )
  }
  const rule = plan ? '仅计划' : compact ? '生成摘要' : '文字回复'
  const details = plan
    ? '只规划步骤，不执行操作。'
    : compact
      ? '发送后根据可用历史生成摘要。原消息保留，后续对话从最新摘要开始。'
      : chat.textOnly
        ? '只回复文字，不读取画布或调用工具。'
        : '当前消息仅需文字回复，不修改作品。'
  const label = chat.pending
    ? '回复中'
    : count
      ? '带入 ' + count + ' 轮'
      : chat.turns.length
        ? '未带入历史'
        : '上下文'
  return result('chat', label, rule, details, !chat.pending && chat.history.truncated)
}

export function ContextInfo({
  chat,
  s,
  info,
  location,
}: {
  chat: Chat
  s?: Snapshot
  info: ReturnType<typeof turnInfo>
  location: string
}) {
  const [expanded, setExpanded] = useState(false)
  const { picks, files } = chat.input
  const compact = picks.some((p) => p.item === '/compact')
  const total = chat.turns.length
  const count = chat.history.recent.length
  const start = total - count
  const included = info.history && !chat.pending
  const labels = picks.filter((p) => !p.item.startsWith('/')).map((p) => p.label)
  if (
    info.history &&
    !compact &&
    s?.useGoalInChat &&
    s.goal.text.trim() &&
    !picks.some((p) => p.item.startsWith('goal:'))
  )
    labels.unshift('项目偏好')
  if (info.history && !compact && chat.personalized) labels.unshift('个性化')
  if (info.history && !picks.length)
    for (const c of info.canvases) {
      const p = s?.extensions?.find((p) => p.generation === c.generation)
      if (p?.kind === 'canvas' && p.ready && p.enabled && c.revision === s?.revision)
        labels.push('画布读数 · ' + p.control.title + ' ' + c.value)
    }
  const destination =
    location === '本机推理'
      ? '太初使用本机 MLX 权重推理。'
      : location === '上游未知'
        ? '连接本机接口，无法确认推理位置，内容可能转发至云端。'
        : location === '网关转发'
          ? 'Magpie 在本机运行，内容可能转发至云端。'
          : '本轮内容会发送给远程模型服务。'
  return (
    <>
      <button
        className="contextDetails"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? '收起上下文详情' : '查看上下文详情'}
        <ChevronDown />
      </button>
      {expanded && (
        <div className="contextBody">
          <p>
            {included && total
              ? '预计带入 ' + count + ' / ' + total + ' 轮'
              : included
                ? '新对话，尚无历史。'
                : info.label}
          </p>
          {included && total > 0 && (
            <>
              <div className="turnRange" aria-hidden="true">
                {chat.turns.slice(-8).map((turn, i) => {
                  const n = Math.max(0, total - 8) + i + 1
                  return (
                    <span key={turn.id} data-included={n > start}>
                      {n}
                    </span>
                  )
                })}
              </div>
              {count > 0 && (
                <p>
                  带入第 {start + 1}
                  {count > 1 ? ' 至 ' + total : ''} 轮
                  {chat.turns[start]?.tags?.includes('/compact') ? '，从摘要开始' : ''}
                </p>
              )}
              <small>历史最多 6 轮，含格式在内上限约 8,000 字符。</small>
              {chat.history.truncated && (
                <p className="remoteLabel">
                  第 {start} 轮过长，
                  {count ? '该轮及更早内容未带入。' : '没有可带入的历史，请在本轮补充要点。'}
                </p>
              )}
            </>
          )}
          {info.history && chat.pending && (
            <p>引导消息沿用当前请求。排队时，历史会在轮到这条消息时重新计算。</p>
          )}
          {info.local ? (
            <p>太初在本机处理，不会将本轮消息、历史或偏好发给模型。</p>
          ) : !s?.agent || info.mode === 'blocked' ? (
            <p>{info.details}</p>
          ) : (
            <>
              {info.mode === 'tools' && chat.selected ? (
                <p>
                  选区内可补充上次缺少的信息。只向模型发送本轮查询或补全后的要求、工具说明和必要读数。
                  新指令会结束上次追问。不会附带完整对话或偏好。
                </p>
              ) : info.mode === 'tools' ? (
                <p>
                  仅本轮消息、所选技能、获准工具说明和必要结果。不带历史与偏好。
                  {info.canvases.length > 0 &&
                    '画布读取和预览工具均可用时，会带上当前控件的核验读数。'}
                </p>
              ) : info.mode === 'proposal' ? (
                <p>仅本轮要求与画布动作、控件及读数。不带历史与偏好。</p>
              ) : (
                <p>
                  {compact ? '摘要要求' : '本轮消息'}
                  {chat.input.plan ? ' · 计划模式' : ''}
                  {files.length ? ' · 附件 ' + files.length + ' 个（含正文）' : ''}
                </p>
              )}
              {labels.length > 0 && <small>{labels.join(' · ')}</small>}
              {files.length > 0 && <small>{files.map((f) => f.name).join(' · ')}</small>}
              <hr />
              <p>
                {s.agent.name} · {s.agent.model}
              </p>
              <small>{destination}</small>
            </>
          )}
        </div>
      )}
    </>
  )
}
