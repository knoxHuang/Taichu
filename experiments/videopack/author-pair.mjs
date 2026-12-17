// Prepare matching inputs or hide the source of two independently produced cuts.
// Never submit a ballot or infer a human preference.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash, randomInt } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { control } from './control.mjs'

const out = fs.mkdtempSync('/tmp/taichu-author-')
console.log(out)
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const write = (name, text) => fs.writeFileSync(join(out, name), text, { flag: 'wx', mode: 0o600 })
const [source, manual, assisted] = process.argv.slice(2)
if (source === '--blind') {
  const labels = ['甲', '乙']
  if (randomInt(2)) labels.reverse()
  const key = {}
  const review = join(out, '给选片人')
  fs.mkdirSync(review)
  for (const [index, src] of [manual, assisted].entries()) {
    const file = resolve(src)
    const target = join(review, labels[index] + '.mp4')
    const info = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]),
    )
    const v = info.streams.find((s) => s.codec_type === 'video')
    assert(
      v?.width === 1280 && v.height === 720 && v.nb_frames === '300' && v.avg_frame_rate === '25/1',
    )
    assert(info.streams.some((s) => s.codec_type === 'audio'))
    execFileSync('ffmpeg', [
      '-nostdin',
      '-v',
      'error',
      '-n',
      '-i',
      file,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-map_chapters',
      '-1',
      '-c',
      'copy',
      target,
    ])
    const streams = (path) =>
      execFileSync('ffmpeg', [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-i',
        path,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0',
        '-f',
        'streamhash',
        '-hash',
        'sha256',
        '-',
      ]).toString()
    assert.equal(streams(target), streams(file))
    key[labels[index]] = {
      mode: index ? '导演辅助' : '手工',
      original: hash(file),
      review: hash(target),
    }
  }
  write('主持人留存.json', JSON.stringify(key, null, 2))
  write(
    '给选片人/选片记录.csv',
    '\ufeff选片人编号,先看哪版,结论（甲或乙或相当或都退回）,字幕易读性,纸声与对白,保留原意,退回理由,最终选择理由\n',
  )
} else {
  process.env.TAICHU_PI_DIR = 'disabled'
  const project = join(resolve(source), 'series')
  const tasks = ['手工', '导演辅助']
  let baseline
  for (const mode of tasks) {
    const dir = join(out, mode)
    fs.cpSync(project, dir, { recursive: true, filter: (file) => !file.endsWith('.taichu.lock') })
    await control(dir, async ({ read }) => {
      const state = await read()
      assert.equal(state.project.name, '退潮之前')
      assert.equal(state.project.episodes[0].name, '等潮')
      assert.deepEqual(
        state.project.episodes[0].shots.map((s) => s.frames),
        [100, 100, 100],
      )
      if (baseline) assert.deepEqual(state, baseline)
      baseline = state
      for (const a of state.assets)
        assert.equal(hash(join(dir, '.taichu-studios/videopack/media', a.id + '.' + a.ext)), a.sha)
    })
    fs.rmSync(join(dir, '.taichu.lock'), { force: true })
  }
  write(
    '创作简报.txt',
    `《退潮之前》第一集《等潮》 · 两轮改稿

让第一次看的观众看清“他没来”的停顿，再听清第二镜的纸声和对白。只调整第一、二镜的字幕断句、标点与第二镜的纸声音量。保留原意、人物画面、旁白和第三镜。三镜各 4 秒，导出带内嵌字幕的 720p 成片，25 fps。

每位作者使用两份初始工程。编号为奇数的作者先手工后导演辅助，偶数相反。
手工轮用分镜、对白和声音控件。导演辅助轮用本机导演发起修改，允许接管，记录接管理由。两轮都要核对成片，分别记录主动操作、等待、重做和退回。不要打开上一轮的结果对照。
分别在短剧制作中打开对应工作区。需要本机导演时使用已配置的本机直连模型。两个工程都只作测试。
交给主持人两份独立 MP4。主持人移除来源信息后给选片人盲看。先保存独立选择与理由，再揭晓来源。选片不自动采用作品。
`,
  )
  write(
    '创作记录.csv',
    '\ufeff作者编号,轮次,方式,主动操作秒数,等待秒数,重做次数,接管次数,接管理由,退回次数,退回理由,成片文件名\n',
  )
  console.log('identical inputs', baseline.assets.length, 'assets checked per workspace')
}
