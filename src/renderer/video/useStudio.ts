import { useApproval } from '../ui/ApprovalMenu.tsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  assetUrl,
  activeJob,
  type StudioResponse,
  type StudioScope,
  type StudioState,
} from '../../shared/studio.ts'
import {
  duration,
  episode,
  project,
  shot,
  type Project,
  type Shot,
  type Aspect,
  type WorkbenchLibrary,
} from '../../shared/video.ts'
import type { StudioProps } from '../ui/StudioSlot.tsx'
export type { StudioProps }

type Draft = {
  base: number
  data: Project
  beforeAdjustment?: Project
  recent?: { target: string; property: 'duration' | 'gain' }
}
export function useStudio({ s, provider, projectId, online, dirty, visible, active, report, openVideoSettings }: StudioProps) {
  const approval = useApproval()
  const { workspaceId, epoch } = s
  const { generation, id } = provider
  const [state, set] = useState<StudioState>()
  const [draft, update] = useState<Draft>()
  const [busy, pending] = useState(false)
  const [notice, warn] = useState('')
  const [episodeId, episodeSelect] = useState('')
  const [shotId, selectShot] = useState('')
  const [inspector, inspect] = useState('镜头')
  const playhead = useRef({ shot: '', frame: 0 })
  const lastReview = useRef<
    { episode: string; revision: number; id: string; frame: number } | undefined
  >(undefined)
  const timeBar = useRef<HTMLDivElement>(null)
  const prompts = useRef(new Map<string, { text: string; source: string; filename: string }>())
  function shotSelect(id: string, frame?: number) {
    if (playhead.current.shot !== id || frame !== undefined)
      playhead.current = { shot: id, frame: frame ?? 0 }
    selectShot(id)
  }
  const [waiting, wait] = useState(false)
  const current = useRef<StudioState | undefined>(undefined)
  const changes = useRef<Draft | undefined>(undefined)
  const alive = useRef(true),
    writing = useRef(false),
    serial = useRef(0)
  const scope = useCallback(
    (base: number): StudioScope => ({ workspaceId, epoch, generation, id, projectId, base }),
    [workspaceId, epoch, generation, id, projectId],
  )
  // A reconnect changes the grant, not the identity of the user's unsaved work.
  const bound = useRef(scope)
  useLayoutEffect(() => {
    if (bound.current === scope) return
    bound.current = scope
    serial.current++
    current.current = undefined
    set(undefined)
    writing.current = false
    pending(false)
    wait(false)
    warn(changes.current ? '连接已更新，未保存的短剧草稿已保留。' : '')
  }, [scope])
  const refresh = useCallback(async () => {
    const n = ++serial.current
    const reply = await window.taichu.studio(scope(0))
    if (!alive.current || bound.current !== scope) return
    if (
      n !== serial.current &&
      (!reply.state || reply.state.sequence <= (current.current?.sequence ?? -1))
    )
      return current.current
    report(reply.state)
    if (!reply.state) {
      warn(reply.error ?? '无法读取工程。')
      return
    }
    current.current = reply.state
    set(reply.state)
    return reply.state
  }, [scope, report])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      serial.current++
      dirty(false)
    }
  }, [dirty])
  useEffect(() => {
    if (online && provider.ready) void refresh()
  }, [online, provider.ready, provider.sequence, refresh, visible])
  useEffect(() => {
    if (!state?.jobs.some(activeJob) || !online) return
    const timer = setInterval(() => void refresh(), 2500)
    return () => clearInterval(timer)
  }, [refresh, online, state?.jobs])
  useEffect(() => dirty(!!draft), [draft, dirty])
  const p = draft?.data ?? (state?.project as Project | undefined)
  const e = p?.episodes.find((x) => x.id === episodeId) ?? p?.episodes[0]
  const selected = e?.shots.find((x) => x.id === shotId) ?? e?.shots[0]
  const conflict = !!draft && state?.revision !== draft.base && !busy
  const setDraft = (d?: Draft) => {
    changes.current = d
    update(d)
  }
  function edit(change: (p: Project) => void, adjustment?: Draft['recent'], manual = true) {
    if (!p || !state || writing.current) return
    const previous = changes.current
    const copy = structuredClone(previous?.data ?? p)
    try {
      change(copy)
    } catch (err) {
      warn(err instanceof Error ? err.message : '无法修改。')
      return
    }
    setDraft({
      base: previous?.base ?? state.revision,
      data: copy,
      beforeAdjustment: adjustment ? previous?.data : undefined,
      recent: manual ? adjustment : undefined,
    })
    warn('')
  }
  function shotEdit(change: Partial<Shot>, manual = true) {
    if (!selected || (selected.locked && change.locked !== false)) return
    edit(
      (p) =>
        Object.assign(
          p.episodes.find((t) => t.id === e!.id)!.shots.find((x) => x.id === selected.id)!,
          change,
        ),
      change.frames !== undefined
        ? { target: selected.id, property: 'duration' }
        : change.originalGain !== undefined
          ? { target: selected.id, property: 'gain' }
          : undefined,
      manual,
    )
  }
  function resize(frames: number, manual = true) {
    if (!selected || !e || !state || selected.locked || conflict || writing.current) return
    if (frames === selected.frames) return
    if (duration(e) - selected.frames + frames > 15000) return warn('每集最长 10 分钟。')
    if (selected.continuity?.some((x) => x.at !== undefined && x.at >= frames))
      return warn('状态变化帧超出当前镜头。')
    shotEdit({ frames }, manual)
  }
  function gain(originalGain: number, manual = true) {
    if (!selected || conflict || writing.current || originalGain === selected.originalGain) return
    if (!Number.isInteger(originalGain) || originalGain < 0 || originalGain > 200) return
    shotEdit({ originalGain }, manual)
  }
  function changeEpisode(id: string) {
    inspect('镜头')
    episodeSelect(id)
    shotSelect('')
  }
  function addEpisode() {
    if (!p) return
    const created = episode(p.episodes.length + 1)
    edit((p) => p.episodes.push(created))
    changeEpisode(created.id)
  }
  function addShot(media?: string) {
    if (!e) return
    const created = shot(e.shots.length + 1)
    if (media) {
      const file = state?.assets.find((a) => a.id === media)
      created.media = media
      if (file?.frames) created.frames = Math.min(15000, file.frames)
      if (file?.kind === 'image') created.reference = media
    }
    edit((p) => p.episodes.find((x) => x.id === e.id)!.shots.push(created))
    shotSelect(created.id)
  }
  async function call(
    method: string,
    args?: unknown,
    base = current.current?.revision ?? 0,
    conversation?: import('../../shared/studio.ts').StudioConversationRef,
  ) {
    if (!alive.current || bound.current !== scope) return
    const result = await window.taichu.studio(
      { ...scope(base), approvalVersion: approval?.version },
      {
        method,
        args,
        command: crypto.randomUUID(),
        conversation,
      },
    )
    if (!alive.current || bound.current !== scope || result.cancelled) return
    if (result.error) throw Error(result.error)
    return result
  }
  async function perform(
    method = 'save',
    args?: unknown,
    conversation?: import('../../shared/studio.ts').StudioConversationRef,
  ) {
    if (writing.current || !online || !provider.ready || !state || bound.current !== scope) return
    writing.current = true
    pending(true)
    warn('')
    try {
      const d = changes.current
      if (approval?.mode === 'chat' && method === 'direct') {
        const reply = await call(method, args, state.revision)
        await refresh()
        return reply
      }
      if (approval?.mode === 'chat' && ['produce', 'approve', 'adopt', 'write'].includes(method))
        throw Error('仅对话不处理制作或改稿。请先切换批准策略。')
      if (
        d &&
        (method === 'produce' || method === 'direct') &&
        !window.confirm('先保存当前手工修改，再提交导演请求？取消后保留草稿。')
      )
        return
      if (method === 'approve' && d) throw Error('草稿已改变，请先保存并重新生成建议。')
      if (method === 'undo' && d) {
        setDraft(d.beforeAdjustment ? { base: d.base, data: d.beforeAdjustment } : undefined)
        warn(d.beforeAdjustment ? '已撤回镜头调整，保留之前的草稿。' : '已撤回未保存的修改。')
        return
      }
      if (method === 'version') return await call('version', args)
      if (['deliveryPlan', 'deliveryRun', 'deliveryResume'].includes(method)) {
        if (d) throw Error('请先保存草稿，再核对交付清单。')
        return await call(method, args, state.revision)
      }
      if (method === 'configureMedia') {
        const response = await call(method, args)
        await refresh()
        return response
      }
      if (d && ['reviewCut', 'reviewFrame', 'decideFrame', 'markFrame'].includes(method))
        throw Error('请先保存草稿，重新选择回放。')
      if (d && method !== 'cancel' && method !== 'pause' && method !== 'discard') {
        const saved = await call('save', d.data, d.base)
        if (!saved) return
        // Keep the selected draft mounted until the committed copy has actually arrived.
        const next = await refresh()
        if (!alive.current || bound.current !== scope) return
        if (!next || next.revision < d.base + 1) {
          warn('保存已受理，等待读取最新修订。')
          return
        }
        setDraft()
        if (next.revision !== d.base + 1) {
          warn('已有更新版本，请先核对再操作。')
          return
        }
      }
      if (method === 'discard') {
        setDraft()
        await refresh()
        return
      }
      if (method === 'save') {
        warn('已保存')
        return {} as StudioResponse
      }
      const base =
        d && method !== 'cancel' && method !== 'pause' ? d.base + 1 : current.current?.revision
      const result = await call(method, args, base, conversation)
      if (!result) return
      await refresh()
      if (
        result.job &&
        method !== 'produce' &&
        method !== 'dismiss' &&
        ![
          'markFrame',
          'reviewCut',
          'reviewFrame',
          'decideFrame',
          'evaluateTake',
          'sampleBoard',
          'cueEffect',
          'inspectLead',
          'storyAudit',
        ].includes(method)
      )
        wait(true)
      if (method === 'deliver') warn('已另存并核对文件。')
      return result
    } catch (error) {
      if (alive.current && bound.current === scope) {
        warn(error instanceof Error ? error.message : '操作失败，未自动重试。')
        await refresh()
      }
    } finally {
      if (bound.current === scope) {
        writing.current = false
        if (alive.current) pending(false)
      }
    }
  }
  async function saveWorkbench(library: WorkbenchLibrary, base: number) {
    const opened = current.current
    if (!opened || !online || !(active ?? visible) || !provider.ready || writing.current)
      throw Error('工作区当前不可保存。请核对连接后重试。')
    if (opened.revision !== base)
      throw Error('工作区已有更新版本。请先备份当前草稿，再重新打开工程。')
    const workbenchProject = library.projects[0]
    const data = structuredClone((opened.project as Project | undefined) ?? project(workbenchProject.name))
    data.workbench = library
    data.name = workbenchProject.name
    writing.current = true
    pending(true)
    try {
      const result = await call('save', data, base)
      if (!result) throw Error('保存请求已失效。')
      const next = await refresh()
      if (next?.revision !== base + 1)
        throw Error('尚未核对到刚保存的工程版本。')
      return next.revision
    } finally {
      if (bound.current === scope) {
        writing.current = false
        if (alive.current) pending(false)
      }
    }
  }
  async function create(
    name: string,
    idea: string,
    aspect: Aspect,
    delegation?: Record<string, unknown>,
    pendingPrompt?: { text: string; source: string; filename: string },
  ) {
    if (!state || state.project) return
    const data = project(name.trim() || '未命名短剧')
    data.idea = idea.trim()
    data.aspect = aspect
    if (pendingPrompt?.source) prompts.current.set(data.episodes[0].id, pendingPrompt)
    setDraft({ base: state.revision, data })
    const result = await perform()
    if (result && delegation && !changes.current && current.current?.revision === 1) {
      return perform('produce', { ...delegation, episode: data.episodes[0].id })
    }
    return result
  }
  const url = (key: string) => assetUrl(scope(0), key)
  return {
    approval,
    visible,
    openVideoSettings,
    inspector,
    inspect,
    playhead,
    lastReview,
    timeBar,
    prompts,
    state,
    p,
    e,
    selected,
    conflict,
    draft,
    online,
    busy,
    notice,
    warn,
    scope,
    waiting,
    wait,
    edit,
    gain,
    resize,
    shotEdit,
    perform,
    saveWorkbench,
    create,
    addEpisode,
    changeEpisode,
    addShot,
    shotSelect,
    refresh,
    url,
  }
}
export type Studio = ReturnType<typeof useStudio>
