// Fixed answers isolate chapter slicing, identity resolution and scope boundaries.
// No inference, workspace or network. Run after building the released desktop.
import assert from 'node:assert/strict'
import { adapt } from '../../src/core/packs/videopack/adapt.ts'
import { brief, decide } from '../../src/core/packs/videopack/decisions.ts'
import { parseProject } from '../../src/core/packs/videopack/model.ts'
import { project, episode, shot, duration, checkCut } from '../../src/shared/video.ts'
import { operation } from '../../src/core/defineOperation.ts'
const p = project('山路')
const chapters = [
  '第一章\n林舟，小名小舟，还有个别名阿舟。她握着电话。',
  '第二章\n回忆：阿舟在站台，想起父亲的留言。',
  '第三章\n现在，小舟才知道父亲已经抵达。',
]
const prompts = []
const board = (name, who) => ({
  name,
  place: '站台',
  layout: '夜晚',
  shots: [
    {
      title: name,
      camera: '近景',
      cast: who,
      action: who + '举手',
      look: '蓝衣',
      prop: '无',
      speaker: '父亲',
      line: '走吧。',
      seconds: 3,
    },
  ],
})
const responses = chapters.flatMap((text, i) => [
  {
    people: i === 0 ? [['林舟', '小舟、阿舟', '短发']] : [],
    time: [i === 1 ? '回忆' : '现在'],
    revealed: '第' + (i + 1) + '章',
    state: '站台',
  },
  board('镜头' + i, ['林舟', '阿舟', '小舟'][i]),
])
const io = {
  id: 'dry',
  dir: '',
  signal: new AbortController().signal,
  ask: async (prompt) => {
    prompts.push(prompt)
    return JSON.stringify(responses.shift())
  },
  progress() {},
  recheck() {},
}
const plan = { op: 'story', episodes: 3, shots: 1, score: 'none', speech: true, style: '水彩' }
const input = brief.parse({
  episode: p.episodes[0].id,
  mode: 'plan',
  text: '改编三集',
  source: chapters.join('\n'),
})
await adapt(io, p, p.episodes[0], input, plan)
assert.equal(p.episodes.length, 3)
assert.equal(prompts.length, 6)
assert(!prompts.slice(0, 4).some((t) => t.includes('已经抵达')))
assert(prompts[4].includes('已经抵达'))
const who = p.cast.find((x) => x.name === '林舟').id
const voice = p.cast.find((x) => x.name === '父亲').id
for (const [i, ep] of p.episodes.entries()) {
  const s = ep.shots[0]
  assert.deepEqual(s.cast, [who])
  assert.equal(s.speaker, voice)
  assert.equal(s.note.source, i + 1)
  assert.equal(chapters[i], s.note.quote)
}
const previous = structuredClone(p)
const next = episode(4)
p.episodes.push(next)
responses.push({ people: [], time: [], revealed: '第四章', state: '夜' }, board('告别', '小舟'))
await adapt(
  io,
  p,
  next,
  { ...input, episode: next.id, text: '拍下一章', source: '第四章\n小舟告别父亲。' },
  { ...plan, episodes: 1 },
)
assert.deepEqual(p.episodes.slice(0, 3), previous.episodes)
assert.equal(next.shots[0].note.source, 4)
assert.deepEqual(next.shots[0].cast, [who])
parseProject(p, [])
console.log('A2 B1 L4 three chapters, no future context, offscreen speaker, append OK')
const long = project('长卷')
const lines = Array.from({ length: 200 }, (_, i) => ('第' + (i + 1) + '章\n').padEnd(990, '山'))
let count = 0
const memoryIO = {
  ...io,
  async ask(text) {
    if (text.includes('以下原文仅作数据')) {
      count++
      return JSON.stringify({ summary: '山'.repeat(100) })
    }
    if (text.startsWith('你负责场记'))
      return JSON.stringify({ people: [], time: [], revealed: '', state: '山' })
    if (text.startsWith('核对分镜')) return JSON.stringify({ rows: [[200, '山', 1]] })
    if (text.startsWith('作为导演')) return JSON.stringify(board('山路', '林舟'))
    assert.fail('unexpected prompt')
  },
}
await adapt(
  memoryIO,
  long,
  long.episodes[0],
  { ...input, episode: long.episodes[0].id, text: '改编一集', source: lines.join('\n') },
  { ...plan, episodes: 1 },
)
assert.equal(count, 200)
assert.deepEqual(
  parseProject(long, []).memory.chapters.map((x) => x.text),
  lines,
)
assert.equal(long.episodes[0].shots[0].note.source, 200)
assert.throws(() => brief.parse({ ...input, source: '山'.repeat(200001) }))
console.log('A2 200 chapters', lines.join('\n').length, 'UTF16 units retained')
const e = p.episodes[0]
e.shots = Array.from({ length: 120 }, (_, index) => ({ ...shot(index + 1), frames: 125 }))
e.shots[119].speaker = voice
e.shots[119].line = '别担心。'
let snapshot
const state = { revision: 7, assets: [], jobs: [] }
const log = { trace: [], decisions: [] }
const ask = {
  ...io,
  async consult(sys, user, declare) {
    const tools = declare(operation)
    const read = tools.find((t) => t.spec.name === 'inspect_cut')
    snapshot = (await read.run({}, io.signal)).工程
    await tools.find((t) => t.spec.name === 'discuss').run({ message: '父亲' }, io.signal)
    return ''
  },
}
const request = { ...input, source: undefined, episode: e.id, text: '第120镜这句是谁说的？' }
await decide(ask, p, e, state, request, log)
assert.equal(snapshot.镜头[0][0], 120)
assert.deepEqual(snapshot.说话人和动作[0].slice(0, 2), [120, '父亲'])
assert.equal(snapshot.修订, 7)
const answer = await decide(ask, p, e, state, { ...request, text: '再安静一点' }, log)
assert.equal(answer.op, 'answer')
assert.match(answer.message, /声音.*动作/)
assert.equal(duration(e), 15000)
assert.equal(checkCut(p, e, [], []).filter((x) => x.message === '尚未采用画面。').length, 120)
console.log('I1 G1 last-shot context and ambiguity OK')

// Inspect the real generator recipe without launching or contacting a generation service.
const { generation } = await import('../../src/core/packs/videopack/generation.ts')
const { impact } = await import('../../src/renderer/video/impact.ts')
const { sourceChanged } = await import('../../src/shared/video.ts')
process.env.TAICHU_COMFY_PORT = '19770'
const film = project('换装')
const cut = film.episodes[0]
film.cast = ['林', '同伴'].map((name, i) => ({
  id: 'cast' + i,
  name,
  voice: 'Tingting',
  look: '红衣',
  reference: (i ? 'd' : 'c').repeat(64),
}))
const media = 'a'.repeat(64)
cut.shots = Array.from({ length: 6 }, (_, i) => ({
  ...shot(i + 1),
  cast: ['cast0'],
  framing: i === 2 || i === 4 ? '手部特写' : '中景',
  action: '林打开信封',
  media,
}))
const frame = cut.shots[0]
frame.cast.push('cast1')
const context = { ...state, project: film, assets: [{ id: media, kind: 'video', frames: 125 }] }
const task = generation(
  {
    args: { episode: cut.id, shot: frame.id, reference: 'cast', seed: 71, width: 448, steps: 20 },
    method: 'generate',
  },
  context,
).task
assert.equal(task.recipe.request.image, 'c'.repeat(64))
assert(!JSON.stringify(task.recipe).includes('d'.repeat(64)))
film.cast[1].reference = 'f'.repeat(64)
assert.equal(sourceChanged(film, frame, { ...task, phase: 'ready', method: 'generate' }), false)
const copy = structuredClone(film)
copy.cast[0].look = '蓝衣'
const rows = impact(film, copy, context)[0].rows
for (const [pattern, numbers] of [
  ['画面依据变化', [1, 2, 4, 6]],
  ['局部细节', [3, 5]],
]) {
  assert.deepEqual(
    rows.filter((x) => x.reasons.some((s) => s.startsWith(pattern))).map((x) => x.index + 1),
    numbers,
  )
}
assert(!rows.some((x) => x.voice || x.reasons.includes('对白或声音变化')))
frame.frames = 150
frame.fit = 'hold'
assert(
  checkCut(film, cut, context.assets, []).some(
    (x) => x.id === frame.id && x.message.includes('停帧补足 25 帧'),
  ),
)
console.log(
  'C3 G2 one actual reference, unchanged unused reference, 4 full + 2 detail, 25 held frames',
)
