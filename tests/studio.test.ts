import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash, randomUUID } from 'node:crypto'
import { mediaReader } from '../src/desktop/mediaStream.ts'
import videoPolicy from '../src/desktop/videoPolicy.ts'
import { _electron } from 'playwright-core'
import { videoService } from './fixtures/videoService.ts'
import { fixture } from './support.ts'
import { request } from '../src/shared/client.ts'
import { selection, studioCall, studioRead } from '../src/shared/studioClient.ts'
import { activeJob, type StudioState } from '../src/shared/studio.ts'
import {
  project,
  importedMedia,
  storyChecks,
  soundImpact,
  roleNames,
  handoff,
  currentRender,
  renderReview,
  deliveryRender,
  frameAnchor,
  locateFrame,
  frameThreads,
  episode,
  shot,
  splitShot,
  checkCut,
  cues,
  duration,
  directorMemory,
  shotCriteria,
  type StoryMemory,
  type Project,
} from '../src/shared/video.ts'
import {
  diagnose,
  performers,
  localVision,
  movementFrames,
  observeCut,
  visionModel,
} from '../src/core/packs/videopack/review.ts'
import { assess, permittedChanges } from '../src/core/packs/videopack/acceptance.ts'
import { rememberPeople } from '../src/core/packs/videopack/adapt.ts'
import {
  blockScene,
  applyBlocking,
  applyCorrection,
  declaredHair,
  reviseScene,
  staging,
} from '../src/core/packs/videopack/performance.ts'
import { reviewKeys } from '../src/core/packs/videopack/assessment.ts'
import { impact } from '../src/renderer/video/impact.ts'
import { checkBatch, brief } from '../src/core/packs/videopack/decisions.ts'
import { auditStory, plotReport } from '../src/core/packs/videopack/storyAudit.ts'
import { closeLook, reconcile, measureMix } from '../src/core/packs/videopack/inspection.ts'
import { repairByEvidence, verifiedRepair } from '../src/core/packs/videopack/repair.ts'
import { adapt } from '../src/core/packs/videopack/adapt.ts'
import { director } from '../src/core/packs/videopack/director.ts'
import { scopedTools } from '../src/core/toolCatalog.ts'
import { operation } from '../src/core/defineOperation.ts'
import video from '../src/core/packs/videopack/index.ts'
import { writing } from '../src/core/packs/videopack/writing.ts'
import { parseProject } from '../src/core/packs/videopack/model.ts'

const sha = (path: string) => createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const run = (name: string, args: string[]) =>
  execFileSync(name, args, { maxBuffer: 32 * 1024 * 1024 })
const ff = (...args: string[]) => run('ffmpeg', ['-v', 'error', '-nostdin', '-n', ...args])

async function setup(t: TestContext, port?: string) {
  const f = fixture(t)
  const home = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    if (home) process.env.HOME = home
    else delete process.env.HOME
  })
  f.env.TAICHU_PI_DIR = 'disabled'
  f.env.TAICHU_COMFY_PORT = port ?? ''
  const launch = async () => {
    const host = f.core(f.dir, '', 'dist/core/main.js')
    await host.ready
    return host
  }
  const core = await launch()
  const get = async () => (await request(f.dir, { op: 'open' })).snapshot
  const snapshot = await get()
  let target = selection(snapshot, 'videopack')
  async function reopen() {
    await launch()
    target = selection(await get(), 'videopack')
  }
  const read = () => studioRead(f.dir, target)
  async function act(
    method: string,
    args?: unknown,
    file?: string,
    base?: number,
    command: string = randomUUID(),
  ) {
    const r = await studioCall(
      await get(),
      { ...target, base: base ?? (await read()).revision },
      { method, args, command },
      file,
    )
    if (r.error) throw Error(r.error)
    return r
  }
  async function job(id: string) {
    for (let i = 0; i < 400; i++) {
      const j = (await read()).jobs.find((j) => j.id === id)
      assert(j)
      if (!activeJob(j)) return j
      await wait(50)
    }
    assert.fail('job did not finish')
  }
  async function task(method: string, args?: unknown, file?: string) {
    const row = await job((await act(method, args, file)).job!)
    assert.equal(row.phase, 'ready', row.detail)
    return row
  }
  return { f, core, launch, read, get, act, task, job, target, reopen }
}

test('studio: a version is committed once across a race and restart, undo branches and stale grants do not survive', async (t) => {
  const { f, core, launch, get, read, act, target } = await setup(t)
  const a = project('第一稿'),
    b = project('第二稿')
  const overview = async () =>
    (
      await request(f.dir, {
        op: 'studioRead',
        epoch: target.epoch,
        generation: target.generation,
        workspaceId: target.workspaceId,
        overview: true,
      })
    ).studio
  assert.deepEqual(await overview(), { overview: {} })
  assert.equal((await read()).revision, 0)
  assert.equal(fs.existsSync(join(f.dir, '.taichu-studios')), false)
  await act('save', a, undefined, 0, 'create')
  assert.deepEqual(await overview(), { overview: { title: '第一稿' } })
  const reuseCommand = () =>
    f.rejects('ID_MISMATCH', 'save', f.dir, 'not applied', '--revision', '0', '--id', 'create')
  await reuseCommand()
  const results = await Promise.allSettled([
    act('save', a, undefined, 1, 'edit1'),
    act('save', b, undefined, 1, 'edit2'),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const conflict = results.find((r) => r.status === 'rejected')
  assert.match(String(conflict?.reason), /CONFLICT/)
  const branch = (await read()).project
  await assert.rejects(act('save', b, undefined, 0, 'create'), /ID_MISMATCH/)
  await assert.rejects(
    f.cli('studio', f.dir, 'videopack', '{"method":"undo"}', '--revision', '0', '--id', 'old'),
    (e: { stderr: string }) => {
      const reply = JSON.parse(e.stderr)
      assert.equal(reply.error, 'CONFLICT')
      assert.equal(reply.command, 'old')
      assert.equal(reply.base, 0)
      assert.equal(typeof reply.message, 'string')
      return true
    },
  )
  await act('undo')
  assert.equal((await read()).canRedo, true)
  await act('redo')
  await act('undo')
  await act('save', b)
  assert.equal((await read()).canRedo, false)
  assert.equal((await read()).revision, 6)
  assert.deepEqual(await overview(), { overview: { title: '第二稿' } })
  assert.deepEqual(
    (await read()).versions?.map((v) => [v.id, v.parent, v.current]),
    [
      [3, 1, true],
      [2, 1, false],
      [1, 0, false],
    ],
  )
  assert.deepEqual((await act('version', 2)).preview, branch)
  await assert.rejects(act('version', 999), /INVALID/)
  await assert.rejects(act('version', 1.5), /ACTION_INPUT/)
  assert.equal((await read()).revision, 6)
  assert.equal((await f.cli('call', f.dir, 'video_summary', '{}')).result.revision, 6)
  assert.equal((await f.cli('call', f.dir, 'video_check', '{}')).result.result[0].level, 'error')
  const grant = await request(f.dir, {
    op: 'authorize',
    intent: {
      command: 'stale',
      workspaceId: target.workspaceId,
      target: target.workspaceId,
      generation: target.generation,
      action: 'video',
      input: JSON.stringify({ method: 'undo', command: 'stale', base: 6, epoch: target.epoch }),
      revision: 0,
    },
  })
  await request(f.dir, {
    op: 'toggle',
    workspaceId: target.workspaceId,
    generation: target.generation,
    enable: false,
  })
  await assert.rejects(request(f.dir, { op: 'execute', ticket: grant.ticket! }), /DENIED|DISABLED/)
  await assert.rejects(read(), /DISABLED/)
  core.child.kill()
  await core.exit
  await launch()
  const cold = await get()
  const prior = cold.studios!.find((p) => p.id === 'videopack')!
  assert.equal(prior.enabled, false)
  await request(f.dir, {
    op: 'toggle',
    workspaceId: cold.workspaceId,
    generation: prior.generation,
    enable: true,
  })
  await reuseCommand()
  await assert.rejects(read(), /CHANGED/)
  const s = await get()
  const scope = selection(s, 'videopack')
  assert((await studioCall(s, scope, { method: 'save', args: a, command: 'create' })).replayed)
  assert.deepEqual((await studioRead(f.dir, scope)).project, b)
  assert.equal((await studioRead(f.dir, scope)).revision, 6)
  await f.cli('save', f.dir, 'workspace', '--revision', '0', '--id', 'reserved')
  await assert.rejects(
    studioCall(
      await get(),
      { ...scope, base: 6 },
      { method: 'save', args: b, command: 'reserved' },
    ),
    /ID_MISMATCH/,
  )
})

test('VideoPack: stable shot IDs and frame boundaries preserve cross-shot dialogue, reject bad references and unintentional cuts', () => {
  const p = project('test'),
    e = p.episodes[0],
    s = shot(1)
  s.line = '台词'
  s.delay = 12
  e.shots = [s]
  const edit = episode(2)
  const target = { ...shot(2), media: 'c'.repeat(64), frames: 40 }
  edit.shots = [{ ...shot(1), frames: 40 }, target]
  const anchor = frameAnchor(edit, 57)!
  assert.equal(anchor.offset, 17)
  edit.shots[0].frames += 10
  assert.equal(locateFrame(edit, anchor), 67)
  edit.shots.reverse()
  assert.equal(locateFrame(edit, anchor), 17)
  for (const changed of [{ trim: 1 }, { media: 'd'.repeat(64) }, { frames: 17 }])
    assert.equal(locateFrame({ ...edit, shots: [{ ...target, ...changed }] }, anchor), undefined)
  splitShot(edit, target.id, 23)
  assert.equal(locateFrame(edit, anchor), undefined)
  edit.shots.shift()
  assert.equal(locateFrame(edit, anchor), undefined)
  const series = project('来信')
  const card = { id: 'hero', name: '小夏', aliases: '夏夏、海鸥', look: '', voice: 'Tingting' }
  series.cast = [card]
  assert.deepEqual(roleNames(card), ['小夏', '夏夏', '海鸥'])
  assert.throws(
    () => parseProject({ ...series, cast: [card, { ...card, id: 'extra', name: '海鸥' }] }, []),
    /别名/,
  )
  series.episodes = [1, 2, 3].map(episode)
  const event = (order: number, itemId: string, enter: string, leave: string) => ({
    ...shot(order),
    storyOrder: order,
    continuity: [{ item: '信', itemId, enter, leave, reason: '' }],
  })
  const [one, two, three] = series.episodes
  one.shots = [event(2, 'a', '密封', '已拆')]
  two.shots = [event(1, 'a', '密封', '密封'), event(3, 'b', '密封', '密封')]
  three.shots = [event(4, 'a', '已拆', '已读'), event(5, 'b', '密封', '交出')]
  assert.deepEqual(parseProject(series, []), series)
  assert.deepEqual(
    series.episodes.flatMap((x) => storyChecks(series, x)),
    [],
  )
  const legacy = structuredClone(series)
  for (const ep of legacy.episodes) for (const s of ep.shots) delete s.continuity![0].itemId
  const legacyKey = reviewKeys(legacy)[three.id]
  legacy.episodes[0].shots[0].continuity![0].leave = '交出'
  assert.equal(reviewKeys(legacy)[three.id], legacyKey)
  const boundKey = reviewKeys(series)[three.id]
  one.shots[0].continuity![0].leave = '交出'
  assert.notEqual(reviewKeys(series)[three.id], boundKey)
  assert.deepEqual(
    storyChecks(series, three).map((x) => x.id),
    [three.shots[0].id],
  )
  three.shots[0].continuity![0].reason = '镜外已拆'
  assert.deepEqual(storyChecks(series, three), [])
  const audio = episode(1)
  audio.shots = [1, 2, 3, 4].map(shot)
  const [a, b, c, d] = audio.shots
  const sound = {
    id: 'fx',
    role: 'fx' as const,
    asset: 'f'.repeat(64),
    anchor: c.id,
    offset: 0,
    trim: 0,
    frames: 100,
    gain: 50,
    loop: false,
    fade: 0,
  }
  audio.sounds = [sound]
  const change = (track: typeof sound & { levels?: { shot: string; percent: number }[] }) =>
    [...soundImpact(audio, { ...audio, sounds: [track] }, [])].sort()
  assert.deepEqual(change({ ...sound, gain: 10 }), [c.id])
  assert.deepEqual(change({ ...sound, anchor: a.id }), [a.id, c.id].sort())
  assert.deepEqual(change({ ...sound, levels: [{ shot: b.id, percent: 25 }] }), [])
  audio.sounds = [{ ...sound, anchor: a.id, frames: 400 }]
  assert.deepEqual(
    change({ ...sound, anchor: a.id, frames: 400, levels: [{ shot: b.id, percent: 25 }] }),
    [b.id],
  )
  c.voice = sound.asset
  c.line = '再见。'
  const longer = structuredClone(audio)
  longer.shots[2].voiceGain = 25
  assert.deepEqual(
    [
      ...soundImpact(audio, longer, [
        {
          id: sound.asset,
          sha: sound.asset,
          name: '对白',
          bytes: 2,
          ext: 'wav',
          kind: 'audio',
          origin: 'local',
          created: 0,
          frames: 110,
        },
      ]),
    ],
    [c.id, d.id],
  )
  const next = splitShot(e, s.id, 42)
  assert.equal(e.shots[1].id, next)
  assert.notEqual(next, s.id)
  assert.equal(e.shots[1].trim, 42)
  assert.equal(duration(e), 100)
  assert.deepEqual(cues(e, []), [{ start: 12, end: 100, text: '台词', id: s.id }])
  parseProject(p, [])
  s.continuity = [{ item: '手机', enter: '林右手', leave: '林右手', reason: '' }]
  e.shots[1].continuity = [{ item: '手机', enter: '林左手', leave: '林左手', reason: '' }]
  assert.equal(storyChecks(p, e)[0].id, next)
  e.shots[1].continuity[0].reason = '接起电话后换手'
  assert.deepEqual(storyChecks(p, e), [])
  s.end = '画面右侧'
  e.shots[1].start = '画面左侧'
  e.shots[1].framing = '反打'
  assert(!checkCut(p, e, [], []).some((x) => x.message.includes('连续性')))
  e.shots[1].continuity.push({ ...s.continuity[0] })
  assert.throws(() => parseProject(p, []), /重复登记/)
  e.shots[1].continuity.pop()
  e.shots[1].id = s.id
  assert.throws(() => parseProject(p, []), /重复/)
  e.shots[1].id = next
  e.shots[1].media = 'f'.repeat(64)
  assert.throws(() => parseProject(p, []), /不存在/)
  assert.throws(() => parseProject({ ...p, scriptPath: '../../run' }, []), /参数/)
  s.captionFrames = 100
  assert(checkCut(p, e, [], []).some((i) => i.message.includes('片尾')))
  s.captionFrames = 60
  e.shots[1].line = '冲突'
  assert(checkCut(p, e, [], []).some((i) => i.message.includes('重叠')))
  // A ten-frame gesture strictly between the old start/middle/end samples.
  const pixels = new Uint8Array(51 * 96 * 54)
  assert.deepEqual(movementFrames(pixels, 100), [])
  pixels.fill(255, 8 * 96 * 54, 19 * 96 * 54)
  assert(movementFrames(pixels, 100).some((f) => f >= 108 && f < 119))
})

test('VideoPack: rewriting one field rejects malformed model replies and discards out-of-scope edits', async () => {
  const p = project('新居'),
    e = p.episodes[0],
    s = shot(1)
  e.shots = [s]
  s.line = '要走吗？'
  s.frames = 102
  const call = {
    epoch: 'test',
    command: 'one',
    base: 1,
    method: 'write',
    args: { episode: e.id, shot: s.id, instruction: '语气坚定一点', field: 'line', count: 1 },
  }
  const state = {
    revision: 1,
    project: p,
    assets: [],
    jobs: [],
    canUndo: false,
    canRedo: false,
    sequence: 1,
  }
  const plan = writing(call, state)
  assert('task' in plan)
  const run = (reply: unknown) =>
    plan.task.run({
      id: 'unit',
      dir: '',
      signal: new AbortController().signal,
      source: async () => assert.fail('unexpected media read'),
      put: async () => assert.fail('unexpected media write'),
      ask: async () => JSON.stringify(reply),
      progress: () => {},
      recheck: () => {},
    })
  const response = {
    name: '新居',
    script: '离别',
    shots: [['改了标题', '远景', '手持', '多余动作', '新角色', '出发。', 20]],
  }
  await assert.rejects(run({ ...response, shots: [] }), /0 镜/)
  await assert.rejects(run({ ...response, command: 'write' }), /分镜的返回字段不完整或格式错误/)
  await assert.rejects(run({ ...response, shots: [['坏值']] }), /第 1 镜的返回字段不完整或格式错误/)
  assert.deepEqual((await run(response)).output, {
    name: '新居',
    script: '离别',
    shots: [
      {
        title: '镜头 01',
        framing: '中景',
        movement: '固定',
        action: '',
        speaker: '',
        line: '出发。',
        seconds: 4.08,
      },
    ],
  })
  assert.equal(s.line, '要走吗？')
  s.locked = true
  assert.throws(() => writing(call, state), /解锁/)
})

test(
  'VideoPack: exact video in/out, missing audio, burned captions, SRT and immutable independent exports',
  { timeout: 29000 },
  async (t) => {
    const { f, task, act, read, job } = await setup(t)
    const input = join(f.home, 'source.mp4')
    ff(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=180x320:rate=25:duration=9',
      '-f',
      'lavfi',
      '-i',
      'sine=f=720:sample_rate=48000:duration=9',
      '-vf',
      'geq=lum=if(lt(Y\\,22)\\,if(bitand(N\\,pow(2\\,floor(X/22)))\\,210\\,32)\\,if(lt(X\\,44)*lt(Y\\,64)\\,18+N\\,lum(X\\,Y))):cb=cb(X\\,Y):cr=cr(X\\,Y)',
      '-c:v',
      'libx264',
      '-crf',
      '9',
      '-g',
      '100',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      input,
    )
    const original = sha(input)
    const reader = mediaReader()
    const testFile = join(f.home, 'playback.mp4')
    const content = fs.readFileSync(input)
    fs.copyFileSync(input, testFile)
    const playback = (start = 0, signal = new AbortController().signal) =>
      reader.open(
        testFile,
        'preview',
        original,
        content.length,
        start,
        content.length - 1,
        () => true,
        signal,
      )
    const range = new Response(await playback(25))
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), content.subarray(25))
    const open = await playback()
    const bad = Buffer.from(content)
    bad[25] ^= 1
    fs.writeFileSync(testFile, bad)
    await assert.rejects(open.getReader().read())
    await assert.rejects(playback(), /BAD_OUTPUT/)
    fs.writeFileSync(testFile, content)
    const swapped = await playback()
    fs.renameSync(testFile, testFile + '.before')
    fs.writeFileSync(testFile, bad)
    await assert.rejects(swapped.getReader().read())
    await assert.rejects(playback(), /BAD_OUTPUT/)
    fs.writeFileSync(testFile, content)
    const revoked = await playback()
    reader.revoke(() => false)
    await assert.rejects(revoked.getReader().read())
    const stop = new AbortController()
    const cancelled = await playback(25, stop.signal)
    stop.abort()
    await assert.rejects(cancelled.getReader().read())
    reader.invalidate()
    assert.deepEqual(Buffer.from(await new Response(await playback()).arrayBuffer()), content)
    const file = await task('import', undefined, input)
    assert.equal(file.media, original)
    const p = project('媒体读回'),
      e = p.episodes[0]
    const clip = {
      ...shot(1),
      trim: 50,
      frames: 125,
      media: file.media,
      caption: '夜雨',
      delay: 25,
      captionFrames: 50,
    }
    e.shots = [clip]
    await act('save', p)
    const settings = { episode: e.id, draft: true, fit: 'cover', burn: true }
    const a = await task('render', settings)
    const point = { render: a.id, episode: e.id, frame: 124, status: '待改', text: '片尾提前一帧' }
    const marked = await task('markFrame', point)
    assert.deepEqual(marked.output, {
      ...point,
      shot: clip.id,
      media: a.media,
      key: (await read()).reviewKeys?.[e.id],
      anchor: {
        shot: clip.id,
        frame: 124,
        offset: 124,
        source: original,
        trim: 50,
        fit: 'cut',
        length: 125,
      },
    })
    assert(currentRender(await read(), e, a))
    await assert.rejects(act('markFrame', { ...point, frame: 125 }))
    await assert.rejects(act('markFrame', { ...point, text: '' }))
    assert.equal((await read()).revision, 1)
    assert(!currentRender({ ...(await read()), revision: 2, versions: [] }, e, a))
    const publish = (id: string, path: string) => act('deliver', { id }, join(f.home, path))
    await publish(a.media!, 'first.mp4')
    await publish(a.sidecar!, 'subs.srt')
    assert.equal(
      fs.readFileSync(join(f.home, 'subs.srt'), 'utf8'),
      '1\n00:00:01,000 --> 00:00:03,000\n夜雨\n\n',
    )
    await assert.rejects(publish(a.media!, 'first.mp4'), /EXISTS/)
    const first = join(f.home, 'first.mp4')
    assert.equal(sha(first), a.media)
    const dest = join(f.home, 'verified.mp4')
    const again = () => act('deliver', { id: a.media }, dest, 1, 'durable-export')
    await again()
    assert((await again()).replayed)
    fs.renameSync(dest, join(f.home, 'moved.mp4'))
    await assert.rejects(again(), /移动或内容不符/)
    assert.equal(fs.existsSync(dest), false)
    const wrong = Buffer.alloc(fs.statSync(first).size)
    fs.writeFileSync(dest, wrong)
    await assert.rejects(again(), /移动或内容不符/)
    assert.deepEqual(fs.readFileSync(dest), wrong)
    const frames = ff(
      '-i',
      first,
      '-an',
      '-vf',
      'crop=4:4:12:110,extractplanes=y',
      '-f',
      'rawvideo',
      '-',
    )
    assert.equal(frames.length, 125 * 16)
    const markers = ff(
      '-i',
      first,
      '-an',
      '-vf',
      'crop=528:2:0:30,extractplanes=y',
      '-f',
      'rawvideo',
      '-',
    )
    for (let i = 0; i < 125; i++) {
      let number = 0
      for (let bit = 0; bit < 8; bit++)
        if (markers[i * 1056 + bit * 66 + 33] > 120) number += 2 ** bit
      assert.equal(number, 50 + i, 'decoded marker at ' + i)
      assert(Math.abs(frames[i * 16] - 68 - i) < 4, 'luma drift ' + i)
    }
    const pcm = ff('-i', first, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-')
    assert(Math.abs(pcm.length / 2 - 240000) <= 1024)
    assert(pcm.some((n) => n !== 0))
    const b = await task('render', { ...settings, burn: false })
    await publish(b.media!, 'second.mp4')
    const second = join(f.home, 'second.mp4')
    assert.notEqual(a.media, b.media)
    assert.equal(sha(first), a.media)
    assert.equal(sha(second), b.media)
    assert.equal(sha(input), original)
    const region = (file: string) =>
      ff(
        '-ss',
        '2',
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        'crop=240:120:150:780,format=gray',
        '-f',
        'rawvideo',
        '-',
      )
    const clean = region(second)
    assert(region(first).filter((b, i) => Math.abs(b - clean[i]) > 32).length > 30)
    const state = await read()
    assert.equal((state.project as Project).episodes[0].shots[0].media, file.media)
    const path = join(f.dir, '.taichu-studios/videopack/media', original + '.mp4')
    fs.chmodSync(path, 0o600)
    fs.writeFileSync(path, Buffer.alloc(fs.statSync(path).size))
    const broken = await jobAfterTamper()
    async function jobAfterTamper() {
      const { job } = await act('render', settings)
      for (let i = 0; i < 80; i++) {
        const r = (await read()).jobs.find((j) => j.id === job)!
        if (!activeJob(r)) return r
        await wait(50)
      }
      assert.fail('missing failure')
    }
    assert.equal(broken.phase, 'failed')
    assert.equal(broken.media, undefined)
    const damaged = sha(path)
    const restore = { restore: original }
    const mismatch = await job((await act('import', restore, second)).job!)
    assert.equal(mismatch.phase, 'failed')
    assert.match(mismatch.detail ?? '', /摘要/)
    assert.equal(sha(path), damaged)
    const restored = await task('import', restore, input)
    assert.equal(restored.media, original)
    assert.equal(sha(path), original)
    assert.equal(sha(input), original)
    const backup = join(f.dir, '.taichu-studios/videopack/damaged')
    assert.equal(sha(join(backup, fs.readdirSync(backup)[0])), damaged)
    assert.deepEqual((await read()).project, state.project)
    const rerender = await task('render', settings)
    assert.equal(rerender.media, a.media)
    assert.equal((rerender.output as { reusedVideo: string }).reusedVideo, a.media)
    assert.equal((b.output as { reusedVideo?: string }).reusedVideo, undefined)
    p.aspect = '16:9'
    p.resolution = 720
    p.fit = 'contain'
    await act('save', p)
    const wide = await task('render', { ...settings, draft: false, fit: 'contain', burn: false })
    assert(wide.sidecar)
    assert.equal(wide.sidecar, a.sidecar)
    await publish(wide.media!, 'wide.mp4')
    const info = JSON.parse(
      run('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,nb_frames',
        '-of',
        'json',
        join(f.home, 'wide.mp4'),
      ]).toString(),
    )
    assert.deepEqual(info.streams, [{ width: 1280, height: 720, nb_frames: '125' }])
    const bars = ff(
      '-i',
      join(f.home, 'wide.mp4'),
      '-frames:v',
      '1',
      '-vf',
      'scale=32:18,format=gray',
      '-f',
      'rawvideo',
      '-',
    )
    assert.equal(bars[0], 0)
    assert(bars.some((x) => x > 70))
    // A change to output options can leave the project basis unchanged.
    assert.equal(renderReview(await read(), e, wide).eligible, false)
    const final = await task('render', { ...settings, draft: false, fit: 'contain' })
    const saved = await read()
    assert.equal(deliveryRender(saved, e)?.id, final.id)
    const pick = { episode: e.id, render: final.id, subtitles: true }
    for (const invalid of [
      [{ ...pick, render: a.id }],
      [pick, pick],
      [{ ...pick, episode: 'foreign' }],
    ])
      await assert.rejects(act('deliveryPlan', invalid))
    const group = (await act('deliveryPlan', [pick])).delivery![0]
    assert.deepEqual(
      group.files.map((x) => x.id),
      [final.media, final.sidecar],
    )
    assert.deepEqual((group.evidence as { cues: number[][] }).cues, [[25, 75]])
    assert.match(group.detail, /待改意见 1 条/)
    const selectedFile = group.files[1]
    const targetFile = join(f.home, selectedFile.name)
    const changedGroup = structuredClone(group)
    changedGroup.files[1].id = wide.media!
    await assert.rejects(
      act('deliver', { group: changedGroup, id: wide.media }, targetFile),
      /BAD_OUTPUT/,
    )
    const item = { group, id: selectedFile.id }
    const checkItem = () => act('checkDelivery', item, targetFile, saved.revision, 'paired')
    assert((await checkItem()).missing)
    assert(!fs.existsSync(targetFile))
    await act('deliver', item, targetFile, saved.revision, 'paired')
    assert((await checkItem()).replayed)
    assert.equal(sha(targetFile), final.sidecar)
    assert.equal((await read()).sequence, saved.sequence)
    const check = await f.cli('call', f.dir, 'video_check', '{}')
    assert.equal(check.outcome, 'read')
    assert.equal(check.result.openNotes, 1)
    assert.match(JSON.stringify(check.result.result), /待人工复审/)
    assert.match(JSON.stringify(check.result.result), /逐帧意见未处理/)
    const vote = { episode: e.id, render: final.id, reason: '核对过字幕位置', previous: null }
    await assert.rejects(act('reviewCut', { ...vote, render: wide.id }), /规格/)
    await assert.rejects(act('reviewCut', { ...vote, passed: true }), /参数/)
    const record = () => act('reviewCut', vote, undefined, saved.revision, 'cut-review')
    const reviewed = await record()
    assert.equal((await record()).job, reviewed.job)
    assert.equal((await read()).revision, saved.revision)
    assert.equal((await read()).sequence, saved.sequence + 1)
    assert.equal(renderReview(await read(), e, final).reviewed, true)
    await assert.rejects(act('reviewCut', vote), /新决定/)
    await assert.rejects(
      act('reviewCut', { ...vote, reason: '另一次评审' }, undefined, saved.revision, 'cut-review'),
      /ID_MISMATCH/,
    )
    const concurrent = await Promise.allSettled(
      ['左', '右'].map((reason) => act('reviewCut', { ...vote, previous: reviewed.job, reason })),
    )
    assert.equal(concurrent.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal((await read()).jobs.filter((j) => j.method === 'reviewCut').length, 2)
    const revised = structuredClone(p)
    revised.episodes[0].shots[0].acceptance = { required: '只留一人' }
    await act('save', revised)
    const pending = renderReview(await read(), revised.episodes[0], final)
    assert.equal(pending.eligible, true)
    assert.equal(pending.reviewed, false)
    assert.deepEqual(pending.changed, [1])
    await act('undo')
    assert(renderReview(await read(), e, final).reviewed)
    await act('redo')
    const nextReview = (await read()).jobs.find((j) => j.method === 'reviewCut')!
    await task('reviewCut', { ...vote, previous: nextReview.id })
    assert(renderReview(await read(), revised.episodes[0], final).reviewed)
    await act('undo')
    // Undo changes the document, not the most recent opinion about the other criteria.
    const reverted = renderReview(await read(), e, final)
    assert.deepEqual(reverted.changed, [1])
    assert(!reverted.reviewed)
    const follow = { ...vote, note: marked.id, decision: null, frame: point.frame, relocate: false }
    const proof = await task('reviewFrame', follow)
    const close = { ...vote, note: marked.id, evidence: proof.id, verdict: '关闭' }
    await assert.rejects(act('decideFrame', { ...close, evidence: marked.id }), /复审依据/)
    await assert.rejects(act('decideFrame', { ...close, verdict: '例外', reason: '' }), /参数/)
    assert(!frameThreads(await read(), e, final)[0].closed)
    const closed = await task('decideFrame', close)
    assert(frameThreads(await read(), e, final)[0].closed)
    await assert.rejects(act('decideFrame', close), /新决定/)
    await assert.rejects(act('decideFrame', { ...close, previous: closed.id }), /已使用/)
    await act('save', revised)
    assert(!frameThreads(await read(), revised.episodes[0], final)[0].closed)
    await assert.rejects(act('decideFrame', { ...close, previous: closed.id }), /复审依据/)
    await act('undo')
    assert(frameThreads(await read(), e, final)[0].closed)
    const secondReview = await task('reviewFrame', {
      ...follow,
      previous: proof.id,
      decision: closed.id,
    })
    await task('decideFrame', {
      ...close,
      evidence: secondReview.id,
      previous: closed.id,
      verdict: '退回',
    })
    assert.equal(frameThreads(await read(), e, final)[0].verdict, '退回')
    // Mixing stills and colour-tagged video used to restart the audio clock at the cut.
    const tagged = join(f.home, 'tagged.mp4')
    ff(
      '-i',
      input,
      '-map',
      '0',
      '-c',
      'copy',
      '-bsf:v',
      'h264_metadata=colour_primaries=1:transfer_characteristics=13:matrix_coefficients=1:video_full_range_flag=0',
      tagged,
    )
    const imported = await task('import', undefined, tagged)
    assert(imported.media)
    // Completion can reverse the library order. The repaired source keeps its first position.
    const importedState = await read()
    const outOfOrder = [original, imported.media].map(
      (id) => importedState.assets.find((a) => a.id === id)!,
    )
    assert.deepEqual(
      importedMedia(outOfOrder, importedState.jobs).map((a) => a.id),
      [original, imported.media],
    )
    assert.deepEqual(
      importedMedia([...outOfOrder].reverse(), importedState.jobs).map((a) => a.id),
      [original, imported.media],
    )
    clip.media = imported.media
    const still = join(f.home, 'card.png')
    ff('-f', 'lavfi', '-i', 'color=navy:size=180x320', '-frames:v', '1', still)
    const card = await task('import', undefined, still)
    e.shots.unshift({ ...shot(2), frames: 25, media: card.media })
    await act('save', p)
    const mixed = await task('render', { ...settings, fit: 'contain' })
    await publish(mixed.media!, 'combined.mp4')
    const media = join(f.home, 'combined.mp4')
    const clock = JSON.parse(
      run('ffprobe', [
        '-v',
        'error',
        '-count_frames',
        '-show_entries',
        'stream=codec_type,duration,nb_read_frames',
        '-of',
        'json',
        media,
      ]).toString(),
    ).streams
    assert.equal(+clock[0].nb_read_frames, 150)
    assert.equal(+clock[0].duration, 6)
    assert(Math.abs(+clock[1].duration - 6) < 0.022)
    const mono = ff('-i', media, '-vn', '-ar', '48000', '-ac', '1', '-f', 's16le', '-')
    const voice = new Int16Array(mono.buffer, mono.byteOffset, mono.length / 2)
    assert(Math.abs(voice.findIndex((x) => Math.abs(x) > 300) - 48000) < 64)
    assert.equal(sha(first), a.media)
  },
)

test('studio: cancelled queue entries and symlinked inputs cannot become project assets', async (t) => {
  const { read, act, job, f } = await setup(t)
  const input = join(f.home, 'sound.wav')
  ff(
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=330:duration=2',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-c:a',
    'pcm_s16le',
    input,
  )
  const link = join(f.home, 'other.wav')
  fs.symlinkSync(input, link)
  assert.equal((await job((await act('import', undefined, link)).job!)).phase, 'failed')
  const bytes = fs.readFileSync(input)
  const j = await act('import', undefined, input)
  await act('cancel', { id: j.job })
  assert.equal((await job(j.job!)).phase, 'cancelled')
  await wait(350)
  assert.equal((await read()).assets.length, 0)
  assert.deepEqual(fs.readFileSync(input), bytes)
  const ok = await job((await act('import', undefined, input)).job!)
  assert.equal(ok.phase, 'ready')
  const media = (await read()).assets.find((a) => a.id === ok.media)
  assert(media && !media.internal)
  assert.equal(media.frames, 50)
  assert.notEqual(media.proxy, media.id)
  assert.equal(media.origin, '本机导入')
})

test('VideoPack: recovery queries the original generation after a lost receipt or crash, never re-submits or auto-adopts', async (t) => {
  const peer = await videoService(t)
  const { act, read, job, core, reopen, task } = await setup(t, peer.port)
  const p = project('海风'),
    e = p.episodes[0],
    s = shot(1)
  e.shots = [s]
  s.action = '打开窗，码头传来汽笛声'
  p.budget.batch = 2
  await act('save', p)
  const args = {
    episode: e.id,
    shot: s.id,
    seed: 1,
    width: 288,
    reference: 'none',
    length: 17,
    steps: 8,
  }
  const send = (seed: number) => act('generate', { ...args, seed })
  async function arrived(list: string[], id: string) {
    for (let i = 0; i < 100 && !list.includes(id); i++) await wait(30)
    assert(list.includes(id))
  }
  await assert.rejects(act('generate', { ...args, port: 8080 }), /参数/)
  await assert.rejects(act('generate', { ...args, reference: 'shot' }), /参考/)
  assert.equal(peer.posts.length, 0)
  const a = (await send(1)).job!
  assert.equal((await job(a)).phase, 'unknown')
  await assert.rejects(send(1), /未知/)
  peer.complete.add(a)
  const recovered = await task('recover', { job: a })
  assert.equal(recovered.external, a)
  assert.deepEqual(peer.posts, [a])
  assert.deepEqual((await read()).project, p)
  const b = (await send(2)).job!
  await arrived(peer.posts, b)
  await assert.rejects(send(2), /BUSY/)
  const queued = (await send(3)).job!
  assert.equal((await read()).jobs.find((r) => r.id === queued)?.phase, 'queued')
  await assert.rejects(send(4), /批次上限/)
  await act('cancel', { id: queued })
  const stale = (await send(4)).job!
  s.movement = '抬升'
  await act('save', p)
  await act('cancel', { id: b })
  await arrived(peer.cancelled, b)
  for (
    let i = 0;
    i < 50 && (await read()).jobs.find((j) => j.id === stale)?.phase === 'queued';
    i++
  )
    await wait(25)
  assert.equal((await read()).jobs.find((j) => j.id === stale)?.phase, 'failed')
  assert(!peer.posts.includes(stale))
  s.movement = '固定'
  await act('save', p)
  peer.complete.add(b)
  assert.equal((await job(b)).phase, 'cancelled')
  assert.equal((await job(queued)).media, undefined)
  assert.deepEqual(peer.posts, [a, b])
  const late = (await send(5)).job!
  await arrived(peer.posts, late)
  s.action = '关上窗，雨停了'
  await act('save', p)
  core.child.kill('SIGKILL')
  await core.exit
  peer.complete.add(late)
  await reopen()
  assert.equal((await job(late)).phase, 'unknown')
  const found = await task('recover', { job: late })
  assert.deepEqual(peer.posts, [a, b, late])
  assert.deepEqual((await read()).project, p)
  s.media = found.media
  s.take = found.id
  await assert.rejects(act('save', p), /输入已变化/)
  s.action = '打开窗，码头传来汽笛声'
  await act('save', p)
  assert.deepEqual((await read()).project, p)
  await act('undo')
  assert.equal(((await read()).project as Project).episodes[0].shots[0].media, undefined)
  const invalid = (await send(9)).job!
  peer.complete.add(invalid)
  const rejected = await job(invalid)
  assert.equal(rejected.phase, 'failed')
  assert.equal(rejected.media, undefined)
  assert.match(rejected.detail ?? '', /参数不一致/)
  assert.deepEqual(peer.cancelled, [b])
  const prior = (await read()).project as Project
  prior.episodes[0].shots.push(shot(2))
  await act('save', prior)
  const gate = (await send(7)).job!
  await arrived(peer.posts, gate)
  const unchanged = (await send(8)).job!
  assert.equal((await read()).jobs.find((x) => x.id === unchanged)?.phase, 'queued')
  prior.episodes[0].shots[1].action = '水面出现了浪花。'
  await act('save', prior)
  peer.complete.add(unchanged)
  await act('cancel', { id: gate })
  assert.equal((await job(unchanged)).phase, 'ready')
  assert.deepEqual(peer.posts, [a, b, late, invalid, gate, unchanged])
  assert.deepEqual((await read()).project, prior)

  const story = {
    title: '潮声',
    style: '纸偶定格',
    makeDraft: true,
    shots: [
      { action: '小秋打开窗', prompt: '穿蓝雨衣的小秋站在窗边' },
      { action: '小秋看到窗台的信', prompt: '蓝衣袖和窗台上的信封' },
      { action: '小秋收起信', prompt: '小秋把信放进雨衣口袋' },
    ],
  }
  const create = video.create!
  const requestText = '新建短剧，小秋在窗台找到一封信，每镜 0.68 秒，并做一版有声草片。'
  const ask = async () => JSON.stringify(story)
  await assert.rejects(async () => create(requestText, {
    remote: true,
    ask: async () => JSON.stringify({ ...story, shots: story.shots.slice(0, 2) }),
  }), /BAD_OUTPUT/)
  const textOnly = await create('只新建短剧，小秋在窗台找到一封信，每镜 8 秒，不要生成粗剪。', {
    remote: true,
    ask: async () => JSON.stringify({ ...story, makeDraft: false }),
    services: { generation: 'Wan' },
  })
  const clarified = await create('开一个短剧项目', {
    remote: true,
    ask: async () => JSON.stringify({ question: '故事发生在哪里？' }),
  })
  assert.deepEqual(clarified, { question: '故事发生在哪里？' })
  assert('project' in textOnly)
  assert.equal(textOnly.next, undefined)
  assert.equal((textOnly.project as Project).episodes[0].shots[0].frames, 200)
  const native = await create(requestText, {
    ask: async () => '潮声\n小秋打开窗\n小秋看到窗台的信\n小秋收起信',
  })
  assert('project' in native && native.next)
  assert.deepEqual(native.next.args, {
    episode: (native.project as Project).episodes[0].id, existingDraft: true,
  })
  assert.match(native.summary, /绘本静帧/)
  const created = await create(requestText, { remote: true, ask, services: { generation: 'Wan' } })
  assert('project' in created && created.next)
  assert.match(created.summary, /Wan 2.2/)
  const rough = created.project as Project
  const [cut] = rough.episodes
  assert.deepEqual(created.next.args, { episode: cut.id, existingDraft: true, picture: 'wan' })
  assert.deepEqual(cut.shots.map((s) => [s.frames, s.line, s.prompt]), story.shots.map((s) => [17, '', s.prompt]))
  await act('save', rough)
  const current = await read()
  const confirm = videoPolicy.confirm.produce
  assert('error' in confirm(created.next.args, { ...current, services: {} }, []))
  const approval = confirm(created.next.args, current, [])
  assert(!('error' in approval))
  assert.match(approval.detail, /三镜.*448、20 步、最多 121 个源帧/)
  assert.equal(approval.automatic, undefined)
  await assert.rejects(act('produce', { ...created.next.args, voice: 'qwen' }), /参数/)
  const sent = peer.posts.length
  peer.behavior.loseNext = true
  const interrupted = await job((await act('produce', created.next.args)).job!)
  assert.equal(interrupted.phase, 'failed')
  const original = (await read()).jobs.find((j) => j.parent === interrupted.id && j.phase === 'unknown')!
  assert.equal(original.id, peer.posts[sent])
  assert.equal(original.recipe?.request?.steps, 20)
  const retry = { job: interrupted.id, mode: 'draft' }
  const blocked = await job((await act('produce', retry)).job!)
  assert.equal(blocked.phase, 'failed')
  assert.match(blocked.detail ?? '', /未知/)
  assert.equal(peer.posts.length - sent, 1)
  peer.complete.add(original.id)
  const restored = await task('recover', { job: original.id })
  peer.behavior.completeNext = true
  const done = await task('produce', { job: blocked.id, mode: 'draft' })
  assert.equal(done.recipe?.request?.picture, 'wan')
  assert.equal(peer.posts.length - sent, 3)
  const state = await read()
  const candidate = (done.output as { candidate: Project }).candidate
  assert.equal(candidate.episodes[0].shots[0].take, restored.id)
  assert(candidate.episodes[0].shots.every((s) => !!s.media && !s.voice && s.frames === 17))
  assert.equal(state.assets.find((a) => a.id === done.media)?.frames, 51)
  assert.deepEqual(state.project, rough)

  cut.shots[0].line = '请在雨停以前把窗台上蓝色的旧信封拿过来。'
  await act('save', rough)
  const tooLong = await job((await act('produce', created.next.args)).job!)
  assert.equal(tooLong.phase, 'failed')
  assert.match(tooLong.detail ?? '', /录音冲突/)
  assert.equal(peer.posts.length - sent, 3)

  const assets = await create('新建短剧，小秋在窗台找到一封信，然后生成一版粗剪。', {
    remote: true,
    ask: async () => JSON.stringify({ ...story, shots: [{ ...story.shots[0], line: '在这里。' }, ...story.shots.slice(1)] }),
  })
  assert('project' in assets && assets.next)
  assert.match(assets.summary, /分镜占位卡/)
  const assetProject = assets.project as Project
  assert.deepEqual(assets.next.args, {
    episode: assetProject.episodes[0].id, existingDraft: true, picture: 'assets',
  })
  await act('save', assetProject)
  const placeholder = await task('produce', assets.next.args)
  assert.match(placeholder.detail ?? '', /有声占位分镜/)
  const placeholders = (placeholder.output as { candidate: Project }).candidate.episodes[0].shots
  assert(placeholders.every((s) => !s.media))
  assert(placeholders[0].voice)
  assert.equal(peer.posts.length - sent, 3)
  assert.deepEqual((await read()).project, assetProject)
})

test('VideoPack desktop: declining a local job sends nothing, comparing and adopting a take survives reload and undo', async (t) => {
  const peer = await videoService(t)
  const { f, get, core } = await setup(t, peer.port)
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'desktop')],
    env: f.env as Record<string, string>,
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const dialogs = async (accept: boolean) =>
    app.evaluate(({ BrowserWindow, dialog }, accept) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
      dialog.showMessageBox = async () => ({ response: accept ? 1 : 0, checkboxChecked: false })
    }, accept)
  try {
    await dialogs(false)
    await page.locator('.online').waitFor()
    await hit('展开侧栏')
    await hit('能力')
    const catalog = page.locator('.catalog')
    await catalog.getByText('已接入 1 项').waitFor()
    await catalog.getByText(/VideoPack.*v1/).waitFor()
    await catalog.getByText('详情').click()
    await catalog.getByText('编辑工作区工程').waitFor()
    await hit('停用')
    await catalog.getByText('已停用').waitFor()
    assert.equal(await page.locator('aside .capLinks').count(), 0)
    assert(await catalog.getByRole('button', { name: '进入短剧制作' }).isDisabled())
    await hit('启用')
    await page.locator('aside .capLinks').getByText('短剧制作').waitFor()
    // Re-enabling issues a fresh grant. Pin it through the later reconnect test.
    const target = selection(await get(), 'videopack')
    const read = () => studioRead(f.dir, target)
    await hit('进入短剧制作')
    const canvas = page.locator('.future-workbench')
    await canvas.getByRole('button', { name: '凌晨四点的回信', exact: true }).click()
    await canvas.getByRole('button', { name: '原有视频制作', exact: true }).click()
    const top = page.locator('.vp-top')
    const back = top.getByRole('button', { name: '返回工作台' })
    await page.getByLabel('剧名', { exact: true }).fill('雨后的车站')
    assert(await top.isHidden())
    await hit('创建工程')
    await page.locator('.vp-top').getByText('雨后的车站').waitFor()
    assert.equal(await top.locator('strong:first-child').innerText(), '雨后的车站')
    assert.equal(await top.locator('i, [title="返回工作台"]').count(), 0)
    const drag = async (name: string, selector: string, delta: number) => {
      const bar = page.getByRole('separator', { name })
      const pane = page.locator(selector)
      const box = (await pane.boundingBox())!
      const grip = (await bar.boundingBox())!
      assert(grip && grip.height > 80, name)
      const x = grip.x + grip.width / 2
      const edge = delta > 0 ? box.x + box.width : box.x
      assert(Math.abs(x - edge) < 1, name)
      await page.mouse.move(x, grip.y + grip.height / 2)
      await page.mouse.down()
      await page.mouse.move(x + delta, grip.y + 60, { steps: 3 })
      await page.mouse.up()
      assert(Math.abs((await pane.boundingBox())!.width - box.width - Math.abs(delta)) < 1, name)
      await bar.press('Enter')
      assert.equal((await pane.boundingBox())!.width, box.width)
    }
    await drag('调整分镜面板宽度', '.vp-inspector', -52)
    const tab = (name: string) => top.getByRole('button', { name, exact: true }).click()
    await tab('剧本')
    await drag('调整镜头列表宽度', '.vp-left', 64)
    await tab('导演台')
    assert.equal(await page.getByLabel('导演消息', { exact: true }).count(), 0)
    const directorTabs = page.getByRole('group', { name: '导演台视图' })
    for (const name of ['剧本速览', '审片记录', '本集清单']) {
      const button = directorTabs.getByRole('button', { name, exact: true })
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.equal(await top.getByRole('button', { name: '导演台', exact: true }).getAttribute('aria-pressed'), 'true')
    }
    await directorTabs.getByRole('button', { name: '预览', exact: true }).click()
    await hit('收起太初对话')
    await hit('在太初 AI 描述故事')
    const chatInput = page.getByLabel('对话消息', { exact: true })
    await chatInput.waitFor()
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '对话消息')
    await drag('调整太初对话宽度', '.assistant', -68)
    await tab('审片')
    await drag('调整审片面板宽度', '.vp-review > .vp-pad', -55)
    await tab('分镜')
    await hit('首页')
    const projectLink = page.locator('.workspaceItem').getByText('雨后的车站')
    await projectLink.waitFor()
    await hit('workspace')
    assert(await projectLink.isHidden())
    await hit('workspace')
    await projectLink.click()
    await hit('新镜头')
    assert.equal(await page.locator('aside .workspaceItem').getAttribute('aria-pressed'), 'true')
    await hit('收起侧栏')
    assert.equal(await back.count(), 0)
    assert.equal(await top.locator('strong:first-child').innerText(), '雨后的车站')
    assert.equal(await top.locator('i').count(), 0)
    await hit('专注模式')
    await page.locator('aside').waitFor({ state: 'hidden' })
    assert.equal(await back.count(), 0)
    await page.keyboard.press('Escape')
    await page.locator('aside.compactNav').waitFor()
    assert.equal(await back.count(), 0)
    await hit('展开侧栏')
    assert.equal(await back.count(), 0)
    const action = page.getByLabel('画面与动作')
    await action.fill('水滴落在空站台。')
    await page.getByLabel('时长 · 秒', { exact: true }).fill('0.68')
    const studioViewport = await page.evaluate(() => [innerWidth, innerHeight])
    const sizeStudio = async (size: number[]) => {
      await app.evaluate(({ BrowserWindow }, [width, height]) => {
        BrowserWindow.getAllWindows()[0].setContentSize(width, height)
      }, size)
      await page.waitForFunction(([width, height]) => innerWidth === width && innerHeight === height, size)
    }
    await sizeStudio([775, 540])
    await page.getByRole('button', { name: '展开太初对话', exact: true }).waitFor()
    const frameInput = page.getByLabel('定位帧')
    await frameInput.press('Home')
    await frameInput.press('ArrowRight')
    const frame = await frameInput.inputValue()
    assert.equal(frame, '1')
    const selected = await page.locator('.vp-row[aria-pressed=true]').elementHandle()
    await action.focus()
    await action.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 4))
    await page.keyboard.press('Meta+j')
    await chatInput.waitFor()
    await top.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '对话消息')
    const area = (await page.locator('.workarea').boundingBox())!
    const chatArea = (await page.locator('.workarea > .assistant').boundingBox())!
    assert.deepEqual(chatArea, area)
    assert(await page.getByRole('separator', { name: '调整太初对话宽度' }).isHidden())
    assert(await selected!.evaluate((el) => el.isConnected))
    const beforeChat = await read()
    const chatDraft = await chatInput.inputValue()
    await chatInput.fill('窄窗对话草稿')
    await page.keyboard.press('Meta+s')
    await hit('返回编辑')
    await top.waitFor()
    assert.equal((await read()).revision, beforeChat.revision)
    assert(await action.evaluate((el) => el === document.activeElement))
    assert.deepEqual(await action.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]), [2, 4])
    assert.equal(await action.inputValue(), '水滴落在空站台。')
    assert.equal(await frameInput.inputValue(), frame)
    assert.equal(await selected!.getAttribute('aria-pressed'), 'true')
    await page.keyboard.press('Meta+j')
    assert.equal(await chatInput.inputValue(), '窄窗对话草稿')
    await sizeStudio(studioViewport)
    await top.waitFor()
    await page.getByRole('separator', { name: '调整太初对话宽度' }).waitFor()
    const editorBox = (await page.locator('.studioSurface').boundingBox())!
    assert(editorBox.x + editorBox.width < (await chatInput.boundingBox())!.x)
    assert.equal(await chatInput.inputValue(), '窄窗对话草稿')
    await chatInput.fill(chatDraft)
    await hit('生成')
    await page.getByLabel('生成尺寸').selectOption('288')
    const seed = await page.getByLabel('随机种子').inputValue()
    await hit('新对话')
    await page.getByLabel('对话消息').fill('讨论车站灯光')
    // Full access must still ask before sending a generation job to the video service.
    await dialogs(true)
    await hit('批准策略')
    await page.getByRole('menuitemradio', { name: /^完全访问权限/ }).click()
    await page.locator('.composer .ruleButton[data-mode=full]').waitFor()
    await dialogs(false)
    await projectLink.click()
    await page.getByTitle('《雨后的车站》 · 第 01 集').waitFor()
    assert.equal(await chatInput.inputValue(), '')
    await hit('专注模式')
    assert.equal(await back.count(), 0)
    await hit('退出专注')
    assert.equal(await back.count(), 0)
    await hit('收起侧栏')
    assert.equal(await back.count(), 0)
    await hit('查看对话')
    await page.locator('#quickThreads').getByText('讨论车站灯光').click()
    assert.equal(await page.getByLabel('对话消息').inputValue(), '讨论车站灯光')
    await projectLink.click()
    await hit('展开侧栏')
    assert.equal(await back.count(), 0)
    assert.equal(await page.getByLabel('随机种子').inputValue(), seed)
    assert.equal(await page.getByLabel('生成尺寸').inputValue(), '288')
    await page.getByText('未保存', { exact: true }).waitFor()
    await hit('生成 1 镜 · ¥0')
    await page.getByRole('button', { name: '生成 1 镜 · ¥0' }).waitFor()
    await page.waitForFunction(
      () => !document.querySelector<HTMLButtonElement>('.vp-inspector button.primary')?.disabled,
    )
    assert.equal(peer.posts.length, 0)
    assert.equal((await read()).jobs.length, 0)
    assert.equal(await page.getByLabel('生成尺寸').inputValue(), '288')
    assert.equal(await page.getByLabel('随机种子').inputValue(), seed)
    await dialogs(true)
    await hit('生成 1 镜 · ¥0')
    for (let i = 0; i < 100 && !peer.posts.length; i++) await wait(30)
    assert.equal(peer.posts.length, 1)
    peer.complete.add(peer.posts[0])
    await hit('对比')
    await page.waitForFunction(() => Number(document.querySelector('video')?.readyState) >= 2)
    const first = await read()
    const shot = (s: typeof first) => (s.project as Project).episodes[0].shots[0]
    assert.equal(shot(first).media, undefined)
    await hit('连看前后镜')
    await page.waitForFunction(
      () => Number(document.querySelector<HTMLVideoElement>('.vp-context')?.readyState) >= 1,
    )
    assert.equal(shot(await read()).media, undefined)
    await hit('采用')
    await page.getByRole('button', { name: '已采用', exact: true }).waitFor()
    await page.getByText('已保存', { exact: true }).waitFor()
    assert.equal(shot(await read()).take, peer.posts[0])
    await page.reload()
    await page.locator('.online').waitFor()
    await hit('展开侧栏')
    await projectLink.waitFor()
    await hit('短剧制作')
    await page.waitForFunction(
      () => Number(document.querySelector<HTMLVideoElement>('.vp-picture video')?.readyState) >= 2,
    )
    await hit('对白')
    await hit('工程素材')
    const seek = page.getByLabel('定位帧')
    await seek.press('ArrowRight')
    assert.equal(await seek.inputValue(), '1')
    await hit('素材')
    await page.getByText('当前工作区还没有已发布的产物。').waitFor()
    await projectLink.click()
    assert.equal(await seek.inputValue(), '1')
    assert.equal(
      await page.locator('.vp-inspector .vp-tabs [aria-pressed=true]').innerText(),
      '对白',
    )
    assert.equal(await page.locator('.vp-left .vp-tabs [aria-pressed=true]').innerText(), '素材')
    await page.locator('.vp-inspector .vp-tabs').getByText('镜头', { exact: true }).click()
    await page.getByTitle('撤销', { exact: true }).click()
    await page.getByText('文字分镜', { exact: true }).waitFor()
    assert.equal(shot(await read()).media, undefined)
    assert.equal(peer.posts.length, 1)
    await page.getByLabel('镜头名称').fill('保留断线草稿')
    await page.getByText('未保存', { exact: true }).waitFor()
    core.child.kill('SIGKILL')
    await core.exit
    await page.getByText(/未保存的短剧草稿已保留/).waitFor()
    assert.equal(await page.getByLabel('镜头名称').inputValue(), '保留断线草稿')
    await page.getByTitle('保存工程').click()
    await page.getByText('已保存', { exact: true }).waitFor()
    const live = (await request(f.dir, { op: 'open' })).snapshot
    assert.equal(shot(await studioRead(f.dir, selection(live, 'videopack'))).title, '保留断线草稿')
    await assert.rejects(read(), /CHANGED/)
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(-670))
    throw e
  } finally {
    await app.close()
  }
})

test('VideoPack: the director can only propose edits inside an explicit range and apply once on the reviewed revision', async (t) => {
  const p = project('终点站'),
    e = p.episodes[0]
  e.shots = [shot(1), shot(2), shot(3)]
  e.shots[1].line = '到了。'
  e.shots[2].locked = true
  const state: StudioState = {
    project: p,
    revision: 8,
    assets: [],
    jobs: [],
    sequence: 0,
    canUndo: false,
    canRedo: false,
  }
  const args = {
    episode: e.id,
    scope: 'range',
    start: 70,
    end: 300,
    field: 'seconds',
    instruction: '第 2 镜停顿一秒。',
  }
  const command = { method: 'direct', base: 8, epoch: 'scene', command: 'range', args }
  const text = director(
    { ...command, args: { episode: e.id, chat: 'desk', instruction: '讨论结尾' } },
    state,
  )
  assert('task' in text)
  const plan = director(command, state)
  assert('task' in plan)
  const task = plan.task
  async function propose(rows: unknown, target = task) {
    return target.run({
      dir: '',
      id: 'unit',
      signal: new AbortController().signal,
      progress: () => {},
      recheck: () => {},
      put: async () => assert.fail(),
      source: async () => assert.fail(),
      ask: async (prompt) => {
        if (target === task) return JSON.stringify({ answer: '第二镜增加一秒。', changes: rows })
        assert.match(prompt, /讨论结尾/)
        assert.doesNotMatch(prompt, /到了。|终点站/)
        return JSON.stringify({ answer: '纯文字', changes: rows })
      },
    })
  }
  assert.deepEqual((await propose(undefined, text.task)).output, { answer: '纯文字', edits: [] })
  await assert.rejects(propose([[1, 5]], text.task))
  await assert.rejects(propose([[1, 5]]), /超出选定范围/)
  await assert.rejects(propose([[3, 5]]), /锁定/)
  await assert.rejects(
    propose([
      [2, 5],
      [2, 6],
    ]),
    /重复/,
  )
  await assert.rejects(propose([[2, '五秒']]), /秒数/)
  const { output } = await propose([[2, 5]])
  assert.equal((output as { answer: string }).answer, '待审建议 · 1 项')
  const before = structuredClone(p)
  assert.equal(e.shots[1].frames, 100)
  state.jobs.push({
    method: 'direct',
    command: 'range',
    phase: 'ready',
    id: 'offer',
    base: 8,
    progress: 100,
    cost: 0,
    created: 0,
    output,
    recipe: plan.task.recipe,
    signature: plan.task.signature,
    label: plan.task.label,
    target: e.id,
    provider: 'Pi',
  })
  const approve = { ...command, method: 'approve', args: { job: 'offer' } }
  assert.throws(
    () => director({ ...approve, args: { job: 'offer', automatic: true } }, state),
    /单镜/,
  )
  const adopted = director(approve, state)
  assert('project' in adopted)
  before.episodes[0].shots[1].frames = 125
  assert.deepEqual(adopted.project, before)
  // A studio delegation is scoped to the same revision. The actor may propose a
  // multiplier for one cue, but it cannot choose another shot or write the project.
  const soundtrack = 'b'.repeat(64)
  state.assets.push({
    id: soundtrack,
    name: 'theme',
    kind: 'audio',
    sha: soundtrack,
    ext: 'wav',
    frames: 300,
    bytes: 100,
    created: 1,
    origin: 'test',
  })
  e.sounds.push({
    id: 'score',
    asset: soundtrack,
    role: 'music',
    frames: 300,
    offset: 0,
    trim: 0,
    loop: false,
    gain: 72,
    fade: 0,
  })
  const session = {
    ...command,
    method: 'produce',
    args: { episode: e.id, text: '第 2 段配乐减半', mode: 'plan', from: 100, to: 200 },
  }
  const produce = video.plan(session, { ...state, services: { model: 'local' } })
  assert('task' in produce)
  const proposal = await produce.task.run({
    dir: '',
    signal: new AbortController().signal,
    id: 'attempt',
    progress: () => {},
    recheck: () => {},
    source: async () => assert.fail(),
    put: async () => assert.fail(),
    ask: async () => assert.fail(),
    checkpoint: () => {},
    async consult(_, __, define) {
      const ops = define(operation),
        signal = new AbortController().signal
      const mix = ops.find((o) => o.spec.name === 'mix_shots')!
      const intent = { role: 'music', shot: 2, percent: 50 }
      const tools = scopedTools(ops, signal, () => {})
      const ask = async (id: string, name: string, args: unknown) =>
        JSON.parse(await tools.invoke(id, name, args))
      const early = await ask('early', 'mix_shots', intent)
      assert('error' in early.result)
      assert.equal(early.outcome, 'refused')
      assert.equal((await ask('read', 'inspect_cut', {})).outcome, 'read')
      assert.equal(mix.classify?.({ state: '已采用', error: '越界' }), 'unconfirmed')
      await assert.rejects(mix.run({ ...intent, method: 'save' }, signal), /ACTION_INPUT/)
      for (const shot of [1, 3])
        assert('error' in Object(await mix.run({ ...intent, shot }, signal)))
      const accepted = await ask('propose', 'mix_shots', intent)
      assert.equal(accepted.outcome, 'proposed')
      assert.deepEqual(accepted.result, { state: '待核对。无需再次调用，结束本轮。' })
      return '已采用'
    },
  })
  const proposed = proposal.output as { candidate: Project; phase: string }
  assert.equal(proposed.phase, 'proposal')
  assert.deepEqual((proposal.output as { calls: unknown[] }).calls, [
    { callId: 'early', name: 'mix_shots', outcome: 'refused' },
    { callId: 'read', name: 'inspect_cut', outcome: 'read' },
    { callId: 'propose', name: 'mix_shots', outcome: 'proposed' },
  ])
  assert.deepEqual(proposed.candidate.episodes[0].sounds[0].levels, [
    { shot: e.shots[1].id, percent: 50 },
  ])
  assert.equal(e.sounds[0].levels, undefined)
  assert.equal(e.sounds[0].gain, 72)
  const invalid = structuredClone(proposed.candidate)
  invalid.episodes[0].sounds[0].levels!.push({ shot: 'stale', percent: 50 })
  assert.throws(() => parseProject(invalid, state.assets), /音量区间/)
  state.jobs.push({ ...state.jobs[0], method: 'produce', id: 'session', output: proposal.output })
  assert.throws(
    () => video.plan({ ...session, method: 'adopt', args: { job: 'session' } }, state),
    /不可采用/,
  )
  // A review can propose removing an early repeat only with matching speech,
  // project and source. A different reading cannot authorize that removal.
  const cut = structuredClone(e)
  for (const s of [cut.shots[0], cut.shots[2]]) {
    s.line = '到站了。'
    s.voice = soundtrack
  }
  const readings = cut.shots.map((s, index) => ({
    shot: index + 1,
    frames: [index * 100],
    heard: s.line,
    reason: '是',
    observed: '远景',
    verdict: '符合' as const,
  }))
  assert.equal(diagnose(cut, readings).filter((x) => x.kind === 'repeat').length, 1)
  readings[0].heard = '到别处了。'
  assert.equal(diagnose(cut, readings).filter((x) => x.kind === 'repeat').length, 0)
  readings[0].frames = [100]
  assert.throws(() => diagnose(cut, readings), /审片帧/)
  // The same observation can pass the story beat while leaving the sound
  // design and artistic intent to the author. Unknown is not a repair request.
  const criteria = shotCriteria(p, {
    ...cut.shots[0],
    action: '两人站在草地上，听见钟声，逆光拉长影子。',
  })
  assert.equal(criteria.required, '两人站在草地上')
  assert.match(criteria.performance, /钟声/)
  assert.match(criteria.preference, /逆光/)
  assert.equal(
    shotCriteria(p, { ...cut.shots[0], action: '字幕“好，出发。”，音乐渐强' }).required,
    '字幕“好，出发。”',
  )
  const blind = {
    observed: '两人并肩站立。',
    heard: '',
    verdict: '缺失' as const,
    reason: '未提及钟声',
  }
  // The same image establishes the count but cannot establish the missing location.
  assert.equal(assess({ ...criteria, required: '两人' }, blind).verdict, '符合')
  assert.equal(assess(criteria, blind).verdict, '存疑')
  assert.equal(assess(criteria, { ...blind, observed: '两人站在草地上。' }).verdict, '符合')
  const photo = assess(
    { ...criteria, required: '手里拿着照片' },
    {
      ...blind,
      observed: '持画框。蓝衣者拿着照片。',
      reason: '观察是画框，物件不同，未提及照片',
    },
  )
  assert.equal(photo.verdict, '存疑')
  assert.equal(photo.modelJudgment.verdict, '缺失')
  const keys = { ...criteria, required: '绿衣女孩把钥匙放在桌上' }
  const partial = assess(keys, { ...blind, observed: '绿衣女孩双手空着。' })
  assert.equal(partial.verdict, '存疑')
  assert.equal(
    assess(
      { ...keys, required: '绿衣' },
      {
        ...blind,
        observed: '绿衣女孩',
        reason: '衣着与要求相反',
      },
    ).verdict,
    '存疑',
  )
  assert.equal(partial.checks[0].verdict, '符合')
  assert(partial.checks.some((x) => x.goal.includes('钥匙') && x.verdict === '存疑'))
  assert.equal(assess(keys, { ...blind, observed: '红衣女孩双手空着。' }).verdict, '缺失')
  assert.deepEqual(permittedChanges('绿衣女孩举手并交出钥匙', '绿衣女孩双手叉腰'), [])
  assert.equal(
    assess({ ...keys, required: '绿衣女孩举手' }, { ...blind, observed: '绿衣人物举手' }).verdict,
    '符合',
  )
  assert.equal(assess(criteria, { ...blind, observed: '前景被遮住，无法判断。' }).verdict, '存疑')
  assert.equal(assess(criteria, { ...blind, observed: '前景只有一人。' }).verdict, '缺失')
  assert.deepEqual(permittedChanges(criteria.required, '前景只有一人。'), [])
  assert.deepEqual(permittedChanges('不要举手', '双手叉腰'), [])
  const onBoard = { ...criteria, required: '人物站在船上' }
  assert.equal(assess(onBoard, { ...blind, observed: '人物白衣，立码头望海。' }).verdict, '缺失')
  for (const observed of ['新设立码头。', '并未站在码头。', '被遮挡，无法确定。'])
    assert.equal(assess(onBoard, { ...blind, observed }).verdict, '存疑')
  assert.equal(
    assess(onBoard, { ...blind, observed: '人物站在船上，并未站在码头。' }).verdict,
    '符合',
  )
  const opening = { ...criteria, required: '打开信封，露出信纸' }
  assert.equal(
    assess(opening, { ...blind, observed: '持信封和信纸。首尾无变化。' }).verdict,
    '缺失',
  )
  assert.equal(
    assess(opening, { ...blind, observed: '先捧着信封，随后抽出信纸。' }).verdict,
    '符合',
  )
  assert.equal(assess(opening, { ...blind, observed: '信纸被挡住。' }).verdict, '存疑')
  assert.throws(
    () =>
      parseProject(
        {
          ...p,
          episodes: [
            { ...e, shots: [{ ...e.shots[0], acceptance: { required: 'x'.repeat(351) } }] },
          ],
        },
        state.assets,
      ),
    /参数/,
  )
  // The director must only see earlier selected takes, even after a cutaway.
  const memory: StoryMemory = { chapters: [], identities: [], continuity: [] }
  rememberPeople(
    memory,
    [
      ['阿禾', '小夏', ''],
      ['小夏', '阿禾', ''],
      ['林舟', '阿舟', ''],
    ],
    '阿禾和小夏来看林舟，小名阿舟',
  )
  assert.deepEqual(
    memory.identities.map((a) => [a.name, a.aliases]),
    [
      ['阿禾', ''],
      ['小夏', ''],
      ['林舟', '阿舟'],
    ],
  )
  assert.equal(declaredHair('穿金色外套，扎马尾'), 'tied')
  assert.equal(declaredHair('短发或长发'), undefined)
  assert.equal(declaredHair('齐耳短发'), 'bob')
  const story = project('场记')
  story.cast.push({ id: 'lead', name: '阿禾', look: '', voice: 'test' })
  const first = shot(1),
    last = shot(3)
  story.episodes[0].shots = [first, shot(2), last]
  first.cast = last.cast = ['lead']
  first.media = 'c'.repeat(64)
  last.action = '阿禾站在船上，向小夏挥手'
  const actor = {
    name: '阿禾',
    roleId: 'lead',
    hair: 'short',
    coat: 'red',
    gesture: 'open',
    prop: 'letter',
  }
  const saved = staging.parse({ place: 'pier', light: 'night', boat: false, actors: [actor] })
  const take = {
    ...state.jobs[0],
    target: first.id,
    media: first.media,
    method: 'animate',
    output: saved,
    detail: '场记 · 已拆',
  }
  const other = {
    ...take,
    media: 'd'.repeat(64),
    detail: '场记 · 未采用',
    output: { ...saved, actors: [{ ...actor, hair: 'long' }] },
  }
  assert.equal(directorMemory(first, [other, take]), '场记 · 已拆')
  assert.equal(directorMemory(last, [other, take]), undefined)
  const staged = await blockScene(
    {
      dir: '',
      id: 'read',
      signal: new AbortController().signal,
      recheck() {},
      progress() {},
      put: async () => assert.fail(),
      source: async () => assert.fail(),
      read: () => ({ ...state, jobs: [other, take] }),
      ask: async () =>
        JSON.stringify({
          ...saved,
          boat: true,
          actors: [{ ...actor, gesture: 'hold', hair: 'long' }],
        }),
    },
    story,
    last,
  )
  assert.equal(staged.actors[0].opened, true)
  assert.equal(staged.actors[0].hair, 'short')
  assert.equal(staged.boat, true)
  const correction = {
    shot: 3,
    actor: '阿禾',
    field: 'prop' as const,
    value: 'photo',
    reason: '道具不符',
  }
  assert.equal(reviseScene(staged, correction), undefined)
  const held = staging.parse({ ...staged, actors: [{ ...actor, gesture: 'hold' }] })
  const readInstead = { ...correction, field: 'gesture' as const, value: 'read' }
  assert.equal(reviseScene(saved, readInstead), undefined)
  assert.equal(reviseScene(held, readInstead)?.scene.actors[0].gesture, 'read')
  assert.equal(reviseScene(held, correction)?.scene.actors[0].prop, 'photo')
  assert.equal(staged.actors[0].prop, 'letter')
  assert.equal(reviseScene(held, { ...correction, value: 'letter' }), undefined)
  assert.equal(reviseScene(held, { ...correction, actor: '小夏' }), undefined)
  assert.equal(reviseScene(held, { ...correction, value: 'invalid' }), undefined)
  const emptyHand = staging.parse({
    ...held,
    actors: [{ ...actor, gesture: 'look', prop: 'none' }],
  })
  const option = { shot: 3, scene: emptyHand, target: '手里拿着照片', observed: '人物双手空着。' }
  assert.equal(applyCorrection(option, correction)?.scene.actors[0].prop, 'photo')
  assert.equal(applyCorrection(option, { ...correction, value: 'book' }), undefined)
  assert.equal(applyCorrection(option, { ...correction, shot: 2 }), undefined)
  assert.equal(applyCorrection({ ...option, target: '画面应有两人' }, correction), undefined)
  assert.equal(
    applyCorrection({ ...option, observed: '手被遮挡，无法辨认。' }, correction),
    undefined,
  )
  assert.equal(applyCorrection({ ...option, observed: '手里拿着照片。' }, correction), undefined)
  const options = {
    ...command,
    method: 'render',
    args: { episode: e.id, burn: true, draft: false, fit: 'cover' },
  }
  const group = brief.parse({ ...session.args, text: '调整选区', from: 0 })
  const edits = [
    { shot: 1, field: 'title' as const, value: '开头' },
    { shot: 2, field: 'seconds' as const, value: '3' },
  ]
  checkBatch(e, group, edits)
  const multi = { ...group, text: '第 1 镜改镜名，第 2 镜改时长' }
  checkBatch(e, multi, edits)
  assert.throws(() => checkBatch(e, multi, [edits[0], { ...edits[1], shot: 1 }]), /缺少/)

  assert.throws(() => checkBatch(e, group, [edits[0], edits[0]]), /重复/)
  assert.throws(() => checkBatch(e, group, [edits[0], { ...edits[1], shot: 3 }]), /锁定/)
  assert.throws(() => checkBatch(e, { ...group, from: 1 }, edits), /范围/)
  const submit = (ids: string[]) =>
    video.plan(
      {
        ...session,
        args: {
          episode: e.id,
          text: '补画面',
          mode: 'auto',
          work: ids.map((shot) => ({ shot, picture: true, voice: false })),
        },
      },
      { ...state, services: { model: 'local' } },
    )
  assert('task' in submit([e.shots[1].id]))
  assert.throws(() => submit([e.shots[0].id, e.shots[0].id]), /补制/)
  assert.throws(() => submit([e.shots[2].id]), /锁定/)
  const duo = staging.parse({
    ...saved,
    boat: false,
    actors: [
      { ...actor, gesture: 'look', prop: 'none', coat: 'green' },
      { ...actor, roleId: 'other', name: '小夏', gesture: 'wave', prop: 'none' },
    ],
  })
  const scene = structuredClone(story)
  scene.cast.push({ id: 'other', name: '小夏', look: '', voice: 'Tingting' })
  const pair = scene.episodes[0].shots[0]
  pair.cast.push('other')
  pair.action = '阿禾看见小夏，举起手挥手回应。'
  const people = performers(scene, pair, pair.action, [{ ...take, output: duo }])
  const beat = shotCriteria(scene, pair)
  assert.equal(
    assess(beat, { ...blind, observed: '红衣女挥手，绿衣女微笑。' }, people).verdict,
    '存疑',
  )
  assert.equal(
    assess(beat, { ...blind, observed: '绿衣女挥手，红衣女微笑。' }, people).verdict,
    '符合',
  )
  pair.blocking = { roles: [{ actor: 'lead', gesture: 'wave', prop: 'none' }] }
  const corrected = applyBlocking(scene, pair, duo)
  assert.equal(corrected.actors[0].gesture, 'wave')
  assert.deepEqual(corrected.actors[1], duo.actors[1])
  assert.equal(duo.actors[0].gesture, 'look')
  const look = closeLook.parse({
    visible: 'clear',
    count: 2,
    people: [
      { coat: 'green', hands: 'empty', raised: 'no' },
      { coat: 'red', hands: 'empty', raised: 'yes' },
    ],
  })
  const rawSeen = '红衣者挥手，绿衣者看向前方。'
  const merged = reconcile(rawSeen, look)
  assert.equal(merged.conflict, false)
  assert.equal(reconcile('前景只有一人。', look).conflict, true)
  assert.equal(reconcile(rawSeen, { ...look, visible: 'blocked' }).conflict, true)
  assert(!reconcile('红衣者挥手，绿衣者未举手。', look).conflict)
  assert.equal(
    assess(
      { ...criteria, required: '人物看着墙上的灯' },
      { ...blind, observed: '人物微笑，站在门口。' },
    ).verdict,
    '存疑',
  )
  const checked = assess(beat, { ...blind, observed: merged.text }, people)
  assert.equal(checked.verdict, '缺失')
  const sample = { ...checked, shot: 1, frames: [0, 49, 99], detail: look }
  const proof = {
    job: 'test',
    episode: scene.episodes[0].id,
    pass: 1 as const,
    media: pair.media!,
    samples: [sample],
    problems: [{ shot: 1, kind: 'picture' as const, frame: 0, detail: '执行者错误' }],
  }
  const permission = brief.parse({
    text: '仅修正错误动作',
    episode: proof.episode,
    mode: 'auto',
    review: 'local',
    rework: true,
    extended: true,
  })
  const studio = { ...state, project: scene, jobs: [{ ...take, output: duo }] }
  const swap = repairByEvidence(scene, scene.episodes[0], proof, permission, studio)
  assert.deepEqual(
    swap?.scene?.actors.map((a) => a.gesture),
    ['wave', 'look'],
  )
  assert.equal(
    repairByEvidence(scene, scene.episodes[0], proof, { ...permission, extended: false }, studio),
    undefined,
  )
  assert.equal(
    repairByEvidence(scene, scene.episodes[0], proof, { ...permission, focus: last.id }, studio),
    undefined,
  )
  const guard = {
    episode: scene.episodes[0],
    shot: pair.id,
    media: pair.media!,
    kind: 'actor' as const,
  }
  const retry = { ...proof, pass: 2 as const, media: 'd'.repeat(64) }
  assert(!verifiedRepair(guard, proof, retry))
  const good = assess(beat, { ...blind, observed: '绿衣女挥手。红衣女微笑。' }, people)
  const improved = { ...retry, problems: [], samples: [{ ...sample, ...good }] }
  assert(verifiedRepair(guard, proof, improved))
  assert(!verifiedRepair(guard, proof, { ...improved, media: proof.media }))
  const quiet = Buffer.alloc(32000),
    line = Buffer.alloc(32000)
  for (let i = 0; i < 16000; i++) line.writeInt16LE(Math.round(Math.sin(i / 5) * 14000), 2 * i)
  assert.equal(measureMix(quiet, line).result, '静音')
  assert.equal(measureMix(line, line).result, '可辨')
  const hidden = Buffer.from(line)
  for (let i = 0; i < 16000; i++)
    hidden.writeInt16LE(Math.round(Math.sin(i / 3) * 17000 + Math.sin(i / 5) * 5600), 2 * i)
  assert.equal(measureMix(hidden, line).result, '掩蔽')
  const savedPartial = structuredClone(scene)
  savedPartial.episodes[0].shots[0].media = undefined
  const interrupted = {
    ...take,
    method: 'produce',
    phase: 'failed' as const,
    recipe: { request: { work: [{ shot: pair.id, picture: true, voice: false }] } },
    output: {
      phase: 'working',
      candidate: savedPartial,
      decisions: [],
      trace: [],
      message: '暂停',
    },
  }
  const recovered = handoff(scene, interrupted, [])
  assert.equal(recovered.episodes[0].shots[0].media, pair.media)
  const follow = episode(2)
  follow.shots = [
    { ...shot(1), cast: ['lead'], locked: true, media: pair.media },
    { ...shot(2), media: pair.media },
  ]
  scene.episodes.push(follow)
  const revised = structuredClone(scene)
  revised.episodes[0].shots[0].end = '走到门口'
  const downstream = impact(scene, revised, {
    ...state,
    assets: [{ ...state.assets[0], id: pair.media!, sha: pair.media!, kind: 'image', ext: 'png' }],
  })[1].rows
  assert.equal(downstream[0].status, '复核')
  assert.equal(downstream[1].status, '保留')
  const narrative = project('回信')
  const sequence = narrative.episodes[0]
  sequence.beats = ['门铃响起', '推开门']
  sequence.shots = [
    { ...shot(1), action: '铃声传来。' },
    { ...shot(2), action: '推开门。' },
  ]
  const verifyLink = async (quote: string, n: number, verdict: string) => {
    const response = await auditStory(narrative, sequence).run({
      id: 'check',
      dir: '',
      signal: new AbortController().signal,
      progress() {},
      recheck() {},
      source: async () => assert.fail(),
      put: async () => assert.fail(),
      ask: async () => JSON.stringify({ rows: [{ event: 1, shot: n, quote, state: verdict }] }),
    })
    return plotReport.parse(response.output)
  }
  assert.equal((await verifyLink('铃声传来', 1, 'match')).relations[0].state, '顺序成立')
  assert.equal((await verifyLink('捏造引文', 1, 'match')).events[0].state, '存疑')
  assert.equal((await verifyLink('', 0, 'missing')).events[0].state, '缺失')
  sequence.shots.reverse()
  assert.equal((await verifyLink('铃声传来', 2, 'match')).relations[0].state, '顺序相反')
  sequence.shots[1].action = '没有铃声传来。'
  assert.notEqual((await verifyLink('铃声传来', 2, 'match')).events[0].state, '有依据')
  const book = project('两卷')
  book.memory = {
    chapters: [{ name: '旧章', text: '留在原处' }],
    identities: [],
    continuity: [
      {
        episode: book.episodes[0].id,
        chapters: [1],
        time: '昨日',
        revealed: '未揭晓',
        state: '到站',
      },
    ],
  }
  const empty = episode(2)
  book.episodes.push(empty)
  const replies = [
    { people: [], time: [], revealed: '重逢', state: '见面' },
    {
      name: '清早',
      place: '车站',
      layout: '月台',
      shots: [
        {
          title: '见面',
          camera: '近景',
          action: '阿禾挥手',
          cast: '阿禾',
          look: '红衣',
          prop: '无',
        },
      ],
    },
  ]
  await adapt(
    {
      id: 'test',
      dir: '',
      signal: new AbortController().signal,
      progress() {},
      recheck() {},
      source: async () => assert.fail(),
      put: async () => assert.fail(),
      ask: async (prompt) => {
        assert.match(prompt, /到站/)
        return JSON.stringify(replies.shift())
      },
    },
    book,
    empty,
    brief.parse({
      episode: empty.id,
      text: '续拍',
      mode: 'plan',
      source: '第二章 清早\n阿禾挥手。',
    }),
    { op: 'story', shots: 1, episodes: 1, style: '剪纸', speech: false, score: 'none' },
  )
  assert.equal(book.memory.chapters[0].text, '留在原处')
  assert.equal(empty.shots[0].note?.source, 2)
  assert.deepEqual(parseProject(book, []).memory?.continuity[1].chapters, [2])
  const firstCut = video.plan(options, state)
  const secondCut = video.plan(options, { ...state, project: proposed.candidate })
  assert('task' in firstCut && 'task' in secondCut)
  assert.notEqual(firstCut.task.signature, secondCut.task.signature)
  // Identical media cannot reuse an observation or approval under another model.
  const [large, legacy] = visionModel.options
  const capture = (model: typeof large | typeof legacy) => observeCut(p, e, soundtrack, model)
  assert.notEqual(capture(legacy).signature, capture(large).signature)
  assert.equal(capture(large).recipe?.request?.vision, large)
  const root = fixture(t).home
  const put = (file: string) => {
    fs.mkdirSync(join(root, file, '..'), { recursive: true })
    fs.writeFileSync(join(root, file), 'fixture')
  }
  put('env/bin/python')
  put('Qwen3-ASR-0.6B-4bit/model.safetensors')
  for (const model of [legacy, large]) {
    for (const f of ['config.json', 'tokenizer.json', 'preprocessor_config.json'])
      put(join(model, f))
    if (model === legacy) put(join(model, 'model.safetensors'))
    assert.equal(localVision(root), model === legacy ? legacy : undefined)
  }
  put(join(large, 'model-00001-of-00002.safetensors'))
  put(join(large, 'model-00002-of-00002.safetensors'))
  assert.equal(localVision(root), undefined)
  state.revision++
  assert.throws(() => director(approve, state), /过期/)
  assert.throws(
    () =>
      director({ ...command, args: { ...args, scope: 'dialogue', focus: e.shots[1].id } }, state),
    /对白/,
  )
})

test('studio: a damaged project cannot suppress independent workspace tools or be silently initialized', async (t) => {
  const { f, read, get, act, core, reopen } = await setup(t)
  await act('save', project('备份'))
  core.child.kill()
  await core.exit
  const path = join(f.dir, '.taichu-studios/videopack/project.sqlite')
  const original = fs.readFileSync(path)
  fs.writeFileSync(path, 'invalid')
  const invalid = sha(path)
  await reopen()
  await assert.rejects(read())
  await assert.rejects(act('save', project('不能覆盖'), undefined, 0))
  assert.deepEqual(
    (await f.cli('tools', f.dir)).map((s: { name: string }) => s.name),
    ['workspace_status'],
  )
  assert.equal(
    (await f.cli('call', f.dir, 'workspace_status', '{}')).result.revision,
    (await get()).revision,
  )
  assert.equal(sha(path), invalid)
  fs.writeFileSync(path, original)
  assert.equal(((await read()).project as Project).name, '备份')
  assert.equal((await f.cli('call', f.dir, 'video_summary', '{}')).result.revision, 1)
})
