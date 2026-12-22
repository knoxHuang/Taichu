import { deliveryBatch } from './delivery.ts'
import { studioPolicies } from './studioPolicies.ts'
import { productionLink, configure, profiles } from './productionServices.ts'
import { dialog, ipcMain, protocol, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { join, extname } from 'node:path'
import fs from 'node:fs'
import { mediaReader } from './mediaStream.ts'
import { request } from '../shared/client.ts'
import { studioCall, studioRead, studioConflict } from '../shared/studioClient.ts'
import {
  validStudioProjectId,
  type StudioCall,
  type StudioProvider,
  type StudioResponse,
  type StudioScope,
} from '../shared/studio.ts'
import type { approvalSession } from './approvalSession.ts'
import { autoPreview, codeOf, errors, fail, type Snapshot } from '../shared/protocol.ts'
import type { workspaceConnection } from './workspaceConnection.ts'

const scheme = 'taichu-media'
export function registerMedia() {
  protocol.registerSchemesAsPrivileged([
    { scheme, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
  ])
}
const mime: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aiff: 'audio/aiff',
  aif: 'audio/aiff',
  flac: 'audio/flac',
  aac: 'audio/aac',
}

function hasProject(p: StudioProvider, projectId: unknown) {
  return projectId === undefined || (validStudioProjectId(projectId) && p.projects?.includes(projectId))
}

const mediaScope = (generation: string, projectId?: string) =>
  projectId === undefined ? generation : generation + ':' + projectId

// A URL identifies a workspace epoch, provider generation, optional project and opaque asset digest.
export function studioBridge(
  win: BrowserWindow,
  link: ReturnType<typeof workspaceConnection>,
  trusted: (e: IpcMainInvokeEvent) => boolean,
  approvals: ReturnType<typeof approvalSession>,
) {
  // A later increase in permissions must not adopt an earlier suggestion.
  let candidate:
    | { job: string; version: string; base: number; generation: string; projectId?: string }
    | undefined
  const reader = mediaReader()
  win.on('blur', reader.invalidate)
  win.webContents.on('did-start-loading', reader.invalidate)
  win.on('closed', () => reader.revoke(() => false))
  const revoke = (snapshot?: Snapshot) => {
    const live = new Set<string>()
    for (const p of snapshot?.studios ?? []) {
      if (!p.ready) continue
      live.add(mediaScope(p.generation))
      for (const projectId of p.projects ?? []) live.add(mediaScope(p.generation, projectId))
    }
    reader.revoke((scope) => live.has(scope))
  }
  protocol.handle(scheme, async (req) => {
    try {
      const url = new URL(req.url)
      const [empty, generation, id, ...extra] = url.pathname.split('/')
      const projectId = url.searchParams.get('project') ?? undefined
      const review = url.searchParams.get('review')
      const s = link.snapshot
      const p = s?.studios?.find((p) => p.generation === generation && p.ready)
      if (
        !s ||
        !link.online ||
        s.epoch !== url.hostname ||
        !p ||
        p.data ||
        !studioPolicies.get(p.id)?.media ||
        !hasProject(p, projectId) ||
        !id ||
        !generation ||
        empty ||
        extra.length ||
        url.searchParams.size !== Number(projectId !== undefined) + Number(review !== null) ||
        (review !== null && !/^[a-f0-9-]{36}$/.test(review)) ||
        url.username ||
        url.password ||
        url.port ||
        !['HEAD', 'GET'].includes(req.method) ||
        !/^[a-f0-9]{64}$/.test(id)
      )
        return new Response(null, { status: 403 })
      const connection = link.generation
      const current = () =>
        link.online &&
        connection === link.generation &&
        link.snapshot?.epoch === s.epoch &&
        !!link.snapshot.studios?.some(
          (q) =>
            q.id === p.id && q.generation === generation && q.ready && hasProject(q, projectId),
        )
      const { media } = await request(
        s.directory,
        {
          op: 'studioRead',
          workspaceId: s.workspaceId,
          epoch: s.epoch,
          generation,
          media: id,
          projectId,
        },
        { summary: true },
      )
      if (!media || media.sha !== id || !Object.hasOwn(mime, media.ext) || !current())
        return new Response(null, { status: 403 })
      if (!/^[a-z][a-z0-9-]*$/.test(p.id)) return new Response(null, { status: 403 })
      let dir = s.directory
      const parts = ['.taichu-studios', p.id]
      if (projectId !== undefined) parts.push('projects', projectId)
      for (const part of [...parts, 'media']) {
        dir = join(dir, part)
        if (!fs.lstatSync(dir).isDirectory()) return new Response(null, { status: 403 })
      }
      const file = join(dir, id + '.' + media.ext)
      const total = media.bytes
      const range = req.headers.get('range')
      let start = 0,
        end = total - 1
      if (range) {
        const parsed = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (parsed && parsed[1]) {
          start = Number(parsed[1])
          if (parsed[2]) end = Math.min(end, Number(parsed[2]))
        } else if (parsed?.[2]) start = Math.max(0, total - Number(parsed[2]))
        else start = -1
        if (start < 0 || start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end))
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': 'bytes */' + total },
          })
      }
      const headers: Record<string, string> = {
        'Content-Type': mime[media.ext]!,
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      }
      if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total
      const init = { status: range ? 206 : 200, headers }
      if (req.method === 'HEAD') return new Response(null, init)
      const stream = await reader.open(
        file,
        mediaScope(generation, projectId),
        id,
        total,
        start,
        end,
        current,
        req.signal,
      )
      return new Response(stream, init)
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  ipcMain.handle(
    'studio',
    async (
      e,
      scope: StudioScope,
      call?: StudioCall,
      read?: 'overview',
    ): Promise<StudioResponse> => {
      const s = link.snapshot,
        connection = link.generation
      const approval = approvals.current(s)
      let bindsApproval = false
      const current = () =>
        trusted(e) &&
        link.online &&
        link.generation === connection &&
        (!bindsApproval || approvals.current(link.snapshot) === approval) &&
        (!scope?.forceConfirm || link.snapshot?.modelGeneration === s?.modelGeneration) &&
        link.snapshot?.workspaceId === scope?.workspaceId &&
        link.snapshot?.epoch === scope?.epoch &&
        link.snapshot?.studios?.some(
          (p) =>
            p.id === scope?.id &&
            p.generation === scope.generation &&
            p.ready &&
            p.enabled &&
            hasProject(p, scope.projectId),
        )
      if (
        !s ||
        !scope ||
        s.workspaceId !== scope.workspaceId ||
        s.epoch !== scope.epoch ||
        !current()
      )
        return { error: errors.CHANGED }
      const provider = s.studios?.find((p) => p.id === scope.id)
      const policy = studioPolicies.get(scope.id)
      if (!policy || !provider) return { error: errors.DENIED }
      const mediaAllowed = !provider.data && policy.media
      try {
        if (!call && read === 'overview') {
          const { epoch, workspaceId, generation, projectId } = scope
          const reply = await request(
            s.directory,
            { op: 'studioRead', epoch, workspaceId, generation, overview: true, projectId },
            { summary: true },
          )
          if (!current() || reply.snapshot.epoch !== epoch || !reply.studio) fail('CHANGED')
          return reply.studio
        }
        if (!call) {
          const state = await studioRead(s.directory, scope)
          if (!current()) fail('CHANGED')
          try {
            if (mediaAllowed) state.profiles = profiles()
          } catch {
            state.profiles = []
          }
          return { state }
        }
        let file: string | undefined
        let batch: { args: unknown; file?: string }[] | undefined
        if (typeof call.method !== 'string') fail('INVALID_INPUT')
        const intent = policy.conversation?.(call.method, call.args)
        if (scope.forceConfirm && (intent !== 'project' || !Object.hasOwn(policy.confirm, call.method)))
          fail('DENIED')
        if (intent) {
          bindsApproval = true
          if (scope.approvalVersion !== undefined && scope.approvalVersion !== approval.version)
            fail('CHANGED')
          if (approval.mode === 'chat' && intent !== 'text') fail('APPROVAL')
          if (intent === 'automatic') {
            if (
              approval.mode !== 'full' ||
              scope.approvalVersion !== approval.version ||
              !candidate ||
              candidate.version !== approval.version ||
              candidate.generation !== scope.generation ||
              candidate.projectId !== scope.projectId ||
              candidate.base !== scope.base ||
              candidate.job !== (call.args as { job?: unknown })?.job
            )
              fail('APPROVAL')
            candidate = undefined
          }
          if (intent === 'candidate') candidate = undefined
        }
        if (provider.data === 'read' && call.method !== 'version') fail('DENIED')
        if (!mediaAllowed && ['import', 'configureMedia'].includes(call.method)) fail('DENIED')
        if (['deliveryRun', 'deliveryResume', 'deliveryStatus'].includes(call.method)) {
          if (!mediaAllowed) fail('DENIED')
          return await deliveryBatch(win, s, scope, call, () => !!current())
        }
        if (call.method === 'configureMedia')
          return await configure(win, call.args, () => !!current())
        if (call.method === 'import') {
          const restore = (call.args as { restore?: string } | undefined)?.restore
          const choice = await dialog.showOpenDialog(win, {
            title: restore
              ? '选择同一原件。仅摘要一致才会修复，损坏副本将单独保留。'
              : '导入到当前工程',
            properties: restore ? ['openFile'] : ['openFile', 'multiSelections'],
            filters: [{ name: '媒体', extensions: Object.keys(mime) }],
          })
          if (choice.canceled || !choice.filePaths.length) return { cancelled: true }
          if (choice.filePaths.length > (restore ? 1 : 32))
            return { error: restore ? '请选择同一份原件。' : '一批最多导入 32 份素材。' }
          batch = Array.from(new Set(choice.filePaths), (file) => ({ args: call.args, file }))
        } else if (call.method === 'deliver') {
          if (!mediaAllowed && provider.data !== 'export') fail('DENIED')
          const id = (call.args as { id?: string })?.id
          const state = await studioRead(s.directory, scope)
          const item = state.assets.find((a) => a.id === id && !a.internal)
          if (!item || state.revision !== scope.base || !current()) fail('CHANGED')
          if ((item.kind === 'data') !== (provider.data === 'export')) fail('DENIED')
          const choice = await dialog.showSaveDialog(win, {
            title: '另存文件（不覆盖已有文件）',
            defaultPath: item.name.replace(/[\\/:]/g, '_'),
            filters: [{ name: item.ext.toUpperCase(), extensions: [item.ext] }],
          })
          if (choice.canceled || !choice.filePath) return { cancelled: true }
          file = choice.filePath
          if (extname(file).toLowerCase() !== '.' + item.ext || fs.existsSync(file))
            return { error: '请使用未占用的 .' + item.ext + ' 文件名。' }
        } else if (Object.hasOwn(policy.confirm, call.method)) {
          const latest = await studioRead(s.directory, scope)
          if (!current() || scope.base !== latest.revision) fail('CHANGED')
          const prompt = policy.confirm[call.method](
            call.args,
            latest,
            mediaAllowed ? profiles() : [],
          )
          if ('error' in prompt) return prompt
          const automatic =
            !scope.forceConfirm &&
            intent === 'project' &&
            scope.approvalVersion === approval.version &&
            !prompt.services?.length &&
            !prompt.batch &&
            ((prompt.automatic === 'preview' && autoPreview(approval.mode)) ||
              (prompt.automatic === 'local' && approval.mode === 'full'))
          if (!automatic) {
            const choice = await dialog.showMessageBox(win, {
              type: 'question',
              message: prompt.message,
              detail: provider.title + ' · ' + s.directory + '\n' + prompt.detail,
              buttons: ['取消', prompt.approve],
              defaultId: 0,
              cancelId: 0,
            })
            if (!current()) fail('CHANGED')
            if (choice.response !== 1) return { cancelled: true }
          }
          batch = prompt.batch?.map((args) => ({ args }))
          const ids = prompt.services
          if (ids?.length) {
            if (!mediaAllowed) fail('DENIED')
            const bridge = await productionLink(win, ids, async (child) => {
              if (!current()) return false
              const state = await studioRead(s.directory, scope)
              const job = state.jobs.find((j) => j.command === call.command)
              return (
                !!job &&
                !!current() &&
                scope.base === state.revision &&
                ['queued', 'running', 'checking'].includes(job.phase) &&
                (!child ||
                  state.jobs.some(
                    (j) => j.parent === job.id && j.id === child && j.phase === 'running',
                  ))
              )
            })
            try {
              if (!current()) fail('CHANGED')
              const result = await studioCall(s, scope, call, undefined, bridge.connection)
              if (!result.job) bridge.stop()
              return current() ? result : { error: errors.CHANGED }
            } catch (e) {
              bridge.stop()
              throw e
            }
          }
        }
        if (batch) {
          let last: StudioResponse = {}
          for (const [index, { args, file }] of batch.entries()) {
            if (!current()) fail('CHANGED')
            const part = {
              ...call,
              args,
              command: batch.length === 1 ? call.command : call.command + '-' + index,
            }
            try {
              last = await studioCall(s, scope, part, file)
            } catch (error) {
              const code = codeOf(error)
              last = { error: code === 'CONFLICT' ? studioConflict : errors[code] }
            }
            if (!current()) fail('CHANGED')
            if (last.error || !last.job)
              return {
                error:
                  '已提交 ' +
                  index +
                  ' / ' +
                  batch.length +
                  ' 项。' +
                  (last.error ?? '请在任务中核对。'),
              }
          }
          return last
        }
        if (!current()) fail('CHANGED')
        const response = await studioCall(s, scope, call, file)
        if (!current()) fail('CHANGED')
        if (
          intent === 'candidate' &&
          approval.mode === 'full' &&
          scope.approvalVersion === approval.version &&
          response.job &&
          !response.replayed
        )
          candidate = {
            job: response.job,
            version: approval.version,
            base: scope.base,
            generation: scope.generation,
            projectId: scope.projectId,
          }
        return response
      } catch (error) {
        const code = codeOf(error)
        return { error: code === 'CONFLICT' ? studioConflict : errors[code] }
      }
    },
  )
  return revoke
}
