import assert from 'node:assert/strict'
import captions from './captions.ts'

const input = JSON.parse(captions.example)
input.cues.forEach(Object.freeze)
Object.freeze(input.cues)
Object.freeze(input)
assert.equal(captions.valid(input), true)
const expected = [['b', 'a', 2], ['b', 'c', 2]]
assert.deepEqual(JSON.parse(await captions.run(input)), expected)
assert.equal(captions.verify(input, JSON.stringify(expected, null, 2)), true)
for (const wrong of ['[["b","a",3],["b","c",2]]', '[["b","a",2]]', '[]', 'x', 'null',
  JSON.stringify(expected.toReversed()), JSON.stringify([...expected, ['a','c',0]])]) {
  assert.equal(captions.verify(input, wrong), false)
}

const cue = {id:'xy', start:0, end:86400000}
const one = {cues:[cue]}
assert.equal(await captions.run(one), '[]')
const many = {cues:Array.from({length:24}, (_,i) => ({...cue, id:String.fromCharCode(97+i)}))}
const pairs = JSON.parse(await captions.run(many))
assert.equal(pairs.length, 276)
assert.deepEqual(pairs.at(-1), ['w','x',86400000])
const nested = {cues:[cue, ...input.cues]}
assert.deepEqual(JSON.parse(await captions.run(nested)), [['xy','b',4], ['xy','a',7], ['xy','c',4], ...expected])
for (const invalid of [null, [], {}, {cues:null}, {...one, extra:1}, {cues:[]}, {cues:[...many.cues, cue]},
  {cues:[cue, cue]}, ...[null, {}, {...cue, extra:1}, {...cue, start:-1}, {...cue, start:1.1},
    {...cue, end:0}, {...cue, start:2, end:1}, {...cue, end:86400001}, {...cue, start:'0'},
    ...['', 'A', 'a1', 'a\n', '中', [], 1].map(id => ({...cue,id}))].map(x => ({cues:[x]}))]) {
  assert.equal(captions.valid(invalid), false)
  assert.equal(captions.verify(invalid,'[]'), false)
  await assert.rejects(captions.run(invalid))
}
