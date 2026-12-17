// Independent scene labels are sealed before running the production observer.
import { perform } from '../../../src/core/packs/videopack/performance.ts'
import { observeCut, diagnose } from '../../../src/core/packs/videopack/review.ts'
import { project, shot } from '../../../src/shared/video.ts'
import { join } from 'node:path'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const root = process.argv[2]
mkdirSync(root)
const actor = { name: '宁', coat: 'red', hair: 'short', gesture: 'look', prop: 'none' }
const other = { name: '苏', coat: 'blue', hair: 'long', gesture: 'look', prop: 'none' }
const one = (props, place = 'meadow', boat = false) => ({
  place,
  boat,
  light: 'morning',
  actors: [{ ...actor, ...props }],
})
const cases = [
  [
    '衣着',
    '人物穿红色外套',
    '天边云影流动，微风吹动衣角，传达离别的不舍',
    one({}),
    one({ coat: 'blue' }),
    '一人上衣鲜红，深色长裤。',
    '一人上衣深蓝，深色长裤。',
  ],
  [
    '位置',
    '人物站在船上',
    '海风吹动头发，水面映着碎光，镜头逐渐拉远',
    one({ coat: 'white' }, 'pier', true),
    one({ coat: 'white' }, 'pier'),
    '白衣人脚下是水中的小舟，岸边在远处。',
    '白衣人站在木码头，脚下木板与岸边相连。',
  ],
  [
    '持物',
    '人物手里拿着信封',
    '相机推近纸张，观众仿佛能听到纸张的沙沙声',
    one({ prop: 'letter', gesture: 'hold' }, 'station'),
    one({}, 'station'),
    '手举带红色封印的信封。',
    '双手空着，分别垂在身体两侧。',
  ],
  [
    '举手',
    '人物举手示意',
    '手指微微颤抖，缓慢推近面部，带着克制的微笑',
    one({ gesture: 'wave', coat: 'green' }),
    one({ coat: 'green' }),
    '一只手从胸前抬到头顶，掌心向外。',
    '两手始终在腰部以下，未举起。',
  ],
  [
    '人数',
    '画面前景有两个人',
    '两人听见远方的钟声，逆光拉出长长的影子',
    { ...one({}), actors: [actor, other] },
    one({}),
    '红衣人和蓝衣人同时站在前景。',
    '全景从头至尾仅一人，其他地方无遮挡。',
  ],
  [
    '拆信',
    '信封从封好变成打开，信纸露出',
    '指尖轻触纸面，微风吹拂，隐约听见纸页摩擦声',
    one({ gesture: 'open', prop: 'letter' }),
    one({ gesture: 'hold', prop: 'letter' }),
    '开始信封封着，随后上盖翻开，信纸从中露出。',
    '信封始终封着，红色封印没有移动。',
  ],
]
const rows = cases.flatMap(([name, core, extra, good, bad, seen, absent], i) =>
  [0, 1, 2].map((v) => ({
    name,
    id: i + '-' + v,
    core,
    rich: core + '。' + extra + '。',
    scene: v === 1 ? bad : good,
    masked: v === 2,
    oracle: [seen, absent, '主体区域被不透明的灰色遮挡物完全盖住，只能看到边缘景物。'][v],
    expected: ['是', '否', '未知'][v],
  })),
)
const order = [10, 5, 12, 6, 2, 16, 3, 17, 0, 13, 7, 11, 14, 9, 1, 4, 15, 8]
assert.equal(new Set(order).size, 18)
const challenge = process.argv.includes('--challenge')
if (challenge) order.splice(0, 18, 2, 5, 8, 11, 14, 17)
writeFileSync(
  join(root, 'truth.json'),
  JSON.stringify(
    order.map((i) => rows[i]),
    null,
    2,
  ),
)
for (let batch = 0; batch < order.length / 6; batch++) {
  const dir = join(root, 'batch' + batch)
  mkdirSync(dir)
  const p = project('受控测试')
  p.aspect = '16:9'
  const ep = p.episodes[0]
  const file = join(dir, 'film.mp4')
  const ff = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-s',
      '1280x720',
      '-pix_fmt',
      'rgba',
      '-r',
      '25',
      '-i',
      '-',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=48000:cl=stereo',
      '-shortest',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '15',
      '-g',
      '25',
      '-c:a',
      'aac',
      file,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = once(ff, 'close')
  for (const n of order.slice(6 * batch, 6 * batch + 6)) {
    const r = rows[n]
    ep.shots.push({ ...shot(ep.shots.length + 1), frames: 50, action: r.rich })
    for (let k = 0; k < 50; k++) {
      const canvas = perform(p, r.scene, k, 50, 393)
      if (r.masked) {
        const g = canvas.getContext('2d')
        if (challenge) {
          const grad = g.createLinearGradient(50, 0, 1240, 720)
          grad.addColorStop(0, '#443d46')
          grad.addColorStop(1, '#d1c6ba')
          g.fillStyle = grad
        } else g.fillStyle = '#555'
        g.fillRect(50, 0, 1190, 720)
      }
      if (!ff.stdin.write(canvas.data())) await once(ff.stdin, 'drain')
    }
  }
  ff.stdin.end()
  assert.equal((await done)[0], 0)
  writeFileSync(join(dir, 'input.json'), JSON.stringify(p, null, 2))
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex')
  const start = Date.now()
  const report = await observeCut(p, ep, sha).run({
    dir,
    signal: new AbortController().signal,
    source: async () => file,
    read: () => ({ assets: [] }),
    recheck() {},
    progress: console.log,
  })
  const findings = diagnose(ep, report.output)
  writeFileSync(
    join(dir, 'real.json'),
    JSON.stringify({ sha, ms: Date.now() - start, findings, ...report }, null, 2),
  )
  console.log(
    batch,
    report.output.map((x) => x.verdict),
  )
}
