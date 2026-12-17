import { join, resolve } from 'node:path'
import { control } from './control.mjs'
import { project, shot, voiceOptions, uid } from '../../dist/shared/video.js'
import assert from 'node:assert/strict'
const [directory, raw, destination] = process.argv.slice(2)
const src = resolve(raw)
const rows = [
  ['关店前', 4, '远景', '固定', '修表铺打烊，林把最后一只铜闹钟放入箱中，窗外下雨。', ''],
  [
    '熟悉的声音',
    5,
    '近景',
    '慢推',
    '她把旧手机靠在耳边，垂下眼睛，指尖收紧。',
    '闺女，别等我了，早点关门。',
  ],
  ['时间揭晓', 4, '特写', '固定', '十年前的旧录音。手机显示父亲的名字与录音日期。', ''],
  ['向父亲告别', 6, '中景', '侧后方', '她放下手机，低头将纸箱合上。', '爸，今天真要关门了。'],
  [
    '没说完的话',
    5,
    '特写',
    '缓慢推进',
    '旧录音继续。她的指尖在门边的铜开关前停顿。',
    '对了，门口那盏灯，给晚归的人留着。',
  ],
  ['留灯', 6, '远景', '固定', '门边灯亮。她抱着箱子离开，雨中只剩一圈光。', ''],
]
await control(directory, async ({ read, call, task }) => {
  assert.equal((await read()).revision, 0, 'Use a new project directory')
  const p = project('留灯')
  p.idea =
    '父亲离去十年，老修表铺最后一个雨夜。女儿一边收拾行李一边重听他最后的留言，决定给晚归的人留一盏灯。'
  p.style = '手绘电影感，江南水巷雨夜，冷青色阴影，钨丝灯暖色反光。'
  const e = p.episodes[0]
  e.name = '第 01 集 · 留灯'
  e.script = rows
    .map(
      ([title, sec, framing, movement, action, line], i) =>
        title +
        '　' +
        framing +
        '　' +
        sec +
        '秒\n' +
        action +
        (line ? '\n' + (i === 3 ? '林' : '父亲') + '「' + line + '」' : ''),
    )
    .join('\n\n')
  const ref = []
  for (let n = 1; n <= 6; n++)
    ref.push((await task('import', undefined, join(src, 'stills', '0' + n + '.png'))).media)
  p.cast = [
    {
      id: uid(),
      name: '林',
      look: '31 岁，黑色短发，耳侧红发夹，灰色针织衫，棕色长裤。',
      voice: process.env.TAICHU_TTS_DIR ? 'qwen:serena' : voiceOptions[0][0],
      reference: ref[1],
    },
    {
      id: uid(),
      name: '父亲',
      look: '十年前的语音，语气温厚，只闻其声。',
      voice: process.env.TAICHU_TTS_DIR ? 'qwen:uncle_fu' : voiceOptions[1][0],
    },
  ]
  p.locations = [
    {
      id: uid(),
      name: '夜 · 老修表铺',
      description: '木格窗旁的修表台。窗外下雨，门左侧一盏绿色搪瓷灯。',
      reference: ref[0],
    },
  ]
  e.shots = rows.map(([title, sec, framing, movement, action, line], i) => ({
    ...shot(i + 1),
    title,
    frames: sec * 25,
    framing,
    movement,
    action,
    line,
    cast: [p.cast[0].id],
    location: p.locations[0].id,
    speaker: line ? p.cast[i === 3 ? 0 : 1].id : undefined,
    reference: ref[i],
    media: ref[i],
    rate: 140,
    delay: [0, 13, 0, 25, 6, 0][i],
    originalGain: 0,
  }))
  for (const [name, gain] of [
    ['night', 43],
    ['ticks', 63],
    ['leave-a-light', 47],
  ]) {
    const { media } = await task('import', undefined, join(src, 'score', name + '.wav'))
    e.sounds.push({
      id: uid(),
      asset: media,
      role: name === 'leave-a-light' ? 'music' : 'fx',
      gain,
      offset: 0,
      trim: 0,
      frames: 750,
      loop: false,
      fade: 8,
    })
  }
  await call('save', p)
  for (const i of [1, 3, 4]) {
    const t = await task('speech', { episode: e.id, shot: e.shots[i].id })
    e.shots[i].voice = t.media
    e.shots[i].recording = t.id
  }
  await call('save', p)
  const t = await task('render', {
    episode: e.id,
    draft: true,
    burn: true,
    fit: 'cover',
    review: true,
  })
  assert.equal(t.output.frames, 750)
  if (destination) await call('deliver', { id: t.media }, resolve(destination))
  console.log(t.output)
})
