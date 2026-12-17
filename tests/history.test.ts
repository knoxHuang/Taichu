import test from 'node:test'
import assert from 'node:assert/strict'
import { chatPrompt } from '../src/core/chatPrompt.ts'

const turn = (id: number) => ({
  id: String(id),
  thread: 'one',
  text: 'question-' + id,
  reply: '😄"\n',
  files: ['old.txt'],
})
const asPair = ({ text, reply }: ReturnType<typeof turn>) => ({ user: text, assistant: reply })
function serialized(turns: ReturnType<typeof turn>[]) {
  const prompt = chatPrompt(turns, 'new', [])
  assert.doesNotMatch(prompt, /old\.txt/)
  return prompt.match(/^本次对话历史：(.+)$/m)?.[1]
}

test('Chat: a single escaped pair at the UTF-16 budget fits, one more unit omits all history', () => {
  const last = turn(0)
  last.reply += 'x'.repeat(8000 - JSON.stringify([asPair(last)]).length)
  assert.equal(serialized([last]), JSON.stringify([asPair(last)]))
  last.reply += 'x'
  assert.equal(chatPrompt([last], 'new', []), 'new')
})

test('Chat: the latest six complete pairs include separators in their budget and never skip a gap', () => {
  const history = Array.from({ length: 8 }, (_, i) => turn(i))
  const expected = (n: number) => JSON.stringify(history.slice(-n).map(asPair))
  assert.equal(serialized(history), expected(6))
  // Exceed the budget in an older pair. Even short pairs before it must be dropped.
  history[5].reply += 'x'.repeat(8000 - expected(3).length)
  assert.equal(serialized(history), expected(3))
  history[5].reply += 'x'
  assert.equal(serialized(history), expected(2))
})
