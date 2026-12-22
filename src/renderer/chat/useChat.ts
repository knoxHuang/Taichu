import type { ChatResult } from '../../desktop/bridge.ts'
import { useStudioSelection } from './useStudioSelection.ts'
import type { StudioConversation } from '../ui/StudioSlot.tsx'
import type { StudioConversationRef } from '../../shared/studio.ts'
import type { ActiveEditor } from '../ui/activeEditor.ts'
import { supportsTools, canvasId, recentHistory, plainMessage } from '../../shared/chatContext.ts'
import { useMemo, useState, useRef, useReducer, useLayoutEffect } from 'react'
import { threadSummaries } from '../../shared/threads.ts'
import type {
  Approval,
  Snapshot,
  Offer,
  CanvasState,
  ChatPick,
  ChatRequest,
  StudioCreationProgress,
} from '../../shared/protocol.ts'
import { scope } from '../workspace.ts'
export type DraftPick = { item: ChatPick; label: string; description: string }
type Input = {
  text: string
  files: File[]
  picks: DraftPick[]
  error?: string
  settings?: ChatResult['settings']
  retry?: boolean
  plan?: boolean
}
// The desktop sends text fragments, but only the active answer needs to
// render them. Keep the text with the request across workbench tab changes.
function replyStream() {
  let text = ''
  const changes = new EventTarget()
  return {
    read: () => text,
    subscribe(notify: () => void) {
      changes.addEventListener('change', notify)
      return () => changes.removeEventListener('change', notify)
    },
    append(delta: string) {
      text += delta
      changes.dispatchEvent(new Event('change'))
    },
  }
}
type Pending = {
  selectionVersion: number
  editor?: ActiveEditor
  id: string
  thread: string
  stream: ReturnType<typeof replyStream>
  text: string
  input: Input
  request: Omit<ChatRequest, 'files' | 'parent'>
  review: (offer: Offer, text: string) => void
  creation?: {
    live: () => boolean
    open: (
      result: ChatResult,
      fallback: StudioConversationRef,
      current: (thread: string) => boolean,
    ) => void
  }
  creationStatus?: 'understanding' | 'confirming' | StudioCreationProgress
  stopping?: boolean
}
type Batch = {
  key: string
  target: { directory: string; workspaceId: string }
  parent: string | null
  jobs: Pending[]
  stopping?: boolean
  dispatched?: boolean
  extra?: { job: Pending; result: Promise<ChatResult> }
}
const empty: Input = { text: '', files: [], picks: [] }
const summaryPrompt = '整理当前对话摘要'
const hasDraft = (d: Input) => !!(d.text || d.files.length || d.picks.length || d.plan)

function emptyStudioThread(studio: string, archived: Set<string>) {
  const base = 'studio/' + studio
  let thread = base
  for (let i = 2; archived.has(thread); i++) thread = base + '-' + i
  return thread
}

export function useChat(
  s: Snapshot | undefined,
  approval: Approval | undefined,
  personalization: string | undefined,
  temporary: boolean,
  views: Map<string, CanvasState>,
  activeEditor: { current: ActiveEditor | undefined },
  homeTarget: string | undefined,
  review: (offer: Offer, text: string) => void,
  creation?: Pending['creation'],
  director?: StudioConversation,
  project?: string,
  studioGeneration?: string,
  projectId?: string,
) {
  const studio = useStudioSelection(project, studioGeneration)
  const key = scope(s)
  const selectionKey = project ? JSON.stringify([key, project]) : key
  const [selection, setSelection] = useState<Record<string, string>>({})
  const [inputs, setInputs] = useState<Record<string, Input>>({})
  const drafts = useRef(inputs)
  const batches = useRef(new Map<string, Batch>())
  const directorRequests = useRef(new Set<string>())
  const [, redraw] = useReducer((v: number) => v + 1, 0)
  const [held, setHeld] = useState<Record<string, Input[]>>({})
  const initial = useMemo(() => crypto.randomUUID(), [key])
  const archived = useMemo(() => new Set(s?.archivedThreads), [s?.archivedThreads])
  const chosenThread = selection[selectionKey]
  const origin = director?.origin
  const previousCreation = origin && s?.turns?.some((turn) => turn.id === origin.after && turn.thread === origin.thread)
    ? origin.thread
    : undefined
  const links = s?.studioThreads
  const linked = project && links && Object.hasOwn(links, project) ? links[project] : undefined
  const thread = project
    ? [chosenThread, linked, previousCreation].find((id) => id && !archived.has(id)) ?? emptyStudioThread(project, archived)
    : chosenThread ?? initial
  const isArchived = !!thread && archived.has(thread)
  const inputKey = JSON.stringify([key, thread])
  const bindingId = useMemo(
    () => crypto.randomUUID(),
    [inputKey, selectionKey, studio.binding, approval?.version, s?.modelGeneration],
  )
  const current = useRef(inputKey)
  const approvalVersion = useRef(approval?.version)
  useLayoutEffect(() => {
    approvalVersion.current = approval?.version
  }, [approval?.version])
  const selectionVersion = useRef(0)
  useLayoutEffect(() => {
    current.current = inputKey
    selectionVersion.current++
  }, [inputKey, selectionKey])
  // Carry all offline drafts into the first temporary session, never a project.
  useLayoutEffect(() => {
    if (!temporary || selection[key] || !selection.temporary) return
    const next = { ...drafts.current }
    for (const [name, draft] of Object.entries(drafts.current)) {
      const [owner, id] = JSON.parse(name)
      if (owner !== 'temporary') continue
      next[JSON.stringify([key, id])] = draft
      delete next[name]
    }
    drafts.current = next
    setInputs(next)
    select(selection.temporary)
  }, [key, temporary])
  const batch = batches.current.get(inputKey)
  const input = inputs[inputKey] ?? empty
  const turns = useMemo(
    () => (s?.turns ?? []).filter((t) => t.thread === thread),
    [s?.turns, thread],
  )
  // Keep the draft but never silently pass the old thread to another runner.
  const lastAgent = useRef(new Map<string, boolean>())
  const codex = s?.agent?.name === 'Codex'
  useLayoutEffect(() => {
    if (!s?.agent) return
    const previous = lastAgent.current.get(selectionKey)
    lastAgent.current.set(selectionKey, codex)
    if (previous === undefined || previous === codex || !turns.length) return
    const next = crypto.randomUUID()
    const draft = drafts.current[inputKey]
    if (draft) {
      put(JSON.stringify([key, next]), draft)
      put(inputKey, empty)
    }
    select(next)
  }, [selectionKey, codex, !!s?.agent])
  const history = useMemo(() => recentHistory(turns), [turns])
  const completed = useMemo(() => new Set(turns.map((t) => t.id)), [turns])
  const [pending, ...queued] = batch?.jobs.filter((job) => !completed.has(job.id)) ?? []
  const responding = (id: string) => batches.current.has(JSON.stringify([key, id]))
  const titles = useMemo(() => threadSummaries(s ?? {}, 'last'), [s?.turns, s?.threadMeta])
  const threads = new Map<string, { id: string; title: string; last?: string }>(titles)
  for (const item of director?.items ?? []) {
    const id = item.conversation?.thread
    if (id && item.text && !threads.has(id)) threads.set(id, { id, title: item.text })
  }
  function addDraft(k: string, title: string) {
    const [owner, id] = JSON.parse(k)
    if (owner === key && !threads.has(id)) threads.set(id, { id, title })
  }
  for (const [k, d] of Object.entries(inputs))
    if (hasDraft(d)) addDraft(k, d.text || d.files[0]?.name || d.picks[0]?.label || '计划模式')
  for (const [k, q] of batches.current) if (q.jobs[0]) addDraft(k, q.jobs[0].text)
  for (const [k, items] of Object.entries(held)) if (items[0]) addDraft(k, items[0].text)
  function select(id: string, owner = selectionKey) {
    setSelection((all) => ({ ...all, [owner]: id }))
  }
  function resetThread() {
    if (!project) return select(crypto.randomUUID())
    setSelection((all) => {
      const next = { ...all }
      delete next[selectionKey]
      return next
    })
  }
  function put(k: string, d: Input) {
    const next = { ...drafts.current }
    if (hasDraft(d) || d.error) next[k] = d
    else delete next[k]
    drafts.current = next
    setInputs(next)
  }
  function forget(id: string, owner = key) {
    const k = JSON.stringify([owner, id])
    put(k, empty)
    setHeld((all) => ({ ...all, [k]: [] }))
  }
  function edit(
    text: string,
    files = input.files,
    error?: string,
    retry = false,
    plan = input.plan,
    picks = input.picks,
  ) {
    if (!project && !chosenThread) select(thread)
    put(inputKey, { text, files, error, retry, plan, picks })
  }
  function add(files: File[]) {
    if (input.picks.some((p) => p.item === '/tools'))
      return edit(input.text, input.files, '使用附件前请先移除 Agent 工具。')
    if (input.picks.some((p) => p.item === '/compact'))
      return edit(input.text, input.files, '压缩对话时请先移除摘要命令，再添加文件。')
    const next = [...input.files, ...files]
    if (
      next.length > 5 ||
      next.reduce((n, f) => n + f.size, 0) > 8192 ||
      next.some((f) => !/\.(txt|md|csv|json|srt)$/i.test(f.name) || f.name.length > 255)
    )
      return edit(input.text, input.files, '请选择最多 5 个文本文件，合计不超过 8 KB。')
    edit(input.text, next)
  }
  function recover(
    queue: Batch,
    jobs: Pending[],
    error: string,
    settings?: ChatResult['settings'],
  ) {
    // A draft command is local to its Studio selection. Never replay it in global chat.
    const items = jobs
      .filter((job) => job.editor?.state.kind !== 'studio')
      .map((job) => ({ ...job.input, error, settings, retry: true }))
    if (!items.length) {
      const existing = drafts.current[queue.key] ?? empty
      put(queue.key, { ...existing, error, settings, retry: false })
      return
    }
    if (!hasDraft(drafts.current[queue.key] ?? empty)) put(queue.key, items.shift()!)
    if (items.length)
      setHeld((all) => ({ ...all, [queue.key]: [...(all[queue.key] ?? []), ...items] }))
  }
  function restore(i: number) {
    const items = [...(held[inputKey] ?? [])]
    const [saved] = items.splice(i, 1)
    if (!saved) return
    if (hasDraft(input)) items.unshift(input)
    put(inputKey, saved)
    setHeld((all) => ({ ...all, [inputKey]: items }))
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(),
    )
  }
  function withdraw(id: string) {
    if (!batch) return
    const i = batch.jobs.findIndex((j) => j.id === id)
    if (i <= 0 || batch.jobs[i] === batch.extra?.job) return
    recover(batch, batch.jobs.splice(i, 1), '已移出队列')
    redraw()
  }
  async function call(q: Batch, job: Pending, steer = false): Promise<ChatResult> {
    const input = job.input
    try {
      const files = await Promise.all(
        input.files.map(async (f) => ({
          name: f.name,
          text: new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()),
        })),
      )
      if (q.stopping) return { error: '已停止回复' }
      if (files.some((f) => f.text.includes('\0'))) throw Error()
      if (!steer) q.dispatched = true
      const request: ChatRequest = {
        ...job.request,
        files,
        parent: steer ? (q.jobs[0]?.id ?? null) : q.parent,
        ...(steer ? { steer: true as const } : {}),
      }
      let bound = job.editor
      return await window.taichu.chat(
        q.target,
        request,
        job.stream.append,
        async (edit, connected) => {
          const live = () =>
            !job.stopping &&
            !q.stopping &&
            job.selectionVersion === selectionVersion.current &&
            current.current === q.key &&
            approvalVersion.current === job.request.approvalVersion &&
            connected()
          if (edit.phase === 'creationBrief' || edit.phase === 'create') {
            const here = () => live() && !!job.creation?.live()
            if (!request.discover || edit.target !== q.target.workspaceId || !here())
              return { error: 'CHANGED' }
            const content = edit.phase === 'creationBrief'
              ? { kind: 'brief' as const, title: edit.title, text: edit.text, previous: edit.previous }
              : { kind: 'create' as const, summary: edit.summary, confirmedBrief: edit.confirmedBrief }
            job.creationStatus = 'confirming'
            redraw()
            const choice = await studio.request(job.id, content, here)
            if ('editBrief' in choice && here()) {
              const existing = drafts.current[q.key] ?? empty
              if (hasDraft(existing))
                setHeld((all) => ({ ...all, [q.key]: [...(all[q.key] ?? []), existing] }))
              put(q.key, job.input)
              focusComposer()
            }
            return choice
          }
          const active = () =>
            job.editor?.state.kind === 'studio' ? studio.liveEditor.current : activeEditor.current
          if (!bound || !live() || active() !== bound || edit.target !== bound.state.target)
            return { error: 'CHANGED' }
          if (edit.phase === 'review') {
            if (bound.state.kind !== 'studio') return { error: 'DENIED' }
            return studio.request(job.id, { kind: 'preview', summary: edit.summary }, () => live() && active() === bound)
          }
          if (edit.phase === 'apply') {
            if (!(await bound.apply(edit.change, live)) || !live()) return { error: 'UNKNOWN' }
            bound = active()
            if (!bound || bound.state.target !== edit.target) return { error: 'UNKNOWN' }
          }
          const reading = bound.read()
          if (
            edit.phase === 'apply' &&
            edit.change.kind === 'studio' &&
            reading?.kind === 'studio'
          ) {
            const expected = edit.change.values
            if (
              Object.keys(expected).length === Object.keys(reading.values).length &&
              Object.keys(expected).every((key) => expected[key] === reading.values[key])
            )
              studio.track({ id: job.id, editor: bound })
          }
          return reading ? { reading } : { error: 'CHANGED' }
        },
        (progress) => {
          if (!job.stopping && job.creation) {
            job.creationStatus = progress
            redraw()
          }
        },
      )
    } catch {
      return { error: '发送失败，请检查连接和文件的 UTF-8 编码。' }
    }
  }
  async function drain(q: Batch) {
    try {
      while (q.jobs[0]) {
        if (q.stopping) {
          recover(q, q.jobs, '已停止回复')
          break
        }
        const first = q.jobs[0]
        q.dispatched = false
        redraw()
        const result = await call(q, first)
        q.dispatched = false
        const second = q.extra ? await q.extra.result : undefined
        q.extra = undefined
        if (result.error) {
          recover(q, q.jobs, result.error, result.settings)
          break
        }
        q.parent = first.id
        q.jobs.shift()
        if (!q.stopping && result.createdStudio && current.current === q.key && first.creation?.live())
          first.creation.open(
            result,
            { thread: first.thread, after: first.id, attached: true },
            (thread) => current.current === JSON.stringify([key, thread]),
          )
        if (result.offer) {
          if (current.current === q.key) first.review(result.offer, first.text)
          else
            void window.taichu.extension({
              op: 'dismiss',
              workspaceId: q.target.workspaceId,
              command: result.offer.command,
              generation: result.offer.generation,
            })
        }
        if (second && !second.deferred) {
          if (second.error) {
            recover(q, q.jobs, second.error, second.settings)
            break
          }
          const next = q.jobs.shift()!
          q.parent = next.id
          if (second.offer && current.current === q.key) next.review(second.offer, next.text)
        }
      }
    } finally {
      batches.current.delete(q.key)
      redraw()
    }
  }
  const textOnly = approval?.mode === 'chat'
  function canvasContext(payload: Input) {
    if (textOnly) return { canvases: [], editor: undefined }
    const native = payload.picks.some((p) => p.item === '/tools')
    const available = [...views.values()]
    const selected = activeEditor.current?.state.target
    const homeProvider = homeTarget && s?.extensions?.find((p) => p.id === homeTarget)
    const foreground = available.filter((c) => !c.background)
    const canvases =
      !native && payload.picks.length
        ? available.filter((c) => payload.picks.some((p) => p.item === canvasId(c)))
        : foreground.filter((c) =>
            selected
              ? c.target === selected
              : homeTarget !== undefined &&
                (homeProvider
                  ? c.generation === homeProvider.generation
                  : !homeTarget && foreground.length === 1),
          )
    return { canvases, editor: activeEditor.current?.state }
  }
  const attach =
    studio.binding &&
    !input.plan &&
    !input.files.length &&
    input.picks.every((p) => p.item === '/tools') &&
    !textOnly &&
    s?.nativeTools
  const selected = attach ? studio.binding : undefined
  const projectConversation = director?.attached && !selected && !studio.detached && !textOnly &&
    !input.plan && !input.picks.length && !input.files.length ? director : undefined
  const directing = projectConversation && (projectConversation.ready || s?.nativeTools)
    ? projectConversation : undefined
  const directorPending = directorRequests.current.has(inputKey)
  function send(retryOf?: string, wait = false) {
    const source = retryOf ? turns.at(-1) : undefined
    const draft: Input = source
      ? { ...empty, text: source.text, plan: source.plan }
      : (drafts.current[inputKey] ?? empty)
    const bound = source ? undefined : selected
    if (bound && (pending || bound !== studio.liveEditor.current)) return
    const compact = draft.picks.some((p) => p.item === '/compact')
    const payload = compact && !draft.text.trim() ? { ...draft, text: summaryPrompt } : draft
    if (!s?.chatEnabled || isArchived || !payload.text.trim()) return
    if (directorRequests.current.has(inputKey)) return
    if (projectConversation && !retryOf) {
      if (batch) return
      const ref = { thread, after: turns.at(-1)?.id }
      const handling = projectConversation.start?.(payload.text, ref) ??
        (directing?.ready ? directing.send(payload.text, ref) : undefined)
      if (handling) {
        directorRequests.current.add(inputKey)
        redraw()
        void handling.then((sent) => {
          if (sent && drafts.current[inputKey] === draft) put(inputKey, empty)
        }).finally(() => {
          directorRequests.current.delete(inputKey)
          redraw()
        })
        return
      }
      if (directing) return
    }
    if (!s.modelGeneration)
      return edit(payload.text, payload.files, '当前 Core 不支持模型绑定，请重启工作区。')
    if (payload.picks.length && !s.shortcuts)
      return edit(payload.text, payload.files, '当前 Core 不支持快捷引用，请重启工作区。')
    const native = !!bound || payload.picks.some((p) => p.item === '/tools')
    if (
      native &&
      (!s.nativeTools ||
        !supportsTools(
          payload.picks.map((p) => p.item),
          payload.files.length,
          payload.plan,
        ))
    )
      return edit(
        payload.text,
        payload.files,
        'Agent 工具仅限本机模型，可搭配技能。请移除附件、引用和计划模式。',
      )
    const canvases = bound ? [] : canvasContext(payload).canvases
    const id = crypto.randomUUID()
    const editor = textOnly ? undefined : bound || activeEditor.current
    const discover = creation && !source ? true : undefined
    const job: Pending = {
      selectionVersion: selectionVersion.current,
      creationStatus: discover && !textOnly && approval?.version && !editor && !canvases.length &&
        plainMessage({ files: payload.files, plan: payload.plan, picks: payload.picks.map((p) => p.item) })
        ? 'understanding' : undefined,
      editor,
      id,
      thread,
      input: payload,
      text: payload.text,
      stream: replyStream(),
      review,
      creation,
      request: {
        discover,
        studioTarget: native && studioGeneration ? { generation: studioGeneration, projectId } : undefined,
        op: 'chat',
        approvalVersion: approval?.version,
        modelGeneration: s.modelGeneration,
        editor: editor?.state.kind === 'studio' ? { ...editor.state, bindingId } : editor?.state,
        id,
        thread,
        workspaceId: s.workspaceId,
        epoch: s.epoch,
        retryOf,
        canvases,
        picks: bound
          ? ['/tools']
          : payload.picks.length
            ? payload.picks.map((p) => p.item)
            : undefined,
        plan: payload.plan,
        goalRevision:
          !native && !compact && s.useGoalInChat && s.goal.text.trim() ? s.revision : undefined,
        personalization: !native && !compact ? personalization : undefined,
        text: payload.text,
      },
    }
    const q = batches.current.get(inputKey)
    if (q?.stopping) return
    put(inputKey, empty)
    if (q) {
      q.jobs.push(job)
      if (
        !wait &&
        s.steering &&
        q.dispatched &&
        q.jobs.length === 2 &&
        q.jobs[0]?.stream.read() &&
        !payload.plan &&
        !payload.files.length &&
        !payload.picks.length
      ) {
        q.extra = { job, result: call(q, job, true) }
      }
      redraw()
      return
    }
    const next: Batch = {
      key: inputKey,
      target: { workspaceId: s.workspaceId, directory: s.directory },
      jobs: [job],
      parent: turns.at(-1)?.id ?? null,
    }
    batches.current.set(inputKey, next)
    void drain(next)
    return id
  }
  function focusComposer() {
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(),
    )
  }
  function revise(text: string) {
    edit(text, [], undefined, false, false, [])
    focusComposer()
  }
  async function stop() {
    if (!batch || batch.stopping) return
    batch.stopping = true
    for (const job of batch.jobs) job.stopping = true
    redraw()
    if (!batch.dispatched || !batch.jobs[0]) return
    try {
      const { epoch, id, workspaceId } = batch.jobs[0].request
      const r = await window.taichu.chat(batch.target, { op: 'stopChat', workspaceId, epoch, id })
      if (!r.error) return
    } catch {
      /* The live request owns its result. */
    }
    if (batches.current.get(inputKey) === batch) {
      batch.stopping = false
      for (const job of batch.jobs) job.stopping = false
      redraw()
    }
  }
  return {
    studio,
    creationStatus: pending?.creationStatus,
    directing,
    directorPending,
    selected,
    thread,
    threads: Array.from(threads.values())
      .reverse()
      .filter((t) => !archived.has(t.id))
      .map((t) => ({ ...t, pinned: !!s?.threadMeta?.[t.id]?.pinned }))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned)),
    isArchived,
    forget,
    togglePlan: (text = input.text) => edit(text, input.files, undefined, false, !input.plan),
    setPicks: (text: string, picks: DraftPick[]) =>
      edit(text, input.files, undefined, false, input.plan, picks),
    views,
    approval,
    personalized: !!personalization,
    textOnly,
    canvasContext,
    history,
    previousInputs() {
      const entries = turns
        .filter((turn) => turn.text !== summaryPrompt || !turn.tags?.includes('/compact'))
        .map((turn) => turn.text)
        .reverse()
      if (
        pending &&
        (pending.text !== summaryPrompt || !pending.request.picks?.includes('/compact'))
      )
        entries.unshift(pending.text)
      const directorInputs = director?.items
        .filter((item) => item.conversation?.thread === thread && !item.conversation.attached && item.text)
        .map((item) => item.text!) ?? []
      return [...directorInputs.reverse(), ...entries]
    },
    turns,
    input,
    pending,
    inFlight: batches.current.size > 0 || directorRequests.current.size > 0,
    queued,
    responding,
    withdraw,
    steering: batch?.extra?.job.id,
    held: held[inputKey] ?? [],
    restore,
    select,
    selectStudioThread: (project: string, id: string) => select(id, JSON.stringify([key, project])),
    resetThread,
    edit,
    send,
    revise,
    canRetry: !!s?.chatEnabled && !hasDraft(input) && !pending,
    stop,
    add,
    dirty:
      batches.current.size > 0 ||
      Object.values(held).some((items) => items.length) ||
      Object.values(inputs).some(hasDraft),
    unsent: (id: string) =>
      responding(id) ||
      !!held[JSON.stringify([key, id])]?.length ||
      !!inputs[JSON.stringify([key, id])],
  }
}

export type Chat = ReturnType<typeof useChat>
