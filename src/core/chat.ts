import { studioDiscovery, type DiscoveryHost } from './studio/discovery.ts'
import { plainMessage as plain, echoedQuestion, questionKey } from '../shared/chatContext.ts'
import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { studioProjectKey, type StudioConversationRef } from '../shared/studio.ts'
import { draftQuestions } from './studio/draftIntent.ts'
import { agentTurn } from './agent/turn.ts'
import type { OperationHost } from './operations.ts'
import { editorCommand } from '../shared/editorCommand.ts'
import { resolveContext } from './chatContext.ts'
import { codeOf, fail, validId, validApproval } from '../shared/protocol.ts'
import type {
  ChatRequest,
  ContextUsage,
  StopChat,
  ThreadChange,
  Snapshot,
  EditorBridge,
  StudioCreationProgress,
} from '../shared/protocol.ts'
import { chatSystem, chatPrompt } from './chatPrompt.ts'
import type { skillLibrary } from './skills.ts'
import type { SteeringPort } from './agent/pi/rpc.ts'
import { askModel } from './agent/text.ts'
import type { proposals } from './proposals.ts'
import type { workspace } from './store.ts'

export function conversations(
  store: ReturnType<typeof workspace>,
  published: () => void,
  agent: ReturnType<typeof proposals>,
  snapshot: () => Snapshot,
  library: ReturnType<typeof skillLibrary>,
  operations: OperationHost,
  discoveryHost?: DiscoveryHost,
) {
  type Run = {
    request: ChatRequest
    controller: AbortController
    port: SteeringPort
    first: ReturnType<typeof output>
    next?: {
      request: ChatRequest
      output: ReturnType<typeof output>
      resolve: () => void
      reject: (e: unknown) => void
      cleanup: () => void
    }
    saved: boolean
  }
  const manualStop = Symbol('stopChat')
  const running = new Map<string, Run>()
  const questions = draftQuestions()
  const discovery = studioDiscovery(discoveryHost, snapshot)
  // Keep readings only for this Core and model generation, outside workspace files.
  const usage = new Map<string, ContextUsage & { turn: string }>()
  function output(x: ChatRequest, stream: (delta: string) => void) {
    const question = /[?？]\s*$/u.test(x.text) ? questionKey(x.text) : ''
    let reading: ContextUsage | undefined
    let text = ''
    let checking = !!question
    return {
      onUsage(value: ContextUsage | undefined) {
        reading = value
      },
      append(delta: string) {
        text += delta
        if (!checking) return stream(delta)
        if (question.startsWith(questionKey(text))) return
        checking = false
        stream(text)
      },
      save(result: string | typeof manualStop, tags: string[] = [], studio?: Parameters<typeof store.appendTurn>[1]) {
        const stopped = result === manualStop
        const reply = stopped ? text : result
        if (stopped) {
          // A possible question echo has not been shown. A partial summary cannot replace history.
          if (checking || !text.trim()) fail('CANCELLED')
          if (tags.includes('/compact')) tags = []
        }
        if (echoedQuestion(x.text, reply)) fail('CHAT_ECHO')
        if (!reply.trim() || reply.length > 12000) fail('BAD_OUTPUT')
        if (
          tags.includes('/compact') &&
          JSON.stringify([{ user: x.text, assistant: reply }]).length > 8000
        )
          fail('CHAT_COMPACT')
        if (checking && text) stream(text)
        store.appendTurn({
          id: x.id,
          thread: x.thread,
          text: x.text,
          reply,
          ...(stopped ? { stopped: true as const } : {}),
          files: x.files.map((f) => f.name),
          ...(x.plan ? { plan: true as const } : {}),
          ...(tags.length ? { tags } : {}),
        }, studio)
        if (reading) usage.set(x.thread, { ...reading, turn: x.id })
        else usage.delete(x.thread)
        published()
      },
    }
  }

  async function handle(
    x: ChatRequest | StopChat,
    signal: AbortSignal,
    stream: (delta: string) => void,
    view: EditorBridge,
    onCreationProgress?: (progress: StudioCreationProgress) => void,
  ) {
    const s = snapshot()
    if (x.workspaceId !== s.workspaceId || x.epoch !== s.epoch || !validId(x.id)) fail('DENIED')
    if (x.op === 'stopChat') {
      const active = Array.from(running.values()).find(
        (r) => r.request.id === x.id || r.next?.request.id === x.id,
      )
      if (!active) fail('CHAT_CHANGED')
      active.controller.abort(manualStop)
      return
    }
    if (x.approval !== undefined && !validApproval(x.approval)) fail('APPROVAL')
    if (x.approvalVersion !== undefined && !validId(x.approvalVersion)) fail('APPROVAL')
    const textOnly = x.approval === 'chat'
    if (x.modelGeneration !== s.modelGeneration) fail('CHAT_CHANGED')
    if (!s.agent) fail('PI_FAILED')
    if (x.steer !== undefined && x.steer !== true) fail('CHAT_INVALID')
    const active = running.get(x.thread)
    if (s.archivedThreads?.includes(x.thread)) fail('CHAT_CHANGED')
    if (x.goalRevision !== undefined && (!s.useGoalInChat || x.goalRevision !== s.revision))
      fail('CHAT_CHANGED')
    if (x.plan !== undefined && typeof x.plan !== 'boolean') fail('CHAT_INVALID')
    if (
      x.personalization !== undefined &&
      (typeof x.personalization !== 'string' || x.personalization.length > 4000)
    )
      fail('CHAT_INVALID')
    if (
      !validId(x.thread) ||
      typeof x.text !== 'string' ||
      !x.text.trim() ||
      x.text.length > 4000 ||
      !Array.isArray(x.files) ||
      x.files.length > 5 ||
      x.files.some(
        (f) =>
          !f ||
          typeof f.name !== 'string' ||
          !f.name ||
          f.name.length > 255 ||
          typeof f.text !== 'string' ||
          f.text.includes('\0') ||
          Object.keys(f).length !== 2,
      ) ||
      x.files.reduce((n, f) => n + Buffer.byteLength(f.text), 0) > 8192
    )
      fail('CHAT_INVALID')
    const turns = s.turns ?? []
    if (
      turns.some((t) => t.id === x.id) ||
      Array.from(running.values()).some((r) => r.request.id === x.id || r.next?.request.id === x.id)
    )
      fail('ID_MISMATCH')
    if (x.canvases !== undefined && (!Array.isArray(x.canvases) || x.canvases.length > 64))
      fail('CHAT_INVALID')
    if (x.picks !== undefined && !Array.isArray(x.picks)) fail('CHAT_INVALID')
    if (textOnly) {
      if (x.picks?.some((p) => typeof p !== 'string' || !(p.startsWith('$') || p === '/compact')))
        fail('APPROVAL')
      x = { ...x, canvases: [], editor: undefined }
    }
    const command = plain(x) ? editorCommand(x, s) : undefined
    if ('adjusted' in x) fail('PROTOCOL')
    if (active) {
      if (!x.steer || active.request.id !== x.parent) fail('CHAT_BUSY')
      // Only decline before writing to the RPC pipe. A client must not replay
      // a steer whose delivery or acceptance is uncertain.
      if (
        command ||
        active.next ||
        !active.port.submit ||
        !plain(x) ||
        !plain(active.request) ||
        active.request.approval !== x.approval ||
        active.request.approvalVersion !== x.approvalVersion ||
        active.request.goalRevision !== x.goalRevision ||
        active.request.personalization !== x.personalization ||
        agent.routesToCanvas(x)
      )
        fail('CHAT_WAIT')
      const message = chatPrompt([], x.text, [], undefined, false, agent.observed(x))
      const follow = output(x, stream)
      return new Promise<undefined>((resolve, reject) => {
        const abort = () => active.controller.abort()
        if (signal.aborted) fail('CANCELLED')
        const submitted = active.port.submit?.(
          message,
          (first) => {
            if (active.controller.signal.aborted) fail('CANCELLED')
            active.first.save(first)
            active.saved = true
          },
          follow.append,
        )
        if (!submitted) fail('CHAT_WAIT')
        signal.addEventListener('abort', abort, { once: true })
        active.next = {
          request: x,
          resolve: () => resolve(undefined),
          reject,
          output: follow,
          cleanup: () => signal.removeEventListener('abort', abort),
        }
      })
    }
    const history = turns.filter((t) => t.thread === x.thread)
    if ((history.at(-1)?.id ?? null) !== x.parent) fail('CHAT_CHANGED')
    if (x.retryOf !== undefined) {
      const source = history.at(-1)
      if (
        !source ||
        source.id !== x.retryOf ||
        source.text !== x.text ||
        source.files.length ||
        source.tags?.length ||
        x.picks?.length ||
        x.files.length ||
        !!source.plan !== !!x.plan
      )
        fail('CHAT_CHANGED')
      history.pop()
    }
    const context = resolveContext(s, x, library)
    const selected = { ...x, canvases: context.canvases }
    const run: Run = {
      request: x,
      controller: new AbortController(),
      port: {},
      first: output(x, stream),
      saved: false,
    }
    running.set(x.thread, run)
    const attempt = AbortSignal.any([run.controller.signal, signal])
    let proposalCommand: string | undefined
    try {
      const prior = questions.take(x)
      const found = await discovery.run(
        s, x, chatPrompt(history, x.text, x.files, context.preferences), view, attempt,
        (value) => (run.saved ? run.next?.output : run.first)?.onUsage(value),
        run.first.append, plain(x) ? run.port : undefined, onCreationProgress,
      ).catch((error): typeof manualStop => {
        if (attempt.reason !== manualStop || codeOf(error) !== 'CANCELLED') throw error
        return manualStop
      })
      if (found === manualStop || (found && 'reply' in found)) {
        const created = typeof found === 'object' ? found : undefined
        if (attempt.aborted && !created?.createdStudio &&
          (s.nativeTools || attempt.reason !== manualStop || signal.aborted)) fail('CANCELLED')
        const reply = found === manualStop || (attempt.aborted && !created?.createdStudio)
          ? manualStop
          : found.reply
        const studio = created?.createdStudio
        const copy = studio ? { thread: randomUUID(), id: randomUUID() } : undefined
        const studioConversation: StudioConversationRef | undefined = studio && {
          thread: copy?.thread ?? x.thread,
          after: copy?.id ?? x.id,
          attached: true,
        }
        if (run.saved && run.next) {
          run.next.output.save(reply)
          run.next.resolve()
        } else {
          run.first.save(reply, context.tags, studio && { key: studioProjectKey(studio.id, studio.projectId), copy })
        }
        if (created?.question && reply !== manualStop) discovery.remember(x.thread, created.question)
        return {
          modelResponded: true as const,
          createdStudio: studio?.generation,
          studioProjectId: studio?.projectId,
          studioConversation,
          studioNext: attempt.aborted ? undefined : created?.studioNext,
        }
      }
      const unavailable = found?.unavailable
      if (context.native) {
        let responded = false
        const reply = await agentTurn(
          operations,
          s,
          x,
          context,
          view,
          attempt,
          () => {
            responded = true
          },
          run.first.onUsage,
          prior,
        )
        if (attempt.aborted) fail('CANCELLED')
        if (typeof reply !== 'string') {
          run.first.save(reply.reply, context.tags)
          if (reply.parts) questions.remember(x, reply.parts)
          return
        }
        run.first.save(reply, context.tags)
        return { modelResponded: responded || undefined }
      }
      const observed = agent.observed(selected)
      // Only a complete user command can request a local preview. Model output
      // never enters this branch. Commit the answer after the editor reports back.
      if (command) {
        let reply = command.reply
        const expected = command.adjustment ?? command.expected
        if (expected) {
          const target = x.editor?.target
          if (!validId(target)) fail('PROTOCOL')
          const change = command.adjustment
          const origin = x.canvases?.find((c) => c?.target === target && !c.background)
          const provider = s.extensions?.find((p) => p.generation === origin?.generation)
          if (!origin || provider?.kind !== 'canvas') fail('CHAT_CHANGED')
          const summary = provider.control.label + ' ' + origin.value + ' → ' + expected.value
          if (change) {
            const decision = await view({ target, phase: 'review', change, summary }, attempt)
            if (attempt.aborted) fail('CANCELLED')
            if (!('approved' in decision) || decision.approved !== true) fail('PREVIEW_DECLINED')
            agent.observed(selected)
          }
          const ack = await view(
            change ? { target, phase: 'apply', change, summary } : { target, phase: 'read' },
            attempt,
          )
          if (attempt.aborted) fail('CANCELLED')
          if (!('reading' in ack) || !isDeepStrictEqual(ack.reading, expected))
            reply = command.adjustment
              ? '未能确认调整。请检查当前编辑器的状态和数值后重试。'
              : '未能确认当前读数。请检查原编辑器后重新查询。'
        }
        run.first.save(reply, ['@当前画布'])
        return
      }
      const proposed =
        !textOnly && context.allowProposal && s.agent.name !== 'Codex'
          ? await agent.fromChat(selected, attempt)
          : undefined
      proposalCommand = proposed?.offer?.command
      const result =
        proposed?.reply ??
        (await askModel(
          chatPrompt(history, x.text, x.files, context.preferences, x.plan, observed, {
            ...context,
            editor: !!x.editor,
          }),
          attempt,
          {
            kind: 'chat',
            system: chatSystem(s.agent) + (unavailable ? '\n' + unavailable + '可以继续文字讨论。不要承诺执行。' : ''),
            onText: run.first.append,
            onUsage: (value) => (run.saved ? run.next?.output : run.first)?.onUsage(value),
            steer: plain(x) ? run.port : undefined,
          },
        ).catch((error): typeof manualStop => {
          if (attempt.reason !== manualStop || codeOf(error) !== 'CANCELLED') throw error
          return manualStop
        }))
      if (attempt.aborted && (attempt.reason !== manualStop || signal.aborted || proposed))
        fail('CANCELLED')
      // The model can finish while its process is exiting. Keep only text already streamed.
      const reply = attempt.aborted ? manualStop : result
      if (run.saved && run.next) {
        run.next.output.save(reply)
        run.next.resolve()
      } else {
        run.first.save(
          unavailable && typeof reply === 'string' ? unavailable + '本轮未创建工程。\n\n' + reply : reply,
          context.tags,
        )
        run.next?.reject(Error(reply === manualStop ? 'CANCELLED' : 'CHAT_CHANGED'))
      }
      return { offer: proposed?.offer, modelResponded: !proposed || !!proposed.offer || undefined }
    } catch (e) {
      run.next?.reject(e)
      if (run.saved) return
      if (proposalCommand) agent.discard(proposalCommand)
      throw e
    } finally {
      run.next?.cleanup()
      running.delete(x.thread)
    }
  }
  function change(x: ThreadChange) {
    if (running.has(x.thread)) fail('CHAT_BUSY')
    store.changeThread(x)
    if (x.action === 'delete') usage.delete(x.thread)
    if (x.action === 'archive' || x.action === 'delete') {
      questions.forget(x.thread)
      discovery.forget(x.thread)
    }
    published()
  }
  return {
    handle,
    change,
    usage,
    busy: () => running.size > 0,
    stop: () => running.forEach((run) => run.controller.abort()),
  }
}
