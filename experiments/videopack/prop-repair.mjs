// A second isolated hypothesis, not an additional production permission.
// Only the six-shot fixture may be copied. One mutable field, one attempt.
import { perform, staging } from '../../src/core/packs/videopack/performance.ts'
import { hash } from '../../src/core/packs/videopack/model.ts'
import { bindMedia } from '../../dist/shared/video.js'
import { z } from 'zod'
import { join, resolve } from 'node:path'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { control } from './control.mjs'

const boat = process.argv.includes('--boat')
const index = boat ? 3 : 0
const root = mkdtempSync('/tmp/prop-repair-')
console.log(root)
const dir = join(root, 'cut')
cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (f) => !f.endsWith('.taichu.lock'),
})
let expected
await control(dir, async ({ read, task, call }) => {
  const state = await read()
  const prod = state.jobs.find((j) => j.method === 'produce' && j.output?.audits?.length)
  const p = state.project,
    e = p.episodes[0]
  assert.equal(e.name, boat ? '最后一班渡船' : '迟到的合照')
  assert.deepEqual(prod.output.candidate, p)
  const s = e.shots[index]
  assert(!s.locked && e.shots.length === 6 && s.frames === 125)
  const old = staging.parse(
    state.jobs.find((j) => j.method === 'animate' && j.media === s.media).output,
  )
  assert.equal(old.actors.length, 1)
  const facts = {
    target: s.action,
    seen: prod.output.audits[0].samples[index].observed,
    scene: old,
  }
  const port = Number(process.env.TAICHU_PI_PORT)
  assert(Number.isInteger(port) && port > 1023 && port <= 65535)
  const body = {
    model: 'default_model',
    temperature: 0,
    max_tokens: 150,
    messages: [
      {
        role: 'system',
        content: process.argv.includes('--target')
          ? '根据 target 设计修正后的镜头参数。seen 和 scene 是旧画面，仅供比较。输出的是目标值，不是观察到的现值。只返回 JSON {"boat":true或false,"reason":"引用目标，说明与现值有何差别"}。boat 表示该人物应当在船上。'
          : boat
            ? '对照动作目标、观察和参数。只决定此人是否在船上。仅返回 JSON {"boat":true或false,"reason":"证据"}。'
            : '仅核对手持道具。根据目标、实际观察和原始参数决定是否改一个字段。如果不一致，选用最匹配目标的道具。不要做其他修改。仅输出 JSON {"prop":"photo|letter|book|none|keep","reason":"观察依据"}。',
      },
      { role: 'user', content: JSON.stringify(facts) },
    ],
  }
  const res = await fetch('http://127.0.0.1:' + port + '/v1/chat/completions', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
  })
  const reply = await res.json()
  writeFileSync(join(root, 'decision.json'), JSON.stringify({ body, reply }, null, 2))
  const choice = boat
    ? z
        .strictObject({ boat: z.boolean(), reason: z.string().min(1) })
        .parse(JSON.parse(reply.choices[0].message.content))
    : z
        .strictObject({
          prop: z.enum(['photo', 'letter', 'book', 'none', 'keep']),
          reason: z.string().min(1),
        })
        .parse(JSON.parse(reply.choices[0].message.content))
  console.log(choice)
  if (
    boat ? choice.boat === old.boat : choice.prop === 'keep' || choice.prop === old.actors[0].prop
  )
    throw Error('no change')
  const scene = structuredClone(old)
  if (boat) scene.boat = choice.boat
  else scene.actors[0].prop = choice.prop
  const seed = parseInt(hash([s.note.scene, p.style]).slice(0, 8), 16)
  const clip = join(root, 'clip.mp4')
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
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '15',
      clip,
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = once(ff, 'close')
  for (let n = 0; n < s.frames; n++) {
    const c = perform(p, scene, n, s.frames, seed)
    if (n === 0) writeFileSync(join(root, 'frame.png'), c.toBuffer('image/png'))
    if (!ff.stdin.write(c.data())) await once(ff.stdin, 'drain')
  }
  ff.stdin.end()
  assert.equal((await done)[0], 0)
  const still = await task('import', undefined, join(root, 'frame.png'))
  const video = await task('import', undefined, clip)
  const next = await read()
  assert.deepEqual(next.project, p)
  expected = structuredClone(p)
  const shot = expected.episodes[0].shots[index]
  Object.assign(
    shot,
    bindMedia(
      next.assets.find((a) => a.id === video.media),
      shot,
    ),
  )
  delete shot.take
  shot.reference = shot.note.referenceVersion = still.media
  await call('save', expected, undefined, undefined, state.revision)
  const result = await task('render', {
    episode: e.id,
    draft: false,
    burn: true,
    fit: 'cover',
    review: true,
  })
  await call('deliver', { id: result.media }, join(root, 'film.mp4'))
  if (result.sidecar) await call('deliver', { id: result.sidecar }, join(root, 'film.srt'))
  writeFileSync(join(root, 'state.json'), JSON.stringify(await read(), null, 2))
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, expected))
console.log('cold open OK')
