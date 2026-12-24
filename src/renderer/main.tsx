import { studioViews } from './studioViews.ts'
import { StudioSlot, studioEntry, type Entries, type StudioConversation } from './ui/StudioSlot.tsx'
import { capabilityTitle, fileLabel, valueLabel, type Capability } from './ui/labels.ts'
import { packIcons, libraryCall } from './extensions/libraryClient.ts'
import { emptyDraft } from './extensions/wizardDraft.ts'
import type { Entrance } from '../shared/composition.ts'
import { Catalog } from './extensions/Catalog.tsx'
import { SidebarSearch } from './SidebarSearch.tsx'
import { Records } from './Records.tsx'
import { overlayOpen, rearrangeCards, useOverlay } from './ui/motion.ts'
import { Composer } from './chat/Composer.tsx'
import { ConversationSurface } from './chat/ConversationSurface.tsx'
import { Welcome } from './chat/Welcome.tsx'
import type { ModelControls } from './ui/ComposerModels.tsx'
import { ApprovalContext } from './ui/ApprovalMenu.tsx'
import { EditorBinding, type ActiveEditor } from './ui/activeEditor.ts'
import { Discuss } from './ui/DiscussionSurface.tsx'
import { PaneDivider } from './ui/PaneDivider.tsx'
import {
  WorkspacePicker,
  WorkspaceMenu,
  WorkspaceSwitcher,
  useSection,
  SectionTitle,
} from './WorkspacePicker.tsx'
import {
  Component,
  lazy,
  Suspense,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  Bot,
  Cpu,
  ArrowUpRight,
  Archive,
  ArrowLeft,
  Folder,
  FolderOpen,
  Plus,
  FileText,
  ChevronDown,
  ChevronRight,
  Scan,
  PanelRight,
  PanelRightClose,
  PanelRightOpen,
  History,
  Layers,
  LayoutGrid,
  List,
  Monitor,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Minimize,
  Puzzle,
  Search,
  Settings,
  SquarePen,
  X,
} from 'lucide-react'
import type { EditorMemory } from './extensions/CanvasView.tsx'
import { ArtifactTile } from './extensions/Artifacts.tsx'
import { usePublications } from './extensions/usePublications.ts'
import { Extensions } from './extensions/Extensions.tsx'
import type { ApprovalMode, CanvasState, Offer } from '../shared/protocol.ts'
import { studioProjectKey, type StudioConversationRef } from '../shared/studio.ts'
import type { Destination, Desktop, DesktopState } from '../desktop/bridge.ts'
import { ThreadList, ThreadPicker } from './chat/ThreadList.tsx'
import { useThreadActions, type ThreadModal } from './chat/useThreadActions.tsx'
import { useChat } from './chat/useChat.ts'
import { Mark } from './ui/Icons.tsx'
import { nameOf, scope } from './workspace.ts'
import { useInstructions } from './settings/useInstructions.ts'
import './ui/tokens.css'
import './ui/base.css'
import './style.css'
import './ui/composer.css'
import './conversation.css'
import './ui/menus.css'
import './ui/dialog.css'
import './settings.css'
import './settings/archive.css'
import './workspace.css'
import './ui/tabs.css'
import './extensions/studio.css'
import './extensions/catalog.css'
import './extensions/composition.css'
import './motion.css'

declare global {
  interface Window {
    taichu: Desktop
  }
}
const api = window.taichu
const narrowStudio = window.matchMedia('(width < 980px)')
type Modal = ThreadModal | '工作区记录' | '清空项目偏好' | '清空个性化' | '无法打开工作区'
const pages = {
  home: '首页',
  project: '项目工作空间',
  studio: '专业工程',
  assets: '素材',
  catalog: '能力管理器',
  createPack: '创建能力包',
  localPack: '我的能力包',
  general: '通用设置',
  archive: '归档',
  models: '模型管理',
  agents: 'Agent 管理',
} as const
type Page = keyof typeof pages
const Messages = lazy(() => import('./chat/Chat.tsx').then((m) => ({ default: m.Messages })))
const Wizard = lazy(() =>
  import('./extensions/PackWizard.tsx').then((m) => ({ default: m.PackWizard })),
)
const LocalEditor = lazy(() =>
  import('./extensions/PackEditor.tsx').then((m) => ({ default: m.PackEditor })),
)
const Models = lazy(() => import('./settings/Models.tsx').then((m) => ({ default: m.Models })))
const Agents = lazy(() => import('./settings/Agents.tsx').then((m) => ({ default: m.Agents })))
const GeneralPage = lazy(() =>
  import('./settings/GeneralPage.tsx').then((m) => ({ default: m.GeneralPage })),
)
const ArchivePage = lazy(() =>
  import('./settings/ArchivePage.tsx').then((m) => ({ default: m.ArchivePage })),
)
class PageBoundary extends Component<
  { children: ReactNode; back: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="empty" role="alert">
        页面加载失败。<button onClick={this.props.back}>返回能力管理器</button>
      </div>
    ) : (
      <Suspense fallback={<div role="status">正在打开…</div>}>{this.props.children}</Suspense>
    )
  }
}
function App() {
  const [state, set] = useState<DesktopState>({
    online: false,
    notice: '',
    recent: [],
    archives: [],
  })
  const latest = useRef<DesktopState | undefined>(undefined)
  const [instruction, setInstruction] = useState<{
    provider: string
    text: string
    offer?: Offer
  }>()
  const memory = useRef(new Map<string, EditorMemory>())
  const [lastPreview, setLastPreview] = useState<{ thread: string; view: CanvasState }>()
  const [waitingOffer, setWaitingOffer] = useState<{ text: string; offer: Offer }>()
  const publications = usePublications(state.publications)
  const [, refreshViews] = useReducer((version: number) => version + 1, 0)
  const [views] = useState(() =>
    Object.assign(new Map<string, CanvasState>(), { changed: refreshViews }),
  )
  const [working, setBusy] = useState(false)
  const [tab, setTab] = useState<Page>('home')
  const [packDirty, markDirty] = useState(false)
  const [packId, selectPack] = useState('')
  const drafts = useRef(new Map<string, ReturnType<typeof emptyDraft>>())
  const [, redraw] = useReducer((n) => n + 1, 0)
  const capSection = useSection('taichu.capabilities')
  const threadSection = useSection('taichu.threads')
  function go(next: Page) {
    if (tab !== next && packDirty && !window.confirm('离开将丢弃未保存的能力包内容，继续吗？'))
      return
    setSearching(false)
    setTab(next)
  }
  const [searching, setSearching] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const beforeSearch = useRef<HTMLElement | null>(null)
  function startSearch() {
    if (searchInput.current) return searchInput.current.select()
    beforeSearch.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSearching(true)
  }
  function exitSearch() {
    setSearching(false)
    const previous = beforeSearch.current
    if (document.activeElement?.closest('.searchNav'))
      requestAnimationFrame(() => {
        if (!searchInput.current && document.activeElement === document.body)
          previous?.focus({ preventScroll: true })
      })
  }
  const previousTab = useRef<Page>('home')
  const [focusProject, setFocusProject] = useState(false)
  const [modelTarget, locateModel] = useState<string>()
  useEffect(() => {
    if (tab !== 'models') locateModel(undefined)
  }, [tab])
  const {
    active: activeModal,
    value: modal,
    show,
    props: dialogProps,
  } = useOverlay<Modal, HTMLDialogElement>()
  const [error, warn] = useState('')
  const [list, setList] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  const [sidebar, setSidebar] = useState<'auto' | 'open' | 'closed'>('auto')
  const nav = useRef<HTMLElement>(null)
  const [focused, setFocused] = useState(false)
  const [compactChoice, setCompact] = useState<boolean>()
  const [narrow, setNarrow] = useState(() => narrowStudio.matches)
  useEffect(() => {
    const sync = () => setNarrow(narrowStudio.matches)
    narrowStudio.addEventListener('change', sync)
    return () => narrowStudio.removeEventListener('change', sync)
  }, [])
  const [closedTabs, setClosedTabs] = useState<string[]>([])
  const [target, select] = useState('')
  const [focus, setFocus] = useState('')
  const [studioId, chooseStudio] = useState('')
  const s = state.snapshot
  const activePage = (id: Entrance) => !s?.library?.hidden.includes(id)
  const chatEntry = activePage('home')
  const localEntries = s?.library?.entries.filter((p) => p.enabled && !p.removed) ?? []
  const local = localEntries.find((p) => p.id === packId)
  const lastModel = useRef(false)
  useLayoutEffect(() => {
    if (tab === 'models' && state.temporary && !lastModel.current && s?.agent) setTab('home')
    lastModel.current = !!s?.agent
  }, [s?.agent, state.temporary, tab])
  const screen = JSON.stringify([scope(s), s?.epoch, tab, target, focus, studioId, activeModal])
  const currentScreen = useRef(screen)
  const currentStudio = useRef('')
  useLayoutEffect(() => {
    currentScreen.current = screen
    currentStudio.current = tab === 'studio' ? studioId : ''
  }, [screen, tab, studioId])
  function review(offer: Offer, text: string) {
    setFocused(false)
    setWaitingOffer(undefined)
    setInstruction({ provider: offer.tool.provider, text, offer })
    chooseProvider(offer.tool.provider)
  }
  function dropOffer(offer: Offer) {
    setWaitingOffer(undefined)
    if (s)
      void api.extension({
        op: 'dismiss',
        workspaceId: s.workspaceId,
        command: offer.command,
        generation: offer.generation,
      })
  }
  useEffect(() => {
    if (!waitingOffer) return
    const timer = setTimeout(() => dropOffer(waitingOffer.offer), 60000)
    return () => clearTimeout(timer)
  }, [waitingOffer])
  const activeEditor = useRef<ActiveEditor | undefined>(undefined)
  const [entries, updateEntries] = useState<Entries>(() => new Map())
  const [opened, setOpened] = useState<string[]>([])
  const studioCapabilities = (s?.studios ?? []).flatMap((provider) => {
    const view = studioViews.get(provider.id)
    return view ? [{ provider, view }] : []
  })
  const studios = studioCapabilities.flatMap(({ provider, view }) =>
    [undefined, ...(provider.projects ?? [])].map((projectId) => {
      const id = studioProjectKey(provider.id, projectId)
      const saved = !!(projectId || provider.saved)
      return { id, projectId, provider, view, ...studioEntry(provider, saved, view, entries.get(id), state.online) }
    }),
  )
  const activeStudio = studios.find(({ id }) => id === studioId)
  const activeStudioGeneration = activeStudio && canOpen(activeStudio.provider)
    ? activeStudio.provider.generation : undefined
  const [studioConversation, setStudioConversation] = useState<{
    id: string
    generation: string
    value: StudioConversation
  }>()
  const registerConversation = useCallback((id: string, generation: string, value: StudioConversation) => {
    const entry = { id, generation, value }
    setStudioConversation(entry)
    return () => setStudioConversation((previous) => previous === entry ? undefined : previous)
  }, [])
  const director = tab === 'studio' && studioConversation?.id === studioId &&
    studioConversation.generation === activeStudioGeneration ? studioConversation.value : undefined
  const chat = useChat(
    s,
    state.approval,
    state.personalization?.enabled ? state.personalization.text : undefined,
    !!state.temporary,
    views,
    activeEditor,
    tab === 'home' ? target : undefined,
    (offer, text) => {
      if (currentScreen.current !== screen || (tab !== 'home' && tab !== 'project'))
        setWaitingOffer({ text, offer: { ...offer, automaticVersion: undefined } })
      else review(offer, text)
    },
    tab === 'home' && !state.temporary && !activeModal
      ? {
          live: () => currentScreen.current === screen,
          open: (
            { createdStudio, studioProjectId: projectId, studioNext, studioConversation },
            fallback,
            current,
          ) => {
            const received = latest.current
            const snapshot = received?.snapshot
            if (
              !received?.online || !s || !snapshot || scope(snapshot) !== scope(s) || snapshot.epoch !== s.epoch
            ) return
            const provider = snapshot.studios?.find((p) => p.generation === createdStudio)
            if (!provider || !canOpen(provider)) return
            const id = studioProjectKey(provider.id, projectId)
            const conversation = studioConversation ?? fallback
            if (studioConversation) chat.selectStudioThread(id, conversation.thread)
            openCapability(provider, projectId)
            closePanel(false)
            if (!studioNext || !state.approval) return
            const { base, ...call } = studioNext
            const visible = () => current(conversation.thread) && currentStudio.current === id
            void api.studio(
              {
                id: provider.id,
                generation: provider.generation,
                projectId,
                workspaceId: snapshot.workspaceId,
                epoch: snapshot.epoch,
                base,
                approvalVersion: state.approval.version,
                forceConfirm: true,
              },
              { ...call, command: crypto.randomUUID(), conversation },
            ).then(
              (result) => {
                if (!visible()) return
                if (result.error) warn(result.error)
                if (result.cancelled) warn('已取消制作，短剧工程已保存。')
              },
              () => {
                if (visible()) warn('无法确认制作请求结果，请查看工程任务。')
              },
            )
          },
        }
      : undefined,
    director,
    tab === 'studio' ? studioId || undefined : undefined,
    activeStudioGeneration,
    tab === 'studio' ? activeStudio?.projectId : undefined,
  )
  const activeConversation = useRef<StudioConversationRef | undefined>(undefined)
  useLayoutEffect(() => {
    activeConversation.current = tab === 'studio' && !chat.isArchived
      ? { thread: chat.thread, after: chat.turns.at(-1)?.id }
      : undefined
  }, [tab, chat.isArchived, chat.thread, chat.turns])
  const conversationReference = useCallback(() => activeConversation.current, [])
  const prefill = useRef<(text: string, onlyIfEmpty?: boolean) => boolean>(() => false)
  useLayoutEffect(() => {
    prefill.current = (text, onlyIfEmpty) => {
      if (!director || busy) return false
      if (chat.input.text.trim()) {
        if (onlyIfEmpty) return true
        if (!window.confirm('用这条审片意见替换未发送的消息？')) return false
      }
      chat.edit(text)
      openStudioConversation()
      return true
    }
  })
  const prefillConversation = useCallback((text: string, onlyIfEmpty?: boolean) =>
    prefill.current(text, onlyIfEmpty), [])
  const busy = working
  const switching = working || chat.inFlight
  const approvalControls = useMemo(() => ({
    approval: state.approval,
    ready: !!(state.online && state.approval && s?.approvalSupported),
    busy: switching,
    async select(mode: ApprovalMode) {
      if (!state.approval) return
      const result = await api.setApproval(state.approval.version, mode)
      if (result.error) warn(result.error)
    },
  }), [state.approval, state.online, s?.approvalSupported, switching])
  const threads = useThreadActions({ chat, owner: s, busy, modal, show, run, warn, openChat })
  function discuss(note: string) {
    const draft = [chat.input.text, note].filter(Boolean).join('\n')
    if (busy || draft.length > 4000) return false
    chat.edit(draft)
    setFocused(false)
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLTextAreaElement>('.composer textarea')
      input?.focus({ preventScroll: true })
      input?.setSelectionRange(draft.length, draft.length)
    })
    return true
  }
  const instructions = useInstructions(s, state.personalization)
  const clearing = modal === '清空项目偏好' ? 'project' : modal === '清空个性化' ? 'personal' : null
  const dirtyStudios = studios.filter(({ id }) => entries.get(id)?.dirty)
  const studioDirty = dirtyStudios.length > 0
  const dirty = chat.dirty || instructions.dirty || studioDirty || packDirty
  useEffect(() => api.dirty(dirty), [dirty])
  const { key } = instructions
  const providers = useMemo(
    () => s?.extensions?.slice().sort((a, b) => a.kind.localeCompare(b.kind)) ?? [],
    [s?.extensions],
  )
  const items = useMemo(
    () => (activePage('assets') ? (s?.artifacts?.slice().reverse() ?? []) : []),
    [s?.artifacts, s?.library?.hidden],
  )
  const name = s ? nameOf(s) : ''
  const capabilities: Capability[] = [...(s?.studios ?? []), ...providers]
  const project = !!(providers.some((p) => p.enabled) || items.length)
  const inSettings = tab === 'general' || tab === 'archive' || tab === 'models' || tab === 'agents'
  useLayoutEffect(() => {
    if (
      (inSettings && !activePage('settings')) ||
      (tab === 'assets' && !activePage('assets')) ||
      (tab === 'localPack' && !local)
    )
      setTab('catalog')
  }, [tab, inSettings, s?.library, local])
  const editor = tab === 'project'
  const inStudio = tab === 'studio'
  const [panelClosed, closePanel] = useState<boolean>()
  const workarea = useRef<HTMLDivElement>(null)
  const studioSurface = useRef<HTMLDivElement>(null)
  const studioToggle = useRef<HTMLButtonElement>(null)
  const studioFocus = useRef<HTMLElement>(null)
  const wasStudioChatOnly = useRef(false)
  const [stackStudio, setStackStudio] = useState(false)
  const studioChatAvailable = chatEntry || !!director
  const studioChat = inStudio && studioChatAvailable && !(panelClosed ?? narrow) && !focused
  const studioChatOnly = studioChat && stackStudio
  const sideChat = editor || studioChat
  useLayoutEffect(() => {
    if (!inStudio || !workarea.current) return
    const area = workarea.current
    const sync = (width: number) => setStackStudio(width < 840)
    sync(area.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => sync(entry.contentRect.width))
    observer.observe(area)
    return () => observer.disconnect()
  }, [inStudio])
  const focusStudioConversation = useCallback(() => {
    workarea.current?.querySelector<HTMLTextAreaElement>('.assistant .composer textarea')
      ?.focus({ preventScroll: true })
  }, [])
  const openStudioConversation = useCallback(() => {
    setFocused(false)
    closePanel(false)
    requestAnimationFrame(focusStudioConversation)
  }, [focusStudioConversation])
  useLayoutEffect(() => {
    const wasOnly = wasStudioChatOnly.current
    wasStudioChatOnly.current = studioChatOnly
    if (studioChatOnly && !wasOnly) focusStudioConversation()
    if (!wasOnly || studioChat || !inStudio) return
    const previous = studioFocus.current
    if (previous?.isConnected && studioSurface.current?.contains(previous))
      previous.focus({ preventScroll: true })
    if (document.activeElement !== previous) studioToggle.current?.focus({ preventScroll: true })
  }, [studioChatOnly, studioChat, inStudio, focusStudioConversation])
  const revealStudioWorkspace = useCallback(() => {
    if (stackStudio) closePanel(true)
  }, [stackStudio])
  const toggleStudioConversation = useCallback(() => {
    setFocused(false)
    closePanel(studioChat)
  }, [studioChat])
  useEffect(() => {
    if (!inStudio || !studioChatAvailable) return
    function toggle(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'j' &&
        !event.isComposing &&
        !event.defaultPrevented &&
        !overlayOpen()
      ) {
        event.preventDefault()
        toggleStudioConversation()
      }
    }
    window.addEventListener('keydown', toggle)
    return () => window.removeEventListener('keydown', toggle)
  }, [inStudio, studioChatAvailable, toggleStudioConversation])
  const missingStudio = inStudio && state.online && !activeStudio
  useLayoutEffect(() => {
    if (missingStudio) go('home')
  }, [missingStudio])
  const compact = inStudio && (compactChoice ?? narrow)
  const emptyHome =
    tab === 'home' &&
    !chatEntry &&
    !activePage('assets') &&
    !activePage('settings') &&
    !capabilities.some((p) => p.enabled) &&
    !localEntries.length
  const directorLog = director?.items.toSorted((a, b) => a.created - b.created) ?? []
  const recentProjectJob = directorLog.findLast((item) => !item.conversation)
  const directorItems = directorLog.filter((item) =>
    item.conversation?.thread === chat.thread || item === recentProjectJob,
  )
  const directorHistory = directorLog.filter((item) =>
    item.conversation?.thread !== chat.thread && item !== recentProjectJob,
  )
  const hasMessages = ((chatEntry || studioChat) && !!(chat.turns.length || chat.pending)) ||
    !!(directorItems.length || directorHistory.length)
  const welcome = tab === 'home' && !hasMessages
  const title = inStudio
    ? activeStudio?.title ?? '项目对话'
    : chat.threads.find((t) => t.id === chat.thread)?.title ?? '新对话'
  const pageName =
    tab === 'home' && hasMessages ? '对话' : inStudio ? activeStudio?.provider.title : pages[tab]
  useLayoutEffect(() => setFocused(false), [key, tab, target, focus, studioId])
  const missing = state.missingWorkspace
  const missingRequest = missing?.request
  const dialog = dialogProps.ref
  useEffect(() => {
    let previous: DesktopState['snapshot']
    const off = api.listen((next) => {
      const snapshot = next.snapshot
      if (next.reuseTurns) {
        if (
          !snapshot?.turnsKey ||
          previous?.turnsKey !== snapshot.turnsKey ||
          previous.epoch !== snapshot.epoch ||
          previous.workspaceId !== snapshot.workspaceId
        ) {
          void api.refresh()
          return
        }
        next = { ...next, snapshot: { ...snapshot, turns: previous.turns } }
      }
      previous = next.snapshot
      latest.current = next
      set(next)
    })
    void api.refresh()
    const keys = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      if (e.key === 'Escape' && !overlayOpen()) {
        if (searchInput.current) exitSearch()
        else setFocused(false)
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        startSearch()
      }
    }
    window.addEventListener('keydown', keys)
    return () => {
      off()
      window.removeEventListener('keydown', keys)
    }
  }, [])
  useLayoutEffect(() => {
    setTab('home')
    setSearching(false)
    setLastPreview(undefined)
    show(null)
    previousTab.current = 'home'
    setInstruction(undefined)
    setWaitingOffer(undefined)
    setClosedTabs([])
    setOpened([])
    chooseStudio('')
    updateEntries(new Map())
    warn('')
    select('')
    setFocus('')
  }, [key])
  useLayoutEffect(() => {
    if (activeModal) {
      dialog.current?.showModal()
      dialog.current
        ?.querySelector<HTMLInputElement>('input:not([type=checkbox]), textarea')
        ?.focus()
    } else dialog.current?.close()
  }, [activeModal, dialog])
  useLayoutEffect(() => {
    if (missingRequest !== undefined) show('无法打开工作区')
    else if (activeModal === '无法打开工作区') show(null)
  }, [missingRequest])
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await task()
    } catch {
      warn('操作未完成，请检查工作区后重试。')
    } finally {
      setBusy(false)
    }
  }
  function changeLayout(compact: boolean) {
    if (compact !== list && grid.current) rearrangeCards(grid.current, () => setList(compact))
  }
  function settings(area: 'general' | 'models' | 'agents', project = false) {
    if (!activePage('settings')) {
      manage()
      warn('请先启用设置。')
      return
    }
    if (!inSettings) previousTab.current = tab
    setFocusProject(project)
    go(area)
  }
  function home() {
    if (tab === 'project') {
      const provider = providers.find((p) => p.id === target)
      const view = provider && !focus && views.get(provider.generation)
      setLastPreview(view && view.edit ? { thread: chat.thread, view } : undefined)
    }
    if (tab === 'catalog') setSidebar('auto')
    go('home')
    show(null)
  }
  function choose(dest: Destination, keepDialog = false) {
    if (switching) return
    setSearching(false)
    if (!keepDialog) show(null)
    if (typeof dest === 'object' && 'directory' in dest && scope(dest) === key) return home()
    if (packDirty && !window.confirm('切换工作区将丢弃未保存的能力包内容，继续吗？')) return
    if (dest === 'temporary' && state.temporary) return home()
    if (studioDirty) {
      const labels = dirtyStudios.map(({ title, view }) => title ?? view.label).join('、')
      if (!window.confirm('切换工作区会放弃未保存的' + labels + '修改，继续吗？')) return
    }
    void run(async () => {
      if (await api.choose(dest)) {
        show(null)
        setTab('home')
      }
    })
  }
  function saveInstructions(level: 'project' | 'personal', confirmed = false) {
    const { draft, conflict, saved, reset } = instructions[level]
    if (!draft || conflict || busy) return
    const text = draft.text.trim() ? draft.text : ''
    if (!text) {
      if (!saved) return
      if (!confirmed) return show(level === 'project' ? '清空项目偏好' : '清空个性化')
    }
    void run(async () => {
      let r
      if (level === 'personal') r = await api.savePersonalization(text, draft.enabled)
      else {
        if (!s || state.temporary || !state.online) return
        r = await api.save(
          { directory: s.directory, workspaceId: s.workspaceId },
          draft.id,
          draft.base,
          text,
          draft.enabled,
        )
      }
      if (r.error) return warn(r.error)
      reset()
      show(null)
    })
  }
  function chooseProvider(id: string) {
    id = id || providers.find((p) => !closedTabs.includes(p.id))?.id || providers[0]?.id || ''
    setClosedTabs((old) => old.filter((tab) => tab !== id))
    select(id)
    setFocus('')
    go('project')
    show(null)
  }
  function canOpen(p: Capability) {
    if (!state.online || !p.enabled) return false
    // The project mounts the canvas view required for readiness.
    if (p.kind === 'canvas' && p.unavailable === 'view') return true
    return p.ready && (p.kind !== 'studio' || studioViews.has(p.id))
  }
  function openCapability(p: Capability, projectId?: string) {
    if (!canOpen(p)) return
    if (p.kind !== 'studio') return chooseProvider(p.id)
    const id = studioProjectKey(p.id, projectId)
    setOpened((old) => (old.includes(id) ? old : [...old, id]))
    chooseStudio(id)
    if (!inStudio) closePanel(undefined)
    show(null)
    go('studio')
  }
  function closeTab(id: string, next?: string) {
    setClosedTabs((old) => [...old, id])
    if (next === undefined) return
    select(next)
    if (!next && !focus) focusInput()
  }
  function inspect(id: string) {
    setFocus(id)
    go('project')
    show(null)
  }
  function manage() {
    show(null)
    go('catalog')
  }
  function viewPack(id: string) {
    if (
      tab === 'localPack' &&
      packId !== id &&
      packDirty &&
      !window.confirm('切换将丢弃未保存的内容，继续吗？')
    )
      return
    show(null)
    selectPack(id)
    go('localPack')
  }
  function openPage(id: Entrance) {
    if (id === 'home') home()
    else if (id === 'settings') settings('general')
    else go('assets')
  }
  function focusInput() {
    home()
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(),
    )
  }
  function openChat(id?: string) {
    if (busy) return
    if (id && director?.items.some((item) => item.conversation?.thread === id)) {
      chat.select(id)
      openStudioConversation()
    } else {
      chat.select(id ?? crypto.randomUUID(), key)
      focusInput()
    }
    if (!id && !hidden) setSidebar('open')
  }
  const canvas = s?.pi
    ? providers.find((p) => p.kind === 'canvas' && p.ready && p.enabled)
    : undefined
  const picker = (compact = false) => (
    <WorkspaceSwitcher state={state} busy={switching} choose={choose} compact={compact} />
  )
  const persistent = !!s && !state.temporary
  const draft = drafts.current.get(key) ?? emptyDraft()
  const saved = studios.filter((item) => item.title)
  const notices = studios.filter((item) => item.status)
  const hasContent = !!(saved.length || items.length || (chatEntry && chat.threads.length))
  const summary = [
    ...saved.map(({ view }) => view.label + '工程'),
    items.length ? '已发布产物' : '',
    chatEntry && chat.threads.length ? chat.threads.length + ' 条对话' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const [folded, setFolded] = useState<Set<string>>(() => new Set())
  const expanded = persistent ? !folded.has(key) : !threadSection.closed
  function toggleContents() {
    setFolded((old) => {
      const next = new Set(old)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  const preview =
    tab === 'home' && lastPreview?.thread === chat.thread ? lastPreview.view : undefined
  const previewProvider =
    preview && providers.find((p) => p.generation === preview.generation && p.ready)
  const messages = (
    <Messages
      save={
        s?.library && persistent && activePage('assets')
          ? (id) =>
              void run(async () => {
                const result = await libraryCall(s, {
                  type: 'publish',
                  source: 'reply',
                  id,
                  base: 0,
                  revision: s.revision,
                  command: crypto.randomUUID(),
                })
                if (result.error) warn(result.error)
                else if (result.output) go('assets')
              })
          : undefined
      }
      key={'log:' + key + chat.thread}
      chat={chat}
      studioItems={directorItems}
      studioHistory={directorHistory}
      propose={
        canvas && !busy
          ? (text) => {
              setInstruction({ provider: canvas.id, text })
              chooseProvider(canvas.id)
            }
          : undefined
      }
    />
  )
  const connection: ModelControls = {
    state,
    busy: switching,
    models: (id) => {
      locateModel(id)
      settings('models')
    },
    agents: () => settings('agents'),
    selectModel: (action) =>
      run(async () => {
        const result = await api.model(action)
        if (result.error) warn(result.error)
        else if (tab === 'home' || tab === 'project') focusInput()
        else document.querySelector<HTMLTextAreaElement>('.packComposer textarea')?.focus()
      }),
  }
  const videoSettings = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    videoSettings.current = () => connection.models('Wan2.2-TI2V-5B')
  })
  const openVideoSettings = useCallback(() => videoSettings.current(), [])
  const composer = (
    <Composer
      chat={chat}
      key={key + chat.thread}
      connection={connection}
      busy={busy}
      editor={editor}
      studioControls={chat.studio.selection ? undefined : director?.controls}
      studioContext={director?.contextLabel}
      newChat={() => openChat()}
      settings={() => settings('general')}
      manage={manage}
      onProvider={(p) => chooseProvider(p.id)}
      discard={() => show('放弃草稿')}
    />
  )
  const searchButton = (
    <button
      className="icon searchToggle"
      title="搜索 ⌘ K"
      aria-label="搜索"
      aria-pressed={searching}
      onClick={searching ? exitSearch : startSearch}
    >
      <Search />
    </button>
  )
  const brand = (
    <button className="wordmark" onClick={home} aria-label="首页" title="太初">
      <Mark />
      <b>太初</b>
    </button>
  )
  function navigation(
    label: string,
    icon: React.ReactNode,
    action: () => void,
    selected = false,
    aria = label,
    disabled = false,
    id?: string,
  ) {
    return (
      <button
        key={id}
        aria-label={aria}
        aria-pressed={selected}
        disabled={disabled}
        title={label}
        onClick={action}
      >
        {icon}
        <span>{label}</span>
      </button>
    )
  }
  const expand = compact && !searching
  const collapseButton = (
    <button
      className="icon collapse"
      title={expand ? '展开侧栏' : '收起侧栏'}
      aria-label={expand ? '展开侧栏' : '收起侧栏'}
      onClick={() => {
        setSearching(false)
        if (inStudio) setCompact(!expand)
        else setSidebar(welcome && chatEntry ? 'auto' : 'closed')
      }}
    >
      {expand ? <PanelLeftOpen /> : <PanelLeftClose />}
    </button>
  )
  const agent = s?.agent
  const connected = state.online && state.models?.health !== 'offline'
  const collapsed = emptyHome || (welcome && chatEntry ? sidebar !== 'open' : sidebar === 'closed')
  const landing = welcome && collapsed && !searching
  const hidden = !inSettings && (inStudio ? focused : collapsed || (editor && focused))
  const toolbar = !searching && collapsed && !inSettings && !focused && !inStudio
  const topPicker =
    !landing && !inSettings && !inStudio && (hidden || (!welcome && (!persistent || tab === 'home')))
  const archiveButton = chatEntry && activePage('settings') && (
    <button
      className="icon"
      aria-label="归档对话"
      title="查看已归档的对话"
      onClick={() => {
        previousTab.current = tab
        go('archive')
      }}
    >
      <Archive />
    </button>
  )
  const sessions = (
    <div id="workspaceContents" className="sessions" hidden={!expanded || !hasContent} key={key}>
      {chatEntry && !persistent && !!chat.threads.length && <small>临时对话</small>}
      {persistent &&
        saved.map(({ id, projectId, provider, title, view }) => (
          <button
            key={id}
            className="workspaceItem"
            aria-pressed={inStudio && studioId === id}
            title={title}
            disabled={!canOpen(provider)}
            onClick={() => openCapability(provider, projectId)}
          >
            <FileText />
            <span className="cut">{title}</span>
            <small>{view.label}</small>
          </button>
        ))}
      {persistent && items.length > 0 && (
        <button className="workspaceItem" onClick={() => go('assets')}>
          <Layers />
          已发布产物<small>{items.length}</small>
        </button>
      )}
      {chatEntry && (
        <ThreadList
          chat={chat}
          busy={busy}
          online={state.online}
          home={tab === 'home'}
          collapsed={hidden || compact || !expanded}
          open={openChat}
          actions={threads}
        />
      )}
    </div>
  )
  const turnCount = (!chat.pending || chat.turns.length > 0) && (
    <small className="turnCount">{chat.turns.length} 轮</small>
  )
  return (
    <div
      className={
        'shell' +
        (editor || inStudio ? ' editing' : '') +
        (inStudio ? ' inStudio' : '') +
        (editor && focused ? ' focused' : '') +
        (landing ? ' landing' : '') +
        (hidden && !searching ? ' collapsed' : '')
      }
    >
      <header className={connected ? 'top online' : 'top'}>
        {toolbar && !emptyHome && (
          <button
            className="icon"
            aria-label="展开侧栏"
            title="展开侧栏"
            onClick={() => setSidebar('open')}
          >
            <PanelLeft />
          </button>
        )}
        {inSettings ? (
          <>
            <span>设置</span>
            <ChevronRight />
          </>
        ) : inStudio && (compact || hidden) ? (
          <>
            <span className="cut" title={s?.directory}>
              {name}
            </span>
            <ChevronRight />
          </>
        ) : topPicker ? (
          <>
            {picker()}
            <ChevronRight />
          </>
        ) : null}
        {tab === 'home' && hasMessages ? (
          <>
            <strong className="cut" title={title}>
              {title}
            </strong>
            {turnCount}
          </>
        ) : (
          (topPicker || (!welcome && tab !== 'catalog')) && (
            <strong key={pageName}>{pageName}</strong>
          )
        )}
        <div className="grow" />
        {toolbar && !landing && (
          <>
            {tab !== 'home' && (
              <button onClick={home} aria-label="首页">
                <Mark />
              </button>
            )}
            {searchButton}
            <button
              hidden={!chatEntry}
              className="icon"
              aria-label="新对话"
              disabled={busy}
              onClick={() => openChat()}
            >
              <SquarePen />
            </button>
          </>
        )}
        {inStudio && (
          <button className="future-workspace-back" onClick={home}>返回工作台</button>
        )}
        {inStudio && (
          <button
            className="studioFocus"
            title={focused ? '退出专注' : '专注模式'}
            aria-pressed={focused}
            onClick={() => setFocused(!focused)}
          >
            {focused ? <Minimize /> : <Scan />}
            {focused ? '退出专注' : '专注模式'}
          </button>
        )}
        {inStudio && studioChatAvailable && (
          <button
            ref={studioToggle}
            aria-label={studioChat ? '收起太初对话' : '展开太初对话'}
            title="切换太初对话 ⌘ J"
            aria-pressed={studioChat}
            onClick={toggleStudioConversation}
          >
            {studioChat ? <PanelRightClose /> : <PanelRightOpen />}
            太初 AI
          </button>
        )}
        {editor ? (
          <button
            className="icon"
            aria-label={focused ? '还原布局' : '专注画布'}
            title={focused ? '还原布局' : '专注画布'}
            aria-pressed={focused}
            onClick={() => setFocused(!focused)}
          >
            {focused ? <PanelRight /> : <Scan />}
          </button>
        ) : (
          <div className="connection" role="status" hidden={landing}>
            {agent && connected && <i />}
            {s && !state.online
              ? '正在重连'
              : state.models?.health === 'offline'
                ? '连接中断'
                : (agent?.name ?? '离线草稿')}
          </div>
        )}
        <button
          className="icon"
          hidden={landing}
          aria-label="记录"
          title="工作区记录"
          disabled={!s}
          onClick={() => show('工作区记录')}
        >
          <History />
        </button>
      </header>
      <div className="layout">
        {inSettings && !searching ? (
          <aside className="nav preferences">
            <button onClick={() => go(previousTab.current)}>
              <ArrowLeft />
              返回工作台
            </button>
            <h2>设置</h2>
            <button aria-pressed={tab === 'general'} onClick={() => go('general')}>
              <Settings />
              通用
            </button>
            <button aria-pressed={tab === 'models'} disabled={working} onClick={() => go('models')}>
              <Cpu />
              模型
            </button>
            <button aria-pressed={tab === 'agents'} disabled={working} onClick={() => go('agents')}>
              <Bot />
              Agent
            </button>
            <button aria-pressed={tab === 'archive'} onClick={() => go('archive')}>
              <Archive />
              归档
            </button>
            <div className="grow" />
            <div className="wordmark">
              <Mark />
              太初
            </div>
          </aside>
        ) : (
          <aside
            ref={nav}
            inert={hidden && !searching}
            aria-hidden={hidden && !searching}
            className={expand ? 'nav compactNav' : 'nav'}
          >
            {expand ? (
              collapseButton
            ) : (
              <div className="brandrow">
                {brand}
                <div className="grow" />
                {searchButton}
                {!inSettings && collapseButton}
              </div>
            )}
            <div className="navBody">
              <div className="navLinks" inert={searching}>
                {chatEntry &&
                  navigation(
                    '新对话',
                    <SquarePen />,
                    () => openChat(),
                    tab === 'home' && !hasMessages,
                    '新对话',
                    busy,
                  )}
                {compact && searchButton}
                {compact && chatEntry && <ThreadPicker chat={chat} busy={busy} open={openChat} />}
                {project &&
                  navigation('项目', <Monitor />, () => chooseProvider(target), tab === 'project')}
                {activePage('assets') &&
                  s &&
                  navigation('素材', <Layers />, () => go('assets'), tab === 'assets')}
                <div className="sideScroll">
                  {(studioCapabilities.some(({ provider }) => provider.enabled) ||
                    localEntries.length > 0) && (
                    <>
                      {!compact && (
                        <SectionTitle
                          label="能力"
                          count={
                            studioCapabilities.filter(({ provider }) => provider.enabled).length + localEntries.length
                          }
                          section={capSection}
                          id="capLinks"
                        />
                      )}
                      <section
                        id="capLinks"
                        className="capLinks"
                        aria-label="能力"
                        hidden={!compact && capSection.closed}
                      >
                        {studioCapabilities.map(
                          ({ provider, view: { Icon } }) =>
                            provider.enabled &&
                            navigation(
                              provider.title,
                              <Icon />,
                              () => openCapability(provider),
                              inStudio &&
                                provider.id === activeStudio?.provider.id &&
                                (compact || !activeStudio.title || !expanded),
                              capabilityTitle(provider, capabilities),
                              !canOpen(provider),
                              provider.id,
                            ),
                        )}
                        {localEntries.map((p) => {
                          const Icon = packIcons[p.kind]
                          return navigation(
                            p.name,
                            <Icon />,
                            () => viewPack(p.id),
                            tab === 'localPack' && packId === p.id,
                            p.name,
                            !state.online,
                            p.id,
                          )
                        })}
                      </section>
                    </>
                  )}
                  {compact && !hidden && picker(true)}
                  {!hidden && !compact && (
                    <WorkspacePicker
                      archive={persistent && archiveButton}
                      state={state}
                      busy={switching}
                      choose={choose}
                    >
                      {persistent && (
                        <>
                          <div className="line workspaceRow">
                            {hasContent ? (
                              <button
                                className="workspaceName"
                                title={s.directory}
                                aria-expanded={expanded}
                                aria-controls="workspaceContents"
                                onClick={toggleContents}
                              >
                                {expanded ? <ChevronDown /> : <ChevronRight />}
                                <Folder />
                                <span className="cut">{name}</span>
                              </button>
                            ) : (
                              <strong className="workspaceName cut" title={s.directory}>
                                {name}
                              </strong>
                            )}
                            <WorkspaceMenu
                              temporaryLabel={chatEntry ? '不使用工作区' : '临时工作区'}
                              temporary={() => choose('temporary')}
                              busy={switching}
                              records={() => show('工作区记录')}
                              instructions={
                                activePage('settings') ? () => settings('general', true) : undefined
                              }
                            />
                          </div>
                          {!expanded && hasContent && (
                            <small className="workspaceHint cut" title={summary}>
                              {summary}
                            </small>
                          )}
                          {notices.map(({ id, status }) => (
                            <small key={id} className="workspaceHint" role="status">
                              {status}
                            </small>
                          ))}
                          {!hasContent && !notices.length && (
                            <small className="workspaceHint">
                              {state.online ? '暂无对话或工程' : '正在重新连接工作区'}
                            </small>
                          )}
                          {sessions}
                        </>
                      )}
                    </WorkspacePicker>
                  )}
                  {!compact && !persistent && chatEntry && (
                    <>
                      <SectionTitle
                        label="最近对话"
                        id="workspaceContents"
                        count={chat.threads.length}
                        section={threadSection}
                      >
                        {archiveButton}
                      </SectionTitle>
                      {sessions}
                    </>
                  )}
                </div>
              </div>
              {searching && (
                <div className="searchNav">
                  <SidebarSearch
                    input={searchInput}
                    close={exitSearch}
                    state={state}
                    threads={chatEntry ? chat.threads : []}
                    capabilities={[
                      ...localEntries.map((p) => ({
                        title: p.name,
                        activate: () => viewPack(p.id),
                      })),
                      ...capabilities.filter(canOpen).map((p) => ({
                        title: capabilityTitle(p, capabilities),
                        activate: () => openCapability(p),
                      })),
                    ]}
                    items={items}
                    choose={choose}
                    openChat={openChat}
                    inspect={inspect}
                  />
                </div>
              )}
            </div>
            <div className="navsep" />
            {navigation(
              drafts.current.has(key) ? '继续创建能力包' : '创建能力包',
              <Plus />,
              () => go('createPack'),
              tab === 'createPack',
              '创建能力包',
              !s?.library || !state.online,
            )}
            {navigation('能力管理器', <Puzzle />, manage, tab === 'catalog', '能力')}
            {activePage('settings') && navigation('设置', <Settings />, () => settings('general'))}
          </aside>
        )}
        <PaneDivider
          side="left"
          label="调整左侧栏宽度"
          variable="--nav-width"
          shown={!expand && (!hidden || searching)}
        />
        <ApprovalContext.Provider value={approvalControls}>
          <main>
            {waitingOffer && (
              <div className="taskStrip">
                画布提案已就绪
                <div className="grow" />
                <button onClick={() => dropOffer(waitingOffer.offer)}>放弃</button>
                <button
                  className="outline"
                  onClick={() => review(waitingOffer.offer, waitingOffer.text)}
                >
                  查看提案
                </button>
              </div>
            )}
            {chat.pending && tab !== 'home' && !sideChat && (
              <div className="taskStrip">
                {chat.studio.decision ? '等待确认草稿调整' : '正在处理对话…'}
                <div className="grow" />
                <button disabled={chat.pending.stopping} onClick={chat.stop}>
                  停止回复
                </button>
              </div>
            )}
            {state.notice && <div role="alert">{state.notice}</div>}
            {error && !activeModal && <div role="alert">{error}</div>}
            {(inSettings || tab === 'localPack' || tab === 'createPack') && (
              <PageBoundary key={tab} back={manage}>
                {tab === 'createPack' && s?.library && (
                  <Wizard
                    connection={connection}
                    key={key}
                    s={s}
                    temporary={!!state.temporary}
                    draft={draft}
                    update={(v) => {
                      if (v.text || Object.keys(v.plans).length || !v.ai) drafts.current.set(key, v)
                      else drafts.current.delete(key)
                      redraw()
                    }}
                    back={manage}
                    created={(pack, enabled) => {
                      drafts.current.delete(key)
                      if (enabled) viewPack(pack.id)
                      else manage()
                    }}
                  />
                )}
                {tab === 'localPack' && s && local && (
                  <LocalEditor
                    connection={connection}
                    key={key + local.id}
                    s={s}
                    pack={local}
                    allowPublish={persistent && activePage('assets')}
                    back={manage}
                    dirty={markDirty}
                  />
                )}
                {tab === 'general' && (
                  <GeneralPage
                    focusProject={focusProject}
                    state={state}
                    busy={busy}
                    manage={manage}
                    models={() => go('models')}
                    records={() => show('工作区记录')}
                    instructions={instructions}
                    saveInstructions={saveInstructions}
                  />
                )}
                {tab === 'models' && (
                  <Models
                    state={state}
                    busy={switching}
                    lock={setBusy}
                    agents={() => go('agents')}
                    workspace={choose}
                    locate={modelTarget}
                  />
                )}
                {tab === 'agents' && (
                  <Agents
                    state={state}
                    busy={switching}
                    lock={setBusy}
                    models={() => go('models')}
                  />
                )}
                {tab === 'archive' && (
                  <ArchivePage
                    groups={state.archives}
                    busy={busy}
                    change={threads.changeArchived}
                  />
                )}
              </PageBoundary>
            )}
            {tab === 'assets' && s && (
              <section className="home">
                <h1>项目素材</h1>
                {!items.length && <p>当前工作区还没有已发布的产物。</p>}
                {items.length > 0 && (
                  <div className="line assetHeading">
                    <b>工作区产物</b>
                    <small>{items.length}</small>
                    <div className="grow" />
                    <button
                      aria-label="网格"
                      title="网格"
                      aria-pressed={!list}
                      onClick={() => changeLayout(false)}
                    >
                      <LayoutGrid />
                    </button>
                    <button
                      aria-label="列表"
                      title="列表"
                      aria-pressed={list}
                      onClick={() => changeLayout(true)}
                    >
                      <List />
                    </button>
                  </div>
                )}
                <div ref={grid} className={list ? 'cards compact' : 'cards'}>
                  {items.map((a) => (
                    <button key={a.id} className="card" onClick={() => inspect(a.id)}>
                      <ArtifactTile />
                      <b title={a.id + '.' + a.kind}>{fileLabel(s, a)}</b>
                      <small>
                        {a.kind.toUpperCase()} · {a.bytes} B
                      </small>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {tab === 'catalog' &&
              (s && !state.online ? (
                <div className="empty">正在重新连接工作区</div>
              ) : (
                <Catalog
                  key={key + s?.epoch}
                  s={s}
                  temporary={state.temporary}
                  capabilities={capabilities}
                  views={studioViews}
                  open={openCapability}
                  canOpen={canOpen}
                  locked={switching}
                  dirty={[...new Set(dirtyStudios.map((x) => x.provider.id))]}
                  create={() => go('createPack')}
                  viewPage={openPage}
                  viewPack={viewPack}
                />
              ))}
            <EditorBinding.Provider value={editor && !busy ? activeEditor : undefined}>
              <Discuss.Provider value={editor && !busy ? { add: discuss } : undefined}>
                <div
                  className={studioChatOnly ? 'workarea studioChatOnly' : 'workarea'}
                  ref={workarea}
                  hidden={tab !== 'home' && !editor && !inStudio}
                >
                  <div
                    className="studioSurface"
                    ref={studioSurface}
                    hidden={!inStudio || studioChatOnly}
                    onFocusCapture={(event) => {
                      if (event.target instanceof HTMLElement) studioFocus.current = event.target
                    }}
                  >
                    {s &&
                      studios.map(({ id, projectId, provider, view }) => (
                        <StudioSlot
                          key={key + id}
                          s={s}
                          provider={provider}
                          projectId={projectId}
                          view={view}
                          active={inStudio && studioId === id}
                          visible={inStudio && studioId === id && !studioChatOnly}
                          opened={opened.includes(id)}
                          register={
                            chatEntry && !busy && s.nativeTools && !chat.textOnly && state.approval
                              ? chat.studio.register
                              : undefined
                          }
                          registerConversation={registerConversation}
                          openConversation={openStudioConversation}
                          revealWorkspace={revealStudioWorkspace}
                          conversationReference={conversationReference}
                          openVideoSettings={activePage('settings') ? openVideoSettings : undefined}
                          prefill={prefillConversation}
                          online={state.online}
                          update={updateEntries}
                        />
                      ))}
                  </div>
                  {s && state.online ? (
                    <div hidden={!editor} className="host">
                      <Extensions
                        key={key + s.epoch}
                        s={s}
                        visible={editor}
                        manage={manage}
                        target={target}
                        focus={focus}
                        inspect={inspect}
                        choose={chooseProvider}
                        home={home}
                        views={views}
                        memory={memory.current}
                        providers={providers}
                        publications={publications}
                        closedTabs={closedTabs}
                        closeTab={closeTab}
                        instruction={instruction}
                      />
                    </div>
                  ) : (
                    editor && <div className="empty">正在重新连接工作区</div>
                  )}
                  {inStudio ? (
                    <PaneDivider
                      side="right"
                      variable="--studio-chat-width"
                      label="调整太初对话宽度"
                      shown={studioChat && !studioChatOnly}
                    />
                  ) : (
                    <PaneDivider shown={editor && chatEntry} />
                  )}
                  {tab === 'home' && !chatEntry && (
                    <PageBoundary back={manage}>
                      <section className="welcome packHome">
                        <Welcome title="太初" />
                        {emptyHome ? (
                          <>
                            <div className="line">
                              <button className="primary" onClick={manage}>
                                <Puzzle />
                                选择能力
                              </button>
                              <button disabled={!state.online} onClick={() => go('createPack')}>
                                <Plus />
                                创建能力包
                              </button>
                            </div>
                            <button disabled={switching} onClick={() => choose('open')}>
                              <FolderOpen />
                              打开工作区
                            </button>
                          </>
                        ) : (
                          <div className="line homePacks">
                            {studioCapabilities
                              .filter(({ provider }) => canOpen(provider))
                              .map(({ provider, view: { Icon } }) => (
                                <button key={provider.id} onClick={() => openCapability(provider)}>
                                  <Icon />
                                  {provider.title}
                                </button>
                              ))}
                            {localEntries.map((pack) => (
                              <button
                                key={pack.id}
                                disabled={!state.online}
                                onClick={() => viewPack(pack.id)}
                              >
                                {pack.name}
                              </button>
                            ))}
                            {project && (
                              <button onClick={() => chooseProvider(target)}>项目</button>
                            )}
                            {activePage('assets') && (
                              <button onClick={() => go('assets')}>素材</button>
                            )}
                            {activePage('settings') && (
                              <button onClick={() => settings('general')}>设置</button>
                            )}
                            <button onClick={manage}>能力管理器</button>
                          </div>
                        )}
                      </section>
                    </PageBoundary>
                  )}
                  {(chatEntry || studioChat) && (s || state.notice || missing) && (tab === 'home' || sideChat) && (
                    <PageBoundary back={manage}>
                      <ConversationSurface
                        key={key + chat.thread}
                        nav={nav}
                        mode={sideChat ? 'editor' : welcome ? 'welcome' : 'conversation'}
                      >
                        {sideChat && (
                          <div className="bar">
                            <Mark />
                            <strong className="cut" title={title}>
                              {hasMessages || inStudio ? title : '太初对话'}
                            </strong>
                            <div className="grow" />
                            {studioChat ? (
                              <button
                                className={studioChatOnly ? undefined : 'icon'}
                                title={studioChatOnly ? undefined : '收起对话'}
                                aria-label={studioChatOnly ? undefined : '收起对话'}
                                onClick={() => closePanel(true)}
                              >
                                {studioChatOnly ? '返回编辑' : <PanelRightClose />}
                              </button>
                            ) : (
                              turnCount
                            )}
                            <button
                              className="icon"
                              title="展开对话"
                              aria-label="展开对话"
                              onClick={() => {
                                if (inStudio) chat.select(chat.thread, key)
                                home()
                              }}
                            >
                              <ArrowUpRight />
                            </button>
                          </div>
                        )}
                        {!sideChat && <Welcome />}
                        {hasMessages ? (
                          // Keep the input docked while the message renderer loads.
                          <Suspense fallback={<div className="grow" />}>{messages}</Suspense>
                        ) : (
                          sideChat && (
                            <div className="logEmpty">
                              {studioChat
                                ? chat.selected
                                  ? '可以查询当前读数，或描述想做的调整。修改前会请你确认。'
                                  : director
                                    ? director.ready || s?.nativeTools
                                      ? '选择当前集或镜头，在这里委托导演。'
                                      : '在这里讨论当前短剧。'
                                    : '在这里继续对话。关联选区后可调整草稿。'
                                : '点击画布标注位置，或在这里描述要调整的细节。'}
                            </div>
                          )
                        )}
                        <div className={welcome ? 'homeinput' : 'inputZone'}>
                          {preview &&
                            previewProvider?.kind === 'canvas' &&
                            !closedTabs.includes(previewProvider.id) && (
                              <div className="resumePreview line">
                                <button
                                  aria-label="继续编辑画布"
                                  onClick={() => chooseProvider(previewProvider.id)}
                                >
                                  <strong className="cut">{previewProvider.control.title}</strong>
                                  <small>{valueLabel(previewProvider, preview.value)}</small>
                                  <div className="grow" />
                                  继续编辑 <ArrowUpRight />
                                </button>
                                <button
                                  className="icon"
                                  aria-label="收起作品预览"
                                  onClick={() => setLastPreview(undefined)}
                                >
                                  <X />
                                </button>
                              </div>
                            )}
                          {welcome && (
                            <div className="homeMeta">
                              {picker()}
                              <div className="grow" />
                              {!landing && project && (
                                <button
                                  aria-label="项目工作空间"
                                  onClick={() => chooseProvider(target)}
                                >
                                  <Monitor />
                                  项目工作空间
                                  <ArrowUpRight />
                                </button>
                              )}
                            </div>
                          )}
                          {composer}
                          {welcome && !persistent && (
                            <p className="hint">
                              退出后清除当前对话。选择工作区可保存之后的对话。
                            </p>
                          )}
                        </div>
                      </ConversationSurface>
                    </PageBoundary>
                  )}
                </div>
              </Discuss.Provider>
            </EditorBinding.Provider>
          </main>
        </ApprovalContext.Provider>
      </div>
      <dialog
        {...dialogProps}
        className={
          modal === '会话选项'
            ? 'threadDialog'
            : modal === '工作区记录'
              ? 'recordsDialog'
              : undefined
        }
        aria-label={modal ?? ''}
        onCancel={(e) => {
          e.preventDefault()
          show(null)
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) show(null)
        }}
      >
        <section className="dialogBody" key={modal}>
          <div className="line">
            <h2>{modal}</h2>
            <div className="grow" />
            <button className="icon" aria-label="关闭" onClick={() => show(null)}>
              <X />
            </button>
          </div>
          {error && modal && <div role="alert">{error}</div>}
          {threads.dialog}
          {modal === '无法打开工作区' && missing && (
            <>
              <p>这个目录还没有太初工作区。</p>
              <small className="workspaceRecoveryPath">{missing.directory}</small>
              <div className="line dialogActions">
                <button disabled={switching} onClick={() => choose('open', true)}>
                  选择其他目录
                </button>
                <button
                  className="primary"
                  disabled={switching}
                  onClick={() => choose({ createAtMissing: missing.request }, true)}
                >
                  在此新建
                </button>
              </div>
            </>
          )}
          {clearing && (
            <>
              <p>
                {clearing === 'personal' ? '所有工作区和临时对话' : '当前工作区'}
                将不再使用以下偏好。已有对话将保留。
              </p>
              <pre>{instructions[clearing].saved}</pre>
              <div className="line dialogActions">
                <button disabled={busy} onClick={() => show(null)}>
                  取消
                </button>
                <button
                  className="danger outline"
                  disabled={
                    busy ||
                    (clearing === 'project' && !state.online) ||
                    instructions[clearing].conflict
                  }
                  onClick={() => saveInstructions(clearing, true)}
                >
                  确认清空
                </button>
              </div>
            </>
          )}
          {modal === '工作区记录' && s && <Records s={s} items={items} inspect={inspect} />}
        </section>
      </dialog>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
