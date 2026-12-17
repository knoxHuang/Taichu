import { names, data, turns } from './sample.mjs'
import { station } from './station.mjs'
const art = Array.from({ length: 12 }, (_, i) => station(i))
const q = new URLSearchParams(location.search)
export const picture = (id) => art[Number(id.slice(1)) % 12]
const catalog = names.map((name, i) => {
  const doc = data(i)
  doc.aspect = q.get('aspect') === 'wide' ? '16:9' : '9:16'
  for (const ep of doc.episodes) ep.shots.forEach((s, n) => (s.media = 'f' + n))
  const assets = art.map((_, n) => ({
    kind: 'image',
    id: 'f' + n,
    ext: 'svg',
    bytes: 46560,
    name: doc.episodes[1].shots[n].title + '.svg',
    origin: '示例分镜',
  }))
  const provider = {
    kind: 'studio',
    id: 'videopack',
    version: 1,
    action: 'video',
    generation: 'g' + i,
    enabled: true,
    ready: true,
    saved: true,
    title: '短剧制作',
    sequence: 0,
    description: '编写剧本、编排镜头、生成候选和导出成片。',
    requires: [],
  }
  return {
    directory: '/演示/' + name,
    workspaceId: 's' + i,
    epoch: 'session' + i,
    history: [],
    goal: { text: '' },
    revision: 0,
    turns: turns(i),
    studios: [provider],
    extensions: [],
    studio: { revision: 1, sequence: 1, project: doc, assets, jobs: [] },
    past: [],
    future: [],
  }
})
let active = catalog[0],
  send = () => {}
let first = true
export function startPosition() {
  if (!first || q.get('start') === 'home') return {}
  first = false
  const ep = active.studio.project.episodes[1]
  return { episode: ep.id, shot: ep.shots[2].id }
}
function notify() {
  const { studio, past, future, ...snapshot } = active
  send(
    structuredClone({
      snapshot,
      recent: catalog.map(({ directory, workspaceId }) => ({ directory, workspaceId })),
      online: true,
      archives: [],
      models: { entries: [] },
      notice: '',
    }),
  )
}
const unavailable = '离线导航原型不执行此操作。'
const refuse = async () => ({ error: unavailable })
function changed(w) {
  w.studios[0].sequence++
  w.studio.sequence++
  if (w === active) notify()
}
export const desktop = {
  listen(fn) {
    send = fn
    return () => {
      send = () => {}
    }
  },
  async refresh() {
    notify()
  },
  dirty() {},
  async choose(dest) {
    const next = catalog.find(
      (x) => x.workspaceId === dest?.workspaceId && x.directory === dest.directory,
    )
    if (!next) {
      window.alert('演示只提供「留灯」和「一滴」两个工作区。')
      return
    }
    active = next
    notify()
    return dest
  },
  async studio(scope, op) {
    const w = active,
      p = w.studios[0],
      st = w.studio
    if (
      scope.workspaceId !== w.workspaceId ||
      scope.epoch !== w.epoch ||
      scope.generation !== p.generation ||
      !p.ready
    )
      return { error: '工作区已切换' }
    if (!op)
      return {
        state: structuredClone({
          ...st,
          canUndo: !!w.past.length,
          canRedo: !!w.future.length,
          services: { generation: '离线模拟' },
        }),
      }
    if (op.method === 'save') {
      w.past.push(st.project)
      w.future = []
      st.project = structuredClone(op.args)
      st.revision++
    } else if (op.method === 'undo' && w.past.length) {
      w.future.push(st.project)
      st.project = w.past.pop()
      st.revision++
    } else if (op.method === 'redo' && w.future.length) {
      w.past.push(st.project)
      st.project = w.future.pop()
      st.revision++
    } else if (op.method === 'generate') {
      const job = {
        id: crypto.randomUUID(),
        method: 'generate',
        label: '模拟镜头候选',
        created: Date.now(),
        phase: 'running',
        target: op.args[0].shot,
        provider: '离线模拟',
        progress: 0,
        detail: '正在模拟生成，不连接外部服务。',
      }
      st.jobs.unshift(job)
      changed(w)
      const clock = setInterval(() => {
        if (job.phase !== 'running') {
          clearInterval(clock)
          return
        }
        job.progress += 10
        if (job.progress === 100) {
          clearInterval(clock)
          job.phase = 'ready'
          job.detail = '模拟完成，未采纳。'
          job.ended = Date.now()
        }
        changed(w)
      }, 1000)
      return { job: job.id }
    } else if (op.method === 'cancel') {
      const job = st.jobs.find((j) => j.id === op.args.id)
      if (job) job.phase = 'cancelled'
    } else return refuse()
    changed(w)
    return {}
  },
  async extension(op) {
    if (['enable', 'disable'].includes(op.op)) {
      const v = active.studios[0]
      v.ready = v.enabled = op.op === 'enable'
      v.generation = crypto.randomUUID()
      notify()
      return {}
    }
    return refuse()
  },
  save: refuse,
  model: refuse,
  chat: refuse,
  changeThread: refuse,
}
window.taichu = desktop
