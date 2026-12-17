import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const events = readFileSync(process.argv[2], 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
const launches = events.filter((e) => e.event === 'launch')
const exits = events.filter((e) => e.event === 'exit')
assert(launches.length > 0)
for (const { core, worker } of launches) {
  assert.equal(exits.filter((e) => e.core === core && e.worker === worker).length, 1)
}
assert(!events.some((e) => e.event.startsWith('tool_') || e.event === 'invalid'))
const phases = new Set(
  events.filter((e) => e.event === 'revoke').map((e) => e.verified?.outcome ?? e.phase),
)
for (const label of ['pending', 'timeout', 'untouched', 'restored', 'superseded'])
  assert(phases.has(label), label)
const draws = events.filter((e) => e.event === 'draw')
assert.equal(new Set(draws.map((e) => e.command)).size, draws.length)
const offline = draws.filter((e) => !launches.some((l) => l.core === e.core))
assert.deepEqual(
  offline.map((e) => e.value),
  [3, 4, 3],
)
for (const id of new Set(offline.map((e) => e.core))) {
  const group = events.filter((e) => e.core === id)
  assert.equal(
    group.filter((e) => e.event === 'grant').length,
    group.filter((e) => e.event === 'draw').length,
  )
}
console.log({
  launches: launches.length,
  exits: exits.length,
  draws: draws.length,
  offline: offline.length,
  phases: [...phases],
})
