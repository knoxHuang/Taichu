import assert from 'node:assert/strict'
import { join } from 'node:path'
import { read, put } from './build.mjs'
import {
  start,
  stop,
  desktop,
  seedVideo,
  change,
  state,
  query,
  names,
  job,
  spin,
  mode,
  hold,
  events,
  receipt,
  observed,
  chat,
  oldScope,
  toggle,
  snapshot,
  G,
  V,
  home,
  rebind,
} from './runtime.mjs'

export const goal = '将选中的弹板初速度调到 480 px/s，给我看候选。'
export const scene = { title: '双弹板', West: 360, East: 360 }
const example = { side: 'West', text: goal }
export async function first(oracle) {
  put(
    join(home, '.agents/skills/pads/SKILL.md'),
    '---\nname: pads\ndescription: 弹板查询\nmetadata:\n  taichu-tools: gamepack_pad\n---\n仅查询指定弹板。',
  )
  const fresh = await start()
  assert.deepEqual(await names(), ['workspace_status'])
  const baseline = JSON.parse(read(join(oracle, 'base.json')))
  const original = {
    title: '双弹板',
    West: baseline.summary['West/Pad'].launch,
    East: baseline.summary['East/Pad'].launch,
  }
  assert.deepEqual(original, scene)
  await change(G, 'save', original)
  assert.deepEqual(await query('gamepack_pad', { side: 'East' }), { side: 'East', speed: 360 })
  await assert.rejects(query('gamepack_pad', { side: 'Both' }), /ACTION_INPUT/)
  await seedVideo()
  const { page, link, hit, app, accept } = await desktop()
  try {
    await link('双弹板')
    await hit('West 360')
    const input = page.getByLabel('试玩要求')
    await input.fill(goal)
    const gameNames = await names()
    assert.deepEqual(gameNames, [
      'workspace_status',
      'video_summary',
      'video_check',
      'video_episodes',
      'gamepack_pad',
    ])
    await chat(goal)
    assert.deepEqual(observed[0].names, gameNames)
    assert.equal(observed[0].selected, false)
    assert.deepEqual(receipt('gamepack_pad'), { side: 'West', speed: 360 })
    assert.equal((await state(G)).jobs.length, 0)
    await link('静默车站')
    await page.locator('.vp-top').waitFor()
    mode.tool = 'video_summary'
    await chat('查询短剧第一集镜头数。')
    assert.deepEqual(observed[2].names, gameNames)
    assert.equal(receipt('video_summary').result.count, 2)
    mode.tool = 'gamepack_pad'
    await link('双弹板')
    assert.equal(await input.inputValue(), goal)
    assert.equal(
      await page.getByRole('button', { name: 'West 360' }).getAttribute('aria-pressed'),
      'true',
    )
    await chat('查看左弹板速度。', [
      '/tools',
      '$' + fresh.shortcuts.skills.find((s) => s.name === 'pads').id,
    ])
    assert.deepEqual(observed[4].names, ['gamepack_pad'])
    assert.deepEqual(receipt('gamepack_pad', 4), { side: 'West', speed: 360 })
    await hit('生成候选')
    await page.getByText('已取消', { exact: true }).waitFor()
    assert.equal((await state(G)).jobs.length, 0)
    await accept(true)
    await hit('生成候选')
    const key = await spin(async () => (await state(G)).jobs[0]?.id)
    const j = await job(G, key)
    console.log('candidate', j)
    assert.equal(j.phase, 'ready')
    assert.equal(j.target, 'West')
    assert.deepEqual(j.output, { side: 'West', speed: 480 })
    assert.deepEqual(observed[6].names, ['gamepack_try'])
    assert(observed[6].selected)
    assert.deepEqual(receipt('gamepack_try', 6), { side: 'West', before: 360, speed: 480 })
    assert.deepEqual((await state(G)).project, scene)
    await page.getByText('West · 0 · 360 → 480').waitFor()
    const local = JSON.parse(read(join(oracle, 'local.json')))
    const pair = await page.getByLabel('帧').evaluate(async (el) => {
      const result = []
      for (let i = 1; i <= 80; i++) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(i))
        el.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 5))
        result.push(
          [...el.parentElement.querySelectorAll('circle')].map(
            (c) => 175 - Number(c.getAttribute('cy')),
          ),
        )
      }
      return result
    })
    for (let i = 0; i < 80; i++)
      for (const [k, ref] of [baseline, local].entries())
        assert(
          Math.abs(pair[i][k] - ref.frames[i]['West/Pad'].height) < 0.011,
          JSON.stringify([i, k, pair[i]]),
        )
    console.log('80 pairs vs Godot', pair[28])
    await hit('East 360')
    assert(await page.getByRole('button', { name: '采纳弹板' }).isDisabled())
    await assert.rejects(change(G, 'adoptPad', { side: 'East', job: key }), /CHANGED/)
    await hit('West 360')
    await accept(false)
    await hit('采纳弹板')
    await page.getByText(/已取消 ready/).waitFor()
    assert.equal((await state(G)).revision, 1)
    await accept(true)
    await hit('采纳弹板')
    await page.getByText('双弹板 · 修订 2').waitFor()
    assert.deepEqual((await state(G)).project, { ...scene, West: 480 })
    assert.equal((await state(G)).jobs[0].adoptedRevision, 2)
    await assert.rejects(change(G, 'adoptPad', { side: 'West', job: key }, { base: 1 }), /CONFLICT/)
    await hit('撤销弹板')
    await page.getByText('双弹板 · 修订 3').waitFor()
    assert.deepEqual((await state(G)).project, scene)
    await hit('重做弹板')
    await page.getByText('双弹板 · 修订 4').waitFor()
    assert.equal((await state(V)).revision, 1)
    const prompts = await app.evaluate(() => globalThis.prompts.map((p) => p.split('\n').at(-1)))
    assert.deepEqual(prompts, [
      ...Array(2).fill('West · ' + goal),
      ...Array(2).fill('West → 480 px/s'),
    ])
    console.log('C/D', prompts)
  } catch (error) {
    console.log((await page.locator('body').innerText()).slice(-540))
    throw error
  }
  await stop()
  const reopened = await start()
  assert.notEqual(reopened.epoch, fresh.epoch)
  const s = await state(G)
  assert.deepEqual(s.project, { ...scene, West: 480 })
  assert.equal(s.revision, 4)
  assert.equal(s.versions.length, 2)
  assert.deepEqual((await change(G, 'version', 1)).preview, scene)
  const ui = await desktop()
  await ui.link('双弹板')
  await ui.page.getByText('West 480', { exact: true }).waitFor()
  console.log(
    'C cold Core + Electron',
    s.project,
    'selected',
    await ui.page.locator('[aria-pressed=true]').allTextContents(),
  )
  await stop()
}
export async function coexist() {
  await start()
  const old = await oldScope()
  const block = hold()
  const a = await change(G, 'playtest', example)
  await spin(() => block.arrived)
  const v = await state(V)
  const episode = v.project.episodes[0]
  const cue = await change(V, 'cueEffect', {
    episode: episode.id,
    shot: episode.shots[1].id,
    frame: 1,
    sound: 'bell',
  })
  const sound = await job(V, cue.job)
  assert.equal(sound.phase, 'ready', sound.detail)
  assert(
    sound.media && (await state(V)).assets.some((x) => x.sha === sound.media && x.kind === 'audio'),
  )
  assert.equal((await state(G)).jobs.find((j) => j.id === a.job).phase, 'running')
  await assert.rejects(change(V, 'cancel', { id: a.job }), /CHANGED/)
  await toggle(G, false)
  assert(!(await names()).includes('gamepack_pad'))
  await toggle(G, true)
  block.release()
  await assert.rejects(old(), /DISABLED|CHANGED|DENIED/)
  assert.equal((await job(G, a.job)).phase, 'cancelled')
  const before = events().length
  mode.speed = 600
  const bad = await job(G, (await change(G, 'playtest', example)).job)
  mode.speed = 480
  assert.equal(bad.phase, 'failed')
  assert(
    !events()
      .slice(before)
      .some((x) => x.name === 'gamepack_try' && x.phase === 'verified'),
  )
  assert.equal((await query('video_summary')).result.count, 2)
  assert.equal((await state(G)).revision, 4)
  assert.equal((await job(G, a.job)).phase, 'cancelled')
  console.log('D video audio', sound.media, 'old cancelled, invalid candidate', bad.phase)
  await stop()
}
export async function switchModel(expected) {
  await start()
  const gate = hold()
  const key = (await change(G, 'playtest', { side: 'East', text: goal })).job
  await spin(() => gate.arrived)
  await rebind()
  gate.release()
  const result = await job(G, key)
  console.log('model changed', result.provider, result.phase, result.output)
  assert.equal(result.phase, expected)
  if (expected === 'ready') assert.deepEqual(result.output, { side: 'East', speed: 480 })
  if (expected === 'failed') assert.equal(result.output, undefined)
  assert.equal((await state(G)).revision, 4)
  await stop()
}

// Non-deterministic observation. A missing or different call is evidence, never a simulated pass.
export async function live() {
  await start()
  const before = await state(G)
  mode.real = true
  try {
    const k = observed.length
    await chat('读取双弹板场景中右侧弹板的初速度，单位 px/s。')
    console.log('live public', JSON.stringify(observed.slice(k)))
    if (observed.slice(k).some((x) => x.seen.some((t) => t.value.tool === 'gamepack_pad')))
      assert.deepEqual(receipt('gamepack_pad', k), { side: 'East', speed: 360 })
    const i = observed.length
    const j = await job(G, (await change(G, 'playtest', { side: 'East', text: goal })).job)
    console.log('live private', j.phase, j.output, JSON.stringify(observed.slice(i)))
    if (j.phase === 'ready') {
      assert.deepEqual(receipt('gamepack_try', i), { side: 'East', speed: 480, before: 360 })
      assert.deepEqual(j.output, { side: 'East', speed: 480 })
    }
    assert.equal((await state(G)).revision, before.revision)
  } finally {
    mode.real = false
    await stop()
  }
}
