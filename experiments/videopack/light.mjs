// Director's refinements for the original sample. Run once on a copy of the sound storyboard.
import { control } from './control.mjs'
import assert from 'node:assert/strict'
const beats = [
  [
    '街边修表铺，雨夜，门外的绿灯还没有亮。',
    '雨水顺着黑瓦屋檐落下，水洼里荡起细小波纹。窗内她把手里的小钟慢慢放进纸箱。摄影机从街对面拍摄，始终保持远景和屋檐，室内只有台灯亮。',
  ],
  [
    '她听见父亲的旧留言，眼里有泪光。',
    '近距离侧面，女子右手始终握紧墨绿色手机贴着右耳。她安静地听，把视线缓缓垂下，轻轻眨眼，呼气，嘴唇闭合。窗玻璃上的水珠慢慢滑落，细腻的表情，动作幅度极小。',
  ],
  ['旧录音，屏幕上写有爸爸和日期。', '手持手机静止，屏幕清晰可读。背景的铜钟虚化，柔暖散景。'],
  [
    '合上最后一个箱子，轻声告别。',
    '窗外下雨，镜头一直停留在她的背后。她把手掌轻轻压在箱子上，慢慢低下头，肩膀微微下沉。黑色短发，红色发卡，保持背影。桌上的手机始终静止。',
  ],
  [
    '铜开关前，她的手停住。',
    '只拍一根食指和墙面的铜开关。她犹豫片刻，指尖缓缓靠近开关，停在开关旁。窗外雨水不断落下。',
  ],
  [
    '门灯亮起，她抱着箱子走远。',
    '绿灯罩下面的暖灯始终亮着。雨水从屋檐滴落，地面上的金色倒影荡起涟漪。远处背对镜头的女子沿着画面左侧的小巷向远方慢慢走去。摄影机完全静止。',
  ],
]
await control(process.argv[2], async ({ read, call }) => {
  const state = await read()
  const p = state.project,
    e = p.episodes[0]
  assert(
    p.name === '留灯' &&
      e.shots.length === beats.length &&
      !e.shots.some((x) => x.take || x.prompt),
  )
  p.style =
    '细腻的二维手绘电影动画，手绘笔触，沉静的江南雨夜，深青色阴影和琥珀色灯光。连续镜头，保持构图、人物和绘画风格。'
  p.locations[0].description = '江南水巷的老修表铺，木格窗、黄铜钟表和暖色台灯。'
  for (const [i, [action, prompt]] of beats.entries()) {
    const s = e.shots[i]
    Object.assign(s, {
      action,
      prompt,
      movement: ['固定远景', '极缓慢推进', '固定', '背面固定中景', '固定特写', '固定远景'][i],
    })
    if (i === 2 || i === 4) s.cast = []
  }
  await call('save', p)
  const updated = await read()
  assert.deepEqual(updated.project, p)
  assert.equal(state.jobs.length, updated.jobs.length)
  console.log('saved', updated.revision, 'preserved', state.assets.length, 'media')
})
