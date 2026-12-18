import { randomUUID } from 'node:crypto'
import { autoPreview, fail, validId, viewKey } from '../shared/protocol.ts'
import type {
  Intent,
  Snapshot,
  Tool,
  AgentRequest,
  ExtensionRequest,
  ChatRequest,
  Offer,
  Result,
} from '../shared/protocol.ts'
import { route } from '../shared/editorCommand.ts'
import { parseTool, prompt, choicePrompt, parseChoice } from './canvasProposal.ts'
import { askPi } from './agent/pi/rpc.ts'
import type { viewRevocations } from './viewRevocations.ts'

export function proposals(
  snapshot: () => Snapshot,
  check: (i: Intent) => unknown,
  save: (tool?: Tool) => void,
  changed: () => void,
  views: ReturnType<typeof viewRevocations>,
  record: (id: string, line: string) => void,
) {
  type Attempt = {
    intent: Intent
    initial: number
    baseEdit: number
    source?: { turn: string; initial: number; label: string }
    controller: AbortController
    tool?: Tool
    phase: 'waiting' | 'review' | 'approved' | 'drawn' | 'feedback'
    expires: number
  }
  const applied = new Map<string, NonNullable<Attempt['source']> & { command: string }>()
  let current: Attempt | undefined
  function clear() {
    const old = current
    current = undefined
    old?.controller.abort()
  }
  function valid(a: Attempt) {
    if (current !== a || a.expires <= Date.now()) fail('CANCELLED')
    check(a.intent)
  }
  function observed(x: ChatRequest) {
    const s = snapshot()
    const sources = x.canvases ?? []
    if (!Array.isArray(sources) || sources.length > 64) fail('INVALID_INPUT')
    return sources.flatMap((c) => {
      const p = s.extensions?.find(
        (p) => p.generation === c?.generation && p.kind === 'canvas' && p.ready && p.enabled,
      )
      if (!p || p.kind !== 'canvas' || c.revision !== s.revision) return []
      check({
        action: p.action,
        workspaceId: s.workspaceId,
        command: x.id,
        target: c.target,
        generation: p.generation,
        revision: c.revision,
        value: c.value,
      })
      return [{ label: p.control.label, value: c.value, view: p.control.title }]
    })
  }
  async function fromChat(
    x: ChatRequest,
    signal: AbortSignal,
  ): Promise<{ reply: string; offer?: Offer } | undefined> {
    const intent = route(x, snapshot())
    if (!intent) return
    const { s, canvases, matches } = intent
    if (!matches.length || !matches.some((p) => p.ready && p.enabled))
      return { reply: '当前没有可用的对应画布工具，未做改动。请在工作区的能力中心检查可用能力。' }
    const sources = x.canvases ?? []
    if (!Array.isArray(sources) || sources.length > 64) fail('INVALID_INPUT')
    const available = canvases.filter(
      (p) => p.enabled && p.ready && sources.some((c) => c?.generation === p.generation),
    )
    if (!available.some((p) => matches.includes(p)))
      return { reply: '画布尚未就绪。请先结束试调或恢复画布，再发出指令。' }
    const raw = await askPi(choicePrompt(x.text, available), signal)
    if (signal.aborted) fail('CANCELLED')
    const action = parseChoice(raw)
    const p = available.find((item) => item.action === action)
    if (!p || !matches.includes(p) || matches.length !== 1)
      return { reply: '无法确定唯一可用的画布动作，未做改动。请一次指定一项调整。' }
    const targets = sources.filter((c) => c?.generation === p.generation)
    if (targets.length !== 1) fail('CHANGED')
    const origin = targets[0]
    if (!origin || !Number.isInteger(origin.value) || origin.revision !== s.revision)
      fail('CHANGED')
    const { generation, target, revision, value } = origin
    const command = randomUUID()
    const result = await handle(
      {
        op: 'propose',
        workspaceId: x.workspaceId,
        generation,
        target,
        revision,
        current: value,
        edit: origin.edit,
        text: x.text,
        command,
      },
      signal,
    )
    if (!current || current.intent.command !== command) fail('CANCELLED')
    current.source = { turn: x.id, initial: value, label: p.control.label }
    const tool = result.tool!
    return {
      offer: {
        generation,
        target,
        revision,
        value,
        command,
        tool,
        edit: origin.edit,
        automaticVersion:
          x.editor?.target === target && autoPreview(x.approval ?? 'ask')
            ? x.approvalVersion
            : undefined,
      },
      reply:
        '已生成「' +
        p.control.title +
        '」提案：' +
        p.control.label +
        ' ' +
        value +
        ' → ' +
        tool.value +
        '。生成时未修改画布。',
    }
  }
  async function handle(x: AgentRequest, signal?: AbortSignal): Promise<Result> {
    const s = snapshot()
    if (x.workspaceId !== s.workspaceId || !validId(x.command)) fail('DENIED')
    if (x.op === 'undone') {
      const p = s.extensions?.find((p) => p.generation === x.generation)
      if (!p || p.kind !== 'canvas') fail('DISABLED')
      check({
        action: p.action,
        workspaceId: x.workspaceId,
        generation: x.generation,
        target: x.target,
        revision: x.revision,
        value: x.value,
        command: x.command,
      })
      const prior = applied.get(viewKey(x.generation, x.target))
      if (prior && prior.command === x.sourceCommand && prior.initial === x.value) {
        applied.delete(viewKey(x.generation, x.target))
        record(prior.turn, '已撤销应用，' + prior.label + '恢复至 ' + x.value + '。')
      }
      return { snapshot: snapshot() }
    }
    if (x.op === 'forget') {
      save()
      changed()
      return { snapshot: snapshot() }
    }
    if (x.op === 'propose') {
      if (!s.pi) fail('PI_FAILED')
      const p = s.extensions?.find(
        (p) => p.generation === x.generation && p.kind === 'canvas' && p.ready && p.enabled,
      )
      if (!p || p.kind !== 'canvas') fail('DISABLED')
      if (typeof x.text !== 'string' || !x.text.trim() || x.text.length > 500) fail('INVALID_INPUT')
      const value = x.current ?? p.control.initial
      const baseEdit = x.edit ?? 0
      if (!Number.isSafeInteger(baseEdit) || baseEdit < 0) fail('INVALID_INPUT')
      const intent = {
        action: p.action,
        value,
        command: x.command,
        target: x.target,
        revision: x.revision,
        generation: x.generation,
        workspaceId: s.workspaceId,
      }
      check(intent)
      if (current && current.expires > Date.now()) fail('BUSY')
      clear()
      const a: Attempt = {
        intent,
        initial: value,
        baseEdit,
        controller: new AbortController(),
        phase: 'waiting',
        expires: Date.now() + 60000,
      }
      current = a
      try {
        const attempt = signal
          ? AbortSignal.any([a.controller.signal, signal])
          : a.controller.signal
        const response = await askPi(prompt(x.text, p, value), attempt)
        if (attempt.aborted) fail('CANCELLED')
        valid(a)
        a.tool = parseTool(response, p, x.text, value)
        a.intent.value = a.tool.value
        a.phase = 'review'
        return { snapshot: snapshot(), tool: a.tool }
      } catch (e) {
        if (current === a) clear()
        throw e
      }
    }
    const a = current
    if (!a || a.intent.command !== x.command) fail('DENIED')
    if (x.op === 'dismiss') {
      clear()
      if (a.source && a.phase === 'review') record(a.source.turn, '提案已关闭，未应用。')
      return { snapshot: snapshot() }
    }
    valid(a)
    if (x.op === 'revise' && a.phase === 'review' && a.tool) {
      // A user adjustment replaces only the reviewed value. The binding stays unchanged.
      const next = { ...a.intent, value: x.value }
      check(next)
      a.intent = next
      a.tool = { ...a.tool, value: x.value }
      return { snapshot: snapshot(), tool: a.tool }
    }
    if (x.op === 'remember' && a.phase === 'review' && a.tool) {
      save(a.tool)
      changed()
      return { snapshot: snapshot() }
    }
    const provider = s.extensions?.find((p) => p.generation === a.intent.generation)
    if (
      x.op === 'feedback' &&
      a.phase === 'drawn' &&
      provider?.kind === 'canvas' &&
      x.value === a.intent.value
    ) {
      a.phase = 'feedback'
      try {
        const key = viewKey(a.intent.generation, a.intent.target)
        applied.delete(key)
        if (a.source) {
          applied.set(key, { ...a.source, command: a.intent.command })
          record(
            a.source.turn,
            '已应用并核验：' +
              a.source.label +
              ' ' +
              a.source.initial +
              ' → ' +
              a.intent.value +
              '。',
          )
        }
        // This turn has no path back to the proposal decoder.
        const explanation = await askPi(
          'Verified control value: ' + x.value + '. Acknowledge the reading in JSON.',
          a.controller.signal,
        )
        valid(a)
        return { snapshot: snapshot(), explanation: explanation.slice(0, 200) }
      } finally {
        if (current === a) clear()
      }
    }
    fail('DENIED')
  }
  return {
    handle,
    fromChat,
    routesToCanvas: (x: ChatRequest) => !!route(x, snapshot()),
    observed,
    discard(command: string) {
      if (current?.intent.command === command) clear()
    },
    busy: () => !!current && current.expires > Date.now(),
    clear,
    detach(generation: string, target?: string) {
      if (target) applied.delete(viewKey(generation, target))
      else
        for (const key of applied.keys()) if (key.startsWith(generation + ':')) applied.delete(key)
    },
    revoked(x: Extract<ExtensionRequest, { op: 'viewAck' }>) {
      for (const [id, source] of applied) {
        if (source.command !== x.command) continue
        applied.delete(id)
        record(
          source.turn,
          x.outcome === 'restored'
            ? '已撤权，画布恢复至 ' + x.value + '。'
            : '已撤权，画布当前值为 ' + x.value + '。',
        )
      }
    },
    invalidate() {
      if (current)
        try {
          valid(current)
        } catch {
          if (current.phase === 'drawn' || current.phase === 'feedback')
            views.freeze(current.intent)
          clear()
        }
    },
    confirm(i: Intent) {
      const a = current
      if (
        !a ||
        a.phase !== 'review' ||
        Object.entries(a.intent).some(([key, v]) => i[key as keyof Intent] !== v)
      )
        fail('DENIED')
      valid(a)
      a.intent = i
      a.phase = 'approved'
    },
    dispatch(i: Intent) {
      const a = current
      if (!a || a.phase !== 'approved' || a.intent !== i) fail('DENIED')
      valid(a)
      a.phase = 'drawn'
      views.track(i, a.initial, a.baseEdit)
    },
  }
}
