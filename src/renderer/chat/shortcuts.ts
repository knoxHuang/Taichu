import { presentation } from '../../shared/capabilities.ts'
import {
  supportsTools,
  supportsCompact,
  artifactName,
  canvasId,
  maxPicks,
} from '../../shared/chatContext.ts'
import type { Provider, Snapshot } from '../../shared/protocol.ts'
import type { Chat, DraftPick } from './useChat.ts'

export const sections = { '/': '命令', $: '技能', '@': '引用', '+': '添加' }
export type Section = keyof typeof sections
export type Trigger = { section: Section; start: number; end: number; query: string }

export function shortcutAt(text: string, caret: number): Trigger | undefined {
  const head = text.slice(0, caret)
  // Match a standalone token, including after a Chinese word. Do not eat
  // URLs, email addresses, shell paths, dollar amounts or arithmetic.
  const match = /(^|[\s，。！？：、（(\p{Script=Han}])([/$@+])([\p{L}\p{N}_-]{0,64})$/u.exec(head)
  if (!match) return
  const [, before = '', sign, query = ''] = match
  if ((sign === '$' || sign === '+') && /^\d/.test(query)) return
  if ((sign === '/' || sign === '+') && /\p{Script=Han}/u.test(before)) return
  if (head.split('\n').at(-1)!.split('`').length % 2 === 0) return
  return { section: sign as Section, start: caret - query.length - 1, end: caret, query }
}

type Action =
  | 'model'
  | 'plan'
  | 'compact'
  | 'new'
  | 'settings'
  | 'context'
  | 'help'
  | 'files'
  | 'discard'
  | 'manage'
export type Choice = {
  title: string
  description: string
  icon: Action | 'skill' | 'workspace' | 'canvas' | 'file' | 'provider'
  action?: Action
  pick?: DraftPick
  provider?: Provider
  disabled?: string
  selected?: boolean
  keywords?: string
}
const commands: Partial<Record<Action, [string, string]>> = {
  model: ['切换模型', '选择本次对话使用的模型'],
  plan: ['计划模式', '仅规划步骤，不执行操作'],
  compact: ['压缩对话', '根据最近上下文生成摘要，保留原消息'],
  new: ['新建对话', '保留当前草稿，开始新话题'],
  settings: ['设置', '管理个性化和项目偏好'],
  context: ['查看上下文', '查看本轮会使用的资料和模型'],
  help: ['快捷输入帮助', '查看用法和键盘操作'],
}

export const compactPick: DraftPick = {
  item: '/compact',
  label: '/compact',
  description: '发送后总结最近上下文，原消息保留',
}

export function compactReason(chat: Chat) {
  const { picks, files, plan } = chat.input
  if (!chat.turns.length) return '先开始对话'
  if (!chat.history.recent.length) return '上轮过长，没有可压缩的历史'
  if (!supportsCompact(picks.length, files.length, plan)) return '请先移除附件、标签和计划模式'
}

export function choicesFor(
  section: Section,
  chat: Chat,
  s: Snapshot | undefined,
  canChat: boolean,
) {
  const { picks, files, plan, text } = chat.input
  const compact = picks.some((p) => p.item === '/compact')
  const list: Choice[] = []
  const native = picks.some((p) => p.item === '/tools')
  const tools: Choice = {
    title: section === '/' ? '/tools' : 'Agent 工具',
    icon: 'provider',
    description: '仅本轮 · 读取、计算和按策略预览',
    pick: {
      item: '/tools',
      label: 'Agent 工具',
      description: '本机 Pi 按需调用工具，可搭配技能。预览遵循当前批准策略。',
    },
    keywords: 'Agent 工具 tools',
    selected: native,
    disabled: chat.textOnly
      ? '仅对话不使用工具'
      : native
        ? '已添加'
        : !canChat
          ? '需要连接模型'
          : !supportsTools(
                picks.map((p) => p.item),
                files.length,
                plan,
              )
            ? '只可搭配技能'
            : picks.length >= maxPicks
              ? '引用已满'
              : undefined,
  }
  const add = (
    icon: Choice['icon'],
    item: DraftPick['item'],
    label: string,
    description: string,
    keywords?: string,
  ) => {
    const selected = picks.some((p) => item === p.item)
    list.push({
      title: label.slice(1),
      description,
      icon,
      pick: { item, label, description },
      keywords,
      selected,
      disabled:
        chat.textOnly && icon !== 'skill'
          ? '仅对话不读取工作区资料'
          : selected
            ? '已添加'
            : compact
              ? '先移除 /compact'
              : native && icon !== 'skill'
                ? '先移除 Agent 工具'
                : picks.length >= maxPicks
                  ? '引用已满'
                  : undefined,
    })
  }
  if (section === '/') {
    for (const id of s?.shortcuts?.commands ?? ['model', 'new', 'settings', 'help']) {
      const action = id as Action
      const info = commands[action]
      if (!info || !Object.hasOwn(commands, action)) continue
      const [title, description] = info
      const disabled =
        chat.inFlight && action === 'model'
          ? '请等待当前回复结束'
          : action === 'compact'
            ? compactReason(chat)
            : action === 'plan' && native
              ? '先移除 Agent 工具'
              : action === 'plan' && compact
                ? '先移除 /compact'
                : undefined
      list.push({
        title: '/' + id,
        description: action === 'plan' && plan ? '关闭计划模式' : title,
        keywords: description,
        icon: action,
        action,
        disabled,
      })
    }
    if (s?.nativeTools) list.push(tools)
  } else if (section === '$') {
    for (const skill of s?.shortcuts?.skills ?? [])
      add(
        'skill',
        '$' + skill.id,
        '$' + skill.name,
        skill.sources.join(' / ') + ' · ' + skill.description,
        skill.name + ' · ' + skill.description + ' · ' + skill.sources.join(' / '),
      )
  } else if (section === '@' && s?.shortcuts) {
    for (const c of [...chat.views.values()].sort(
      (a, b) => Number(!!a.background) - Number(!!b.background),
    )) {
      const p = s.extensions?.find((p) => p.generation === c.generation)
      if (!p?.ready || p.kind !== 'canvas' || c.revision !== s.revision) continue
      add(
        'canvas',
        canvasId(c),
        '@' + p.control.title + ' · ' + c.value,
        (c.background ? '对照画布 · 仅讨论 · ' : '当前画布 · ') + p.control.label + ' ' + c.value,
        p.action + ' 画布',
      )
    }
    add(
      'workspace',
      'workspace',
      '@当前工作区',
      '修订 ' + s.revision + ' · ' + (s.artifacts?.length ?? 0) + ' 个产物和已就绪能力',
      '项目',
    )
    if (s.goal.text.trim())
      add(
        'workspace',
        'goal:' + s.revision,
        '@项目偏好',
        '本轮引用已保存的项目偏好 · R' + s.revision,
      )
    for (const a of [...(s.artifacts ?? [])].reverse()) {
      add(
        'file',
        'artifact:' + a.id,
        '@' + artifactName(s, a),
        a.kind === 'txt' ? '文本正文 · ' + a.bytes + ' B' : '历史产物信息',
        a.kind + ' ' + a.id + ' ' + a.provider,
      )
    }
  } else if (section === '+') {
    list.push({
      title: '引用文本文件',
      description: '⌘ U',
      icon: 'files',
      action: 'files',
      disabled: native ? '先移除 Agent 工具' : compact ? '先移除 /compact' : undefined,
    })
    list.push({
      title: '计划模式',
      description: '仅规划，不执行',
      icon: 'plan',
      action: 'plan',
      selected: plan,
      disabled: !canChat
        ? '需要配置模型'
        : native
          ? '先移除 Agent 工具'
          : compact
            ? '先移除 /compact'
            : undefined,
    })
    if (s?.nativeTools) list.push(tools)
    for (const provider of s?.extensions ?? [])
      if (provider.enabled)
        list.push({
          title: presentation(provider).title,
          description: '打开工作空间',
          icon: 'provider',
          provider,
        })
    list.push({ title: '管理能力', description: '', icon: 'manage', action: 'manage' })
    if (text || picks.length || files.length || plan)
      list.push({ title: '放弃草稿…', description: '', icon: 'discard', action: 'discard' })
  }
  return list
}

export function filterChoices(list: Choice[], query: string) {
  const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
  const q = normalize(query)
  return list.filter((r) => normalize([r.title, r.description, r.keywords].join(' ')).includes(q))
}
