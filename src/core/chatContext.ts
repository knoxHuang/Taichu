import { readArtifact } from './artifacts.ts'
import {
  allowsProposal,
  supportsTools,
  supportsCompact,
  artifactName,
  canvasId,
  maxPicks,
} from '../shared/chatContext.ts'
import {
  fail,
  validId,
  type ChatRequest,
  type Snapshot,
  type CanvasState,
} from '../shared/protocol.ts'

import type { skillLibrary } from './skills.ts'
type Library = ReturnType<typeof skillLibrary>
export function shortcuts(connected: boolean, catalog: ReturnType<Library['scan']>) {
  return {
    commands: connected
      ? ['model', 'plan', 'compact', 'new', 'context', 'settings', 'help']
      : ['model', 'new', 'settings', 'help'],
    skills: catalog,
  }
}

export function resolveContext(s: Snapshot, x: ChatRequest, library?: Library) {
  const picks = x.picks === undefined ? [] : x.picks
  if (!Array.isArray(picks) || picks.length > maxPicks) fail('CHAT_INVALID')
  const native = picks.includes('/tools')
  if (x.studioTarget !== undefined) {
    const target = x.studioTarget
    if (!native || !target || !validId(target.generation)) fail('CHAT_INVALID')
    const provider = s.studios?.find((p) => p.generation === target.generation && p.enabled && p.ready)
    if (!provider || (target.projectId !== undefined && !provider.projects?.includes(target.projectId)))
      fail('CHANGED')
    if (x.editor?.kind === 'studio' &&
      (x.editor.generation !== target.generation || x.editor.projectId !== target.projectId)) fail('CHANGED')
  }
  if (x.editor?.kind === 'studio' && (!native || picks.length !== 1 || x.canvases?.length))
    fail('TOOL_MODE')
  if (native && (!s.nativeTools || x.retryOf || !supportsTools(picks, x.files.length, x.plan)))
    fail('TOOL_MODE')
  const tags: string[] = []
  const guidance: string[] = []
  const required = new Set<string>()
  const references: unknown[] = []
  const canvases: CanvasState[] = []
  const seen = new Set<string>()
  let bytes = x.files.reduce((n, f) => n + Buffer.byteLength(f.text), 0)
  for (const id of picks) {
    if (!id || typeof id !== 'string') fail('CHAT_INVALID')
    if (seen.has(id)) fail('CHAT_INVALID')
    seen.add(id)
    if (id === '/tools') {
      if (x.editor?.kind === 'studio') {
        const { label, generation, bindingId, projectId } = x.editor
        if (bindingId !== undefined && !validId(bindingId)) fail('CHAT_INVALID')
        const provider = s.studios?.find((p) => p.generation === generation)
        if (!provider || (projectId !== undefined && !provider.projects?.includes(projectId)) ||
          typeof label !== 'string' || !label.trim() || label.length > 80)
          fail('CHAT_INVALID')
        tags.push('@' + provider.title + ' · ' + label)
      } else tags.push('@Agent 工具')
    } else if (id === '/compact') {
      if (!supportsCompact(picks.length - 1, x.files.length, x.plan) || !x.parent)
        fail('CHAT_INVALID')
      guidance.push(
        '将下面提供的最近对话压缩为简明的交接摘要，保留已确认的目标、决定、约束与未决事项。不要执行操作，不猜测缺失历史。控制在 800 字内。',
      )
      tags.push(id)
    } else if (id.startsWith('$')) {
      const skill = library?.resolve(id.slice(1))
      if (!skill) fail('CHAT_REFERENCE')
      tags.push('$' + skill.name)
      if (native) for (const name of skill.tools) required.add(name)
      guidance.push(
        '本轮显式选择的 Agent Skill ' +
          skill.name +
          '。按以下方法提供建议，不能执行脚本、读取其他文件或提升权限。\n' +
          skill.body,
      )
    } else if (id === 'workspace') {
      tags.push('@当前工作区')
      references.push({
        修订: s.revision,
        产物数量: s.artifacts?.length ?? 0,
        可用能力:
          s.extensions
            ?.filter((p) => p.ready)
            .map((p) => p.action)
            .slice(0, 32) ?? [],
      })
    } else if (id === 'goal:' + s.revision && s.goal.text.trim()) {
      tags.push('@项目偏好')
    } else if (id.startsWith('canvas:')) {
      const canvas = x.canvases?.find((c) => c && canvasId(c) === id)
      const provider = s.extensions?.find((p) => p.generation === canvas?.generation)
      if (
        !canvas ||
        !provider?.ready ||
        provider.kind !== 'canvas' ||
        canvas.revision !== s.revision
      )
        fail('CHAT_REFERENCE')
      canvases.push(canvas)
      tags.push('@' + provider.control.title + ' · ' + canvas.value)
    } else {
      const file = s.artifacts?.find((a) => 'artifact:' + a.id === id)
      if (!file) fail('CHAT_REFERENCE')
      const name = artifactName(s, file)
      const data = readArtifact(s.directory, file)
      tags.push('@' + name)
      if (file.kind === 'txt') {
        bytes += data.length
        if (bytes > 8192) fail('CHAT_BUDGET')
        references.push({ 名称: name, 正文: data.toString('utf8') })
      } else
        references.push({
          名称: name,
          格式: file.kind,
          字节: data.length,
          参数: file.value,
        })
    }
  }
  if (Buffer.byteLength(guidance.join('\n')) > 49152) fail('SKILL_LIMIT')
  const compact = seen.has('/compact')
  const includeProject = x.goalRevision !== undefined || seen.has('goal:' + s.revision)
  const selected = picks.length ? canvases : x.canvases
  if (tags.some((tag) => tag.length > 260 || /[\r\n\u2028\u2029]/.test(tag))) fail('CHAT_INVALID')
  return {
    tags,
    preferences:
      native || compact
        ? undefined
        : {
            personal: x.personalization,
            project: includeProject ? s.goal.text : undefined,
          },
    guidance,
    references,
    compact,
    canvases: selected,
    native,
    required,
    allowProposal: allowsProposal(picks, canvases),
  }
}
