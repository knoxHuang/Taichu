// Original three-episode story, no third-party inputs. Select local boards, real
// animation, speech, sound and renders through the reviewed client.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { control } from './control.mjs'
import { project, episode, shot, deliveryRender, storyChecks } from '../../dist/shared/video.js'
const root = mkdtempSync('/tmp/vp-tide-')
console.log(root)
const dir = join(root, 'series')
delete process.env.TAICHU_COMFY_PORT
delete process.env.TAICHU_MCP_CONFIG
process.env.TAICHU_PI_DIR = 'disabled'
const p = project('退潮之前')
p.idea = '林舟留下两封同名的信。小夏读到第一封，等了三年。林舟回来，亲自交出第二封。'
p.style = '海港剪纸'
p.aspect = '16:9'
p.resolution = 720
p.palette = 'daylight'
p.cast = [
  { id: 'xia', name: '小夏', aliases: '夏夏、海鸥', look: '蓝衣扎发', voice: 'Tingting' },
  { id: 'zhou', name: '林舟', aliases: '阿舟', look: '红衣短发', voice: 'Eddy (中文（中国大陆）)' },
]
p.locations = [
  { id: 'pier', name: '旧码头', description: '海边木栈桥' },
  { id: 'station', name: '车站', description: '三年前的站台' },
]
const A = 'letter-a',
  B = 'letter-b'
const script = [
  [
    '等潮',
    [
      [4, '空着的栈桥', 'xia', 'look', '船开了，他没来。'],
      [5, '留下的信', 'xia', 'hold', '栏杆上有封信。', A, '密封', '密封'],
      [6, '约定', 'xia', 'open', '他说，退潮前回来。', A, '密封', '已拆'],
    ],
  ],
  [
    '三年前',
    [
      [1, '最后一班车', 'zhou', 'look', '三年前，我要离开。'],
      [2, '写给小夏', 'zhou', 'hold', '这封信，留给小夏。', A, '密封', '密封'],
      [3, '藏进口袋', 'zhou', 'hold', '另一封，我得亲手给她。', B, '密封', '密封'],
    ],
  ],
  [
    '归来',
    [
      [7, '又一次退潮', 'xia', 'read', '等了三年，又退潮了。', A, '已拆', '已读'],
      [8, '他回来了', 'zhou', 'offer', '小夏，这封信给你。', B, '密封', '交出'],
      [9, '留下', 'xia', 'hold', '信上写着，我不走了。', B, '交出', '已拆'],
    ],
  ],
]
p.episodes = script.map(([name, lines], i) => {
  const e = episode(i + 1)
  e.name = name
  e.script = lines.map((x) => x[4]).join('\n')
  e.shots = lines.map(([storyOrder, title, actor, gesture, line, itemId, enter, leave], k) => {
    const location = i === 1 ? 'station' : 'pier'
    return {
      ...shot(k + 1),
      storyOrder,
      title,
      cast: [actor],
      location,
      speaker: actor,
      line,
      delay: 6,
      action: p.cast.find((c) => c.id === actor).name + ' · ' + title,
      blocking: {
        place: location,
        roles: [
          {
            actor,
            gesture,
            coat: actor === 'xia' ? 'blue' : 'red',
            prop: itemId ? 'letter' : 'none',
          },
        ],
      },
      ...(itemId ? { continuity: [{ item: '信', itemId, enter, leave, reason: '' }] } : {}),
    }
  })
  return e
})
await control(dir, async ({ read, task, call }) => {
  await call('save', p)
  for (const [i, e] of p.episodes.entries()) {
    assert.deepEqual(storyChecks(p, e), [])
    for (const s of e.shots) {
      const frame = await task('sampleBoard', {
        episode: e.id,
        target: s.id,
        kind: 'shot',
        place: s.location,
        palette: p.palette,
        coat: s.cast[0] === 'xia' ? 'blue' : 'red',
        hair: s.cast[0] === 'xia' ? 'tied' : 'short',
        light: ['dusk', 'morning', 'morning'][i],
      })
      s.reference = frame.media
    }
    const cue = await task('cueEffect', {
      episode: e.id,
      shot: e.shots[1].id,
      frame: 12,
      sound: i === 1 ? 'train' : 'paper',
    })
    e.sounds.push({
      id: 'cue-' + i,
      role: 'fx',
      asset: cue.media,
      anchor: e.shots[1].id,
      offset: 0,
      trim: 0,
      frames: 100,
      gain: 42,
      loop: false,
      fade: 0,
    })
  }
  await call('save', p)
  for (const [i, e] of p.episodes.entries()) {
    const before = await read()
    const job = await task('produce', {
      episode: e.id,
      mode: 'auto',
      text: '制作本集的画面和配音',
      work: e.shots.map((s) => ({ shot: s.id, picture: true, voice: true })),
    })
    assert.deepEqual((await read()).project, before.project)
    assert(job.output.final, JSON.stringify(job.output.report))
    await call('adopt', { job: job.id })
    const saved = await read()
    const movie = deliveryRender(saved, saved.project.episodes[i])
    assert.equal(movie.media, job.output.final)
    assert.equal(movie.output.frames, 300)
    for (const s of saved.project.episodes[i].shots) {
      const take = saved.jobs.find((j) => j.id === s.take)
      assert.equal(take.recipe.request.model, 'scene-v6')
      assert.equal(take.media, s.media)
      assert.equal(take.output.actors[0].coat, s.cast[0] === 'xia' ? 'blue' : 'red')
      assert(saved.jobs.find((j) => j.id === s.recording && j.media === s.voice))
    }
    for (const [key, ext] of [
      ['media', 'mp4'],
      ['sidecar', 'srt'],
    ]) {
      const path = join(root, String(i + 1) + '.' + ext)
      await call('deliver', { id: movie[key] }, path)
      assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), movie[key])
    }
    console.log('episode ready', i + 1, movie.media)
  }
})
await control(dir, async ({ read }) => {
  const s = await read()
  for (const e of s.project.episodes) {
    assert(deliveryRender(s, e))
    assert.deepEqual(storyChecks(s.project, e), [])
  }
  console.log('PASS three episodes, nine animated shots, voice, continuity and cold restart')
})
