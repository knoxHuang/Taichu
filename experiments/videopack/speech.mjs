// E6. Actual speech lengths and subtitle timing. No voice cloning or network.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const root = mkdtempSync('/tmp/taichu-voices-')
console.log(root)
const report = []
const input = [
  ['Eddy (中文（中国大陆）)', '闺女，别等我了，早点关门。', 5],
  ['Tingting', '爸，今天真要关门了。', 5],
  ['Eddy (中文（中国大陆）)', '对了，门口那盏灯，给晚归的人留着。', 5],
  ['Tingting', '你上次说，很快就回来。可是十年过去了，我们家的钟还在走，你却一直没有回来。', 3],
]
for (const rate of [140, 165, 190]) {
  for (const [index, [voice, line, budget]] of input.entries()) {
    const file = join(root, index + '-' + rate + '.aiff')
    execFileSync('say', ['-v', voice, '-r', String(rate), '-o', file, '-f', '-'], { input: line })
    const bytes = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-ar', '48000', '-ac', '1', '-f', 's16le', '-'],
      { maxBuffer: 4096000 },
    )
    const audio = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2)
    const first = audio.findIndex((x) => Math.abs(x) > 300),
      last = audio.findLastIndex((x) => Math.abs(x) > 300)
    assert(first >= 0 && last > first && last < audio.length)
    report.push({
      index,
      line,
      rate,
      voice,
      ms: Math.round(audio.length / 48),
      first: Math.floor(first / 48),
      last: Math.ceil(last / 48),
      over: audio.length > budget * 48000,
    })
  }
}
writeFileSync(join(root, 'speech.json'), JSON.stringify(report, null, 2))
assert(report.filter((r) => r.index === 3).every((r) => r.over))
console.table(report.map(({ line, voice, ...timing }) => timing))
