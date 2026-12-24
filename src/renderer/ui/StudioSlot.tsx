import {
  Suspense,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentType,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react'
import type { LucideIcon } from 'lucide-react'
import type { Snapshot } from '../../shared/protocol.ts'
import {
  studioProjectKey,
  type StudioConversationRef,
  type StudioProvider,
  type StudioSelection,
  type StudioState,
} from '../../shared/studio.ts'

export type StudioConversationItem = {
  id: string
  created: number
  conversation?: StudioConversationRef
  text?: string
  content: ReactNode
}
export type StudioConversation = {
  label: string
  contextLabel?: string
  origin?: StudioConversationRef
  attached: boolean
  ready: boolean
  controls: ReactNode
  items: StudioConversationItem[]
  start?: (text: string, conversation: StudioConversationRef) => Promise<boolean> | undefined
  send: (text: string, conversation: StudioConversationRef) => Promise<boolean>
}
export type StudioConversationPort = {
  register: (item: StudioConversation) => () => void
  open: () => void
  revealWorkspace?: () => void
  reference?: () => StudioConversationRef | undefined
  prefill: (text: string, onlyIfEmpty?: boolean) => boolean
}

export type StudioProps = {
  s: Pick<Snapshot, 'workspaceId' | 'epoch'>
  provider: StudioProvider
  projectId?: string
  visible: boolean
  active?: boolean
  online: boolean
  dirty: (changed: boolean) => void
  report: (state?: StudioState) => void
  registerSelection?: (item: StudioSelection) => () => void
  conversation?: StudioConversationPort
  openVideoSettings?: () => void
}
export type StudioView = {
  label: string
  name: string
  Icon: LucideIcon
  Editor: ComponentType<StudioProps>
  title: (project: unknown) => string | undefined
}
export type Entry = { generation?: string; title?: string; unknown?: boolean; dirty?: boolean }
export type Entries = Map<string, Entry>

export function studioEntry(
  provider: StudioProvider,
  saved: boolean,
  view: StudioView,
  entry: Entry | undefined,
  online: boolean,
) {
  const project = view.label + '工程'
  if (!saved) return {}
  if (!provider.enabled) return { status: provider.title + '已停用' }
  if (!online || !provider.ready) return { status: project + '暂不可用' }
  if (entry?.generation !== provider.generation) return { status: '正在读取' + project + '…' }
  return entry.unknown ? { status: project + '状态未知' } : { title: entry.title }
}

// Keep an opened editor across page changes. Reject reports from a previous grant or workspace.
export const StudioSlot = memo(function StudioSlot({
  s,
  provider,
  projectId,
  view,
  active,
  visible,
  online,
  register,
  registerConversation,
  openConversation,
  revealWorkspace,
  conversationReference,
  openVideoSettings,
  prefill,
  opened,
  update,
}: Omit<StudioProps, 'dirty' | 'report' | 'registerSelection' | 'conversation' | 'active'> & {
  active: boolean
  register?: (
    key: string,
    generation: string,
    projectId: string | undefined,
    item: StudioSelection,
  ) => () => void
  registerConversation: (key: string, generation: string, item: StudioConversation) => () => void
  openConversation: StudioConversationPort['open']
  revealWorkspace: NonNullable<StudioConversationPort['revealWorkspace']>
  conversationReference: NonNullable<StudioConversationPort['reference']>
  prefill: StudioConversationPort['prefill']
  view: StudioView
  opened: boolean
  update: Dispatch<SetStateAction<Entries>>
}) {
  const { id, generation, sequence } = provider
  const { workspaceId, epoch } = s
  const key = studioProjectKey(id, projectId)
  const target = useMemo(
    () => ({ id, generation, workspaceId, epoch, projectId, base: 0 }),
    [id, generation, workspaceId, epoch, projectId],
  )
  const live = useRef<typeof target | undefined>(undefined)
  useLayoutEffect(() => {
    live.current = target
    return () => {
      live.current = undefined
    }
  }, [target])
  useLayoutEffect(
    () => () => {
      update((old) => {
        const next = new Map(old)
        next.delete(key)
        return next
      })
    },
    [key, update],
  )
  const patch = useCallback(
    (fields: Entry) => {
      if (live.current !== target) return
      update((old) => new Map(old).set(key, { ...old.get(key), ...fields }))
    },
    [target, update, key],
  )
  const dirty = useCallback((dirty: boolean) => patch({ dirty }), [patch])
  const report = useCallback(
    (state?: StudioState) => {
      const title = view.title(state?.project)
      patch({ generation, title, unknown: !state || (state.project !== undefined && !title) })
    },
    [patch, view, generation],
  )
  const readable = online && provider.ready &&
    (projectId ? provider.projects?.includes(projectId) : provider.saved)
  useEffect(() => {
    if (opened || !readable) return
    let active = true
    void window.taichu.studio(target, undefined, 'overview').then(
      (reply) => {
        if (!active) return
        if (reply.overview) patch({ generation, title: reply.overview.title, unknown: false })
        else report(reply.state)
      },
      () => {
        if (active) report()
      },
    )
    return () => {
      active = false
    }
  }, [target, report, opened, readable, sequence, generation, patch])
  const registerSelection = useMemo(
    () => register && ((item: StudioSelection) => register(key, generation, projectId, item)),
    [register, target, key, generation, projectId],
  )
  const conversationTarget = useRef<typeof target | undefined>(undefined)
  useLayoutEffect(() => {
    conversationTarget.current = active && readable ? target : undefined
    return () => {
      conversationTarget.current = undefined
    }
  }, [active, readable, target])
  const conversation = useMemo<StudioConversationPort | undefined>(
    () => active && readable ? {
      register: (item) => registerConversation(key, generation, item),
      open: () => {
        if (conversationTarget.current === target) openConversation()
      },
      revealWorkspace: () => {
        if (conversationTarget.current === target) revealWorkspace()
      },
      reference: () => conversationTarget.current === target ? conversationReference() : undefined,
      prefill: (text, onlyIfEmpty) =>
        conversationTarget.current === target && prefill(text, onlyIfEmpty),
    } : undefined,
    [active, readable, registerConversation, key, generation, openConversation, revealWorkspace, conversationReference, prefill, target],
  )
  if (!opened) return null
  const { Editor } = view
  return (
    <Suspense fallback={visible ? <div role="status">正在打开{view.label}工程…</div> : null}>
      <Editor
        s={{ workspaceId, epoch }}
        provider={provider}
        projectId={projectId}
        visible={visible}
        active={active}
        online={online}
        dirty={dirty}
        report={report}
        conversation={conversation}
        openVideoSettings={active ? openVideoSettings : undefined}
        registerSelection={
          active && readable && provider.enabled && Array.isArray(provider.draft)
            ? registerSelection
            : undefined
        }
      />
    </Suspense>
  )
})
