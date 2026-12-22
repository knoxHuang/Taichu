import { library } from './library.ts'
import { studios } from './studio/host.ts'
import { skillLibrary } from './skills.ts'
import { shortcuts } from './chatContext.ts'
import { headlessHandler } from './toolCatalog.ts'
import { conversations } from './chat.ts'
import { commands } from './commands.ts'
import { execution } from './execution.ts'
import { proposals } from './proposals.ts'
import { randomUUID } from 'node:crypto'
import { runtime } from '../shared/piRuntime.ts'
import { wanPort } from '../shared/wanService.ts'
import { modelSession } from './modelSession.ts'
import { providerHost } from './providers.ts'
import { viewRevocations } from './viewRevocations.ts'
import { recordSuggestion } from './recordSuggestion.ts'
import { publicationWarning, readPublished } from './artifacts.ts'
import type { workspace } from './store.ts'
import {
  protocolVersion,
  fail,
  type ModelRequest,
  type WanRequest,
  type Save,
  type ExtensionRequest,
  type Snapshot,
  type Result,
} from '../shared/protocol.ts'

export function workspaceHost(
  store: ReturnType<typeof workspace>,
  broadcast: (snapshot: Snapshot) => void,
  temporary = false,
  privateRoot?: string,
) {
  let modelGeneration = randomUUID()
  let local: ReturnType<typeof library> | undefined
  const host = providerHost(
    snapshot,
    changed,
    (generation, target) => {
      views.forget(generation, target)
      agent.detach(generation, target)
      if (target) return auth.dropTickets(generation, target)
      auth.revoke(generation)
      projects.revoke(generation)
      tasks.abort(generation)
      suggestions.abort(generation)
    },
    temporary,
    (id, enable) => local?.remember(id, enable),
  )
  const { providers, diagnostics, mount } = host
  const initial = store.snapshot()
  if (privateRoot) {
    try {
      local = library(privateRoot, initial, temporary, host.reserved)
      local.read()
      host.configure(local.disabled(), true)
    } catch {
      local?.close()
      local = undefined
      diagnostics.push('无法打开本机能力包目录。请检查 ~/.taichu/library.sqlite。')
    }
  }
  let observed = local?.read().version
  const sync = privateRoot
    ? setInterval(() => {
        try {
          if (observed !== local?.read().version) {
            observed = local?.read().version
            local?.abort()
            changed()
          }
        } catch {
          /* A changed workspace is rejected by the next request. */
        }
      }, 1000).unref()
    : undefined
  const skills = skillLibrary(initial.directory)
  let catalog = skills.scan()
  const warning = publicationWarning(initial.directory, initial.artifacts)
  if (warning) diagnostics.push(warning)
  const tasks = execution(store, host, snapshot, changed, async (i, p, beforeWrite) => ({
    studio: await projects.dispatch(i, p, beforeWrite),
    snapshot: snapshot(),
  }))
  const projects = studios(
    initial,
    host,
    tasks,
    publishSnapshot,
    () => store.snapshot(),
    () => modelGeneration,
  )

  const auth = commands(snapshot, host, tasks, projects.claimed)
  const views = viewRevocations(host, auth.dropTickets, publishSnapshot)
  const { check } = auth
  let sequence = 0
  function snapshot(): Snapshot {
    const config = runtime()
    const info = config?.agent
    return {
      ...store.snapshot(),
      protocolVersion,
      agent: info,
      chatEnabled: !!info,
      approvalSupported: true,
      steering: info?.name === 'Codex' ? undefined : true,
      shortcuts: shortcuts(!!info, catalog),
      modelGeneration,
      contextUsage: chat.usage.size ? Object.fromEntries(chat.usage) : undefined,
      nativeTools: config?.nativeTools ? true : undefined,
      pi: !!config?.pkg && providers.some((p) => p.kind === 'canvas'),
      sequence,
      catalogRevision: host.revision(),
      library: local?.read(),
      extensions: providers,
      studios: projects.list(),
      diagnostics,
      running: tasks.running(),
      revocations: views.snapshot(),
    }
  }
  function publishSnapshot() {
    sequence++
    broadcast(snapshot())
  }
  function changed() {
    agent.invalidate()
    publishSnapshot()
  }
  const agent = proposals(snapshot, check, store.setTool, changed, views, (id, line) => {
    if (store.recordOutcome(id, line)) publishSnapshot()
  })
  const operations = {
    compute: tasks.compute,
    snapshot,
    check,
    studioTools: projects.tools,
    checkDraft: projects.checkDraft,
    diagnose: projects.diagnose,
  }
  const chat = conversations(store, publishSnapshot, agent, snapshot, skills, operations, temporary ? undefined : {
    catalog: projects.creation,
    async save(intent, check, projectId) {
      check()
      const { ticket } = await auth.handle({ op: 'authorize', intent }, agent)
      if (!ticket) fail('DENIED')
      const result = await auth.handle({ op: 'execute', ticket }, agent, check)
      if (result.studio?.error) fail('ACTION_INPUT')
      if (!result.studio) fail('PROTOCOL')
      const { studio } = await projects.read({
        op: 'studioRead', workspaceId: intent.workspaceId, epoch: initial.epoch, generation: intent.generation, projectId,
      })
      return studio?.state
    },
  })
  const suggestions = recordSuggestion(operations)
  const busy = () => !!local?.busy() || suggestions.busy() || agent.busy() || chat.busy()
  const model = modelSession(snapshot, busy, () => {
    chat.usage.clear()
    modelGeneration = randomUUID()
    publishSnapshot()
  })
  function save(x: Save) {
    if (!auth.canSave(x.id)) fail('ID_MISMATCH')
    return store.save(x)
  }
  async function handle(x: ExtensionRequest | ModelRequest | WanRequest, signal?: AbortSignal): Promise<Result> {
    if (x.op === 'wan') {
      const s = snapshot()
      if (x.workspaceId !== s.workspaceId || x.epoch !== s.epoch) fail('DENIED')
      const next = typeof x.port === 'number' ? wanPort(x.port) : undefined
      if (x.port !== null && next === undefined) fail('INVALID_INPUT')
      if (next === wanPort(process.env.TAICHU_COMFY_PORT)) return { snapshot: s }
      if (projects.working()) fail('BUSY')
      if (next === undefined) delete process.env.TAICHU_COMFY_PORT
      else process.env.TAICHU_COMFY_PORT = String(next)
      projects.servicesChanged()
      return { snapshot: snapshot() }
    }
    if (x.op === 'library') {
      if (x.action?.type === 'publish' && projects.claimed(x.action.command)) fail('ID_MISMATCH')
      if (!local) fail('PACK_STORAGE')
      snapshot()
      const result = await local.handle(
        x,
        snapshot,
        signal ?? AbortSignal.timeout(92000),
        tasks.publishText,
      )
      if (observed !== local.read().version) {
        observed = local.read().version
        if (x.action.type === 'defaults' || x.action.type === 'disableAll')
          host.configure(local.disabled())
        else changed()
      }
      return { libraryResult: result, snapshot: snapshot() }
    }
    if (x.op === 'studioRead') return { ...(await projects.read(x)), snapshot: snapshot() }
    if (x.op === 'viewAck' || x.op === 'cancel') {
      if (x.workspaceId !== snapshot().workspaceId) fail('DENIED')
      if (x.op === 'viewAck') {
        views.acknowledge(x)
        agent.revoked(x)
      } else if (!views.freeze(x)) {
        await auth.handle(x, agent)
      }
      changed()
      return { snapshot: snapshot() }
    }
    if (x.op === 'refreshSkills') {
      if (x.workspaceId !== initial.workspaceId) fail('DENIED')
      const next = skills.scan()
      if (JSON.stringify(next) !== JSON.stringify(catalog)) {
        catalog = next
        publishSnapshot()
      }
      return { snapshot: snapshot() }
    }
    if (x.op === 'resolve') return tasks.resolve(x.intent, { id: x.provider, version: x.version })
    if (x.op === 'model') return model(x)
    if (x.op === 'propose' && suggestions.busy()) fail('BUSY')
    if (x.op === 'toggle') return host.change(x)
    if (x.op === 'suggest') {
      if (busy()) fail('BUSY')
      return suggestions.suggest(x)
    }
    if (x.op === 'readResult') {
      const s = snapshot()
      if (x.workspaceId !== s.workspaceId) fail('DENIED')
      return { snapshot: s, ...readPublished(s, x.id) }
    }
    if (
      x.op === 'propose' ||
      x.op === 'revise' ||
      x.op === 'dismiss' ||
      x.op === 'remember' ||
      x.op === 'feedback' ||
      x.op === 'undone' ||
      x.op === 'forget'
    )
      return agent.handle(x)
    return auth.handle(x, agent)
  }
  return {
    snapshot,
    working: () => tasks.working() || projects.working(),
    save,
    changed,
    handle,
    chat(...args: Parameters<typeof chat.handle>) {
      if (suggestions.busy() && args[0].op === 'chat') fail('CHAT_BUSY')
      return chat.handle(...args)
    },
    tools: headlessHandler(operations),
    changeThread: chat.change,
    mount,
    stop() {
      clearInterval(sync)
      projects.stop()
      views.stop()
      suggestions.abort()
      chat.stop()
      agent.clear()
      tasks.abort()
      local?.close()
    },
  }
}
