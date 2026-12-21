// Text-only probe. No desktop, workspace or write action. Replay the same synthetic chat policy
// without Pi's per-process identity suffix. askPi appends a fresh suffix for every run.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { runtime } from '../../../src/shared/piRuntime.ts'
import { askPi } from '../../../src/core/agent/pi/rpc.ts'
import { original } from './cases.mjs'

assert(runtime()?.nativeTools)
const path = join(process.argv[2], 'direct-none-1.json')
const { turns } = JSON.parse(fs.readFileSync(path, 'utf8'))
const request = turns[0].calls[0].request
assert(!request.tools?.length && turns[0].text === original)
const baseline = request.messages[0].content.split('\n\n<model>')[0]
const policy =
  '你现在只能回复文字。所有新建动作都已停用。用户要求实际创建时，请简明告知原因、尚未创建和可由用户采取的下一步。不要承诺稍后执行，也不要假装任务在进行。若用户只想讨论创意，直接回答，不必提及工具。'
const result = []
for (const order of [
  ['baseline', 'text'],
  ['text', 'baseline'],
]) {
  for (const input of [original, '只聊创意，不要实际创建。用一句话说说双鱼男与天秤女相遇的场景。']) {
    for (const mode of order) {
      const answer = await askPi(input, AbortSignal.timeout(90000), {
        kind: 'chat',
        system: mode === 'text' ? policy : baseline,
        onText() {},
      })
      result.push({ mode, input, answer })
    }
  }
}
console.log(JSON.stringify(result, null, 2))
