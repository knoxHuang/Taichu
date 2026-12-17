// Independent, media-first story. Authored videos carry location sound and eight head frames.
import { join, resolve } from 'node:path'
import { control } from './control.mjs'
import { project, shot, uid, voiceOptions } from '../../dist/shared/video.js'
import assert from 'node:assert/strict'

const [directory, source, mode = 'film'] = process.argv.slice(2)
const root = resolve(source)
const story = [
  [
    '气象站',
    100,
    '远景',
    '缓慢靠近',
    '红色荒原上，青绿色气象机器人望向干涸的育苗盘。',
    '七号，今天下雨了吗？',
    0,
    9,
  ],
  ['雨量', 100, '微距', '缓慢推进', '铜管末端的水珠不断增大。', '下了，一滴。', 1, 20],
  ['降落', 100, '特写', '跟随下降', '水珠落下，溅起水花。泥土吸收了水。', '一滴，够吗？', 0, 45],
  [
    '春天',
    150,
    '中近景',
    '缓慢拉远',
    '一株嫩芽钻出泥土，叶片舒展。七号眯起眼睛。',
    '够了。春天到了。',
    1,
    40,
  ],
]
await control(directory, async ({ read, call, task }) => {
  const initial = await read()
  const soundOnly = mode === 'voice'
  const p = initial.project ?? project('一滴')
  const e = p.episodes[0]
  const imported = []
  if (!soundOnly) {
    for (let i = 1; i <= 4; i++) {
      const j = await task('import', undefined, join(root, '0' + i + '.mp4'))
      const file = (await read()).assets.find((a) => a.id === j.media)
      assert(file.hasAudio)
      assert.equal(file.frames, story[i - 1][1] + 8)
      imported.push(j.media)
    }
  }
  if (!initial.project) {
    p.idea = '外星荒原上，气象站等来了一场只有一滴水的雨。'
    p.style = '微缩模型、赤色沙漠、翡翠色烤漆和铜。'
    p.cast = [
      {
        id: uid(),
        name: '站长',
        look: '成年女性，通过无线电询问，只闻其声。',
        voice: process.env.TAICHU_TTS_DIR ? 'qwen:vivian' : voiceOptions[0][0],
      },
      {
        id: uid(),
        name: '七号',
        look: '青绿色烤漆仪器，三只脚，铜管出水口，圆形发光指示屏。',
        voice: process.env.TAICHU_TTS_DIR ? 'qwen:ryan' : voiceOptions[1][0],
      },
    ]
    p.locations = [
      {
        id: uid(),
        name: '荒原 · 七号气象站',
        description: '带行星环的蓝色天体，红色沙丘，种植盘位于气象仪前方。',
      },
    ]
    e.name = '第 01 集 · 一滴'
    e.script = story
      .map(
        ([title, n, framing, movement, action, line, speaker]) =>
          title +
          '　' +
          framing +
          '　' +
          movement +
          '　' +
          n / 25 +
          '秒\n' +
          action +
          '\n' +
          p.cast[speaker].name +
          '「' +
          line +
          '」',
      )
      .join('\n\n')
    e.shots = story.map(([title, frames, framing, movement, action, line, speaker, delay], i) => ({
      ...shot(i + 1),
      title,
      frames,
      framing,
      movement,
      action,
      line,
      delay,
      speaker: p.cast[speaker].id,
      cast: [p.cast[1].id],
      location: p.locations[0].id,
      originalGain: 90,
      delivery:
        speaker === 0
          ? '成年女声，普通话，克制而好奇地发问。自然，清楚。'
          : '男声，普通话，轻快而干净的音色，清楚而温柔，略有惊喜。',
    }))
    p.captions.size = 54
    p.captions.bottom = 11
    for (const [name, role, gain] of [
      ['低空风', 'fx', 41],
      ['新芽', 'music', 52],
    ]) {
      const a = await task('import', undefined, join(root, name + '.wav'))
      e.sounds.push({
        id: uid(),
        role,
        gain,
        asset: a.media,
        frames: 450,
        offset: 0,
        trim: 0,
        loop: false,
        fade: 4,
      })
    }
    await call('save', p)
  } else assert(p.name === '一滴' && e.shots.length === 4 && !e.shots.some((x) => x.media))
  for (const [i, s] of e.shots.entries()) {
    if (!s.voice) {
      const j = await task('speech', { episode: e.id, shot: s.id })
      const asset = (await read()).assets.find((a) => a.id === j.media)
      console.log('line', i + 1, asset.duration, 'available', (s.frames - s.delay) / 25)
      s.voice = j.media
      s.recording = j.id
    }
    if (!soundOnly) {
      s.media = imported[i]
      s.trim = 8
    }
  }
  await call('save', p)
  assert.deepEqual((await read()).project, p)
  const rough = await task('render', { episode: e.id, draft: true, fit: 'cover', burn: true })
  console.log(rough.output)
  assert.equal(rough.output.frames, 450)
})
