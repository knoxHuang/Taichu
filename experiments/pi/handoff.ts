// Real Pi in both cases. MLX for the controls, scripted model timing for the Studio race.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { _electron } from 'playwright-core'
import { controlHost, controlSpec, fixture } from '../../tests/support.ts'
import { model } from '../../tests/fixtures/toolModel.ts'
import { runtime } from '../../src/shared/piRuntime.ts'
import { request } from '../../src/shared/client.ts'
import { project, shot } from '../../src/shared/video.ts'

test('manual edit → native tool preview → undo, using two control declarations', async (t) => {
  const local = runtime()
  assert(local?.nativeTools, 'Configure a direct local Pi model')
  t.diagnostic(local.agent.model)
  const f = fixture(t)
  const palette = controlSpec('palette')
  Object.assign(palette.control, {
    title: '色调面板',
    label: '色调',
    description: '选择画面的色调',
    terms: ['色调'],
    widgets: ['select'],
    options: ['自然', '复古', '冷色', '暖色'],
  })
  const { entry } = controlHost(f, [controlSpec(), palette])
  await f.core(f.dir, '', entry).ready
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8000)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (_win: unknown, options?: import('electron').MessageBoxOptions) => ({
        response: options?.buttons?.[1] === '应用预览' ? 1 : 0,
        checkboxChecked: false,
      })
    })
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const ask = async (text: string) => {
      const n = await page.locator('.messages article').count()
      const input = page.getByLabel('对话消息')
      await input.fill('/tools')
      await page.getByRole('option', { name: /^\/tools/ }).click()
      await input.fill(text)
      await input.press('Enter')
      const reply = await page
        .locator('.messages article:not(.streaming) .answer')
        .nth(n)
        .innerText({ timeout: 95000 })
      t.diagnostic(text + ' → ' + reply)
      return reply
    }
    await click('展开侧栏')
    await click('项目')
    const number = page.locator('.liveControl input:enabled')
    for (const [key, start, end] of [['ArrowRight', '2', '3'], ['Home', '1', '2']]) {
      await number.press(key)
      await page.locator('.viewer').getByText('数值 ' + start, { exact: true }).waitFor()
      const reply = await ask('按我手调后的数值再加一档')
      assert.match(reply, /已核对预览[\s\S]*adjust_canvas/)
      assert.equal(await number.inputValue(), end)
      await click('撤销应用')
      await page.locator('.viewer').getByText('数值 ' + start, { exact: true }).waitFor()
    }
    await page.locator('.tabs').getByText('色调面板').click()
    const select = page.locator('.liveControl select:enabled')
    await select.selectOption({ label: '复古' })
    await page.locator('.viewer').getByText('色调 复古', { exact: true }).waitFor()
    assert.match(await ask('现在是什么色调？不要调整。'), /复古[\s\S]*read_canvas/)
    assert.equal(await select.inputValue(), '2')
    assert.match(await ask('把色调改成暖色'), /已核对预览.*复古.*暖色[\s\S]*adjust_canvas/)
    assert.equal(await select.inputValue(), '4')
    await click('撤销应用')
    await page.locator('.viewer').getByText('色调 复古', { exact: true }).waitFor()
    assert.equal(f.manifest().artifacts, undefined)
  } finally {
    await app.close()
  }
})

test('VideoPack: a manual save between tool delivery and the reply invalidates that reply', async (t) => {
  const draft = project('交接')
  draft.episodes[0].shots.push(shot(1))
  const { f } = await model(t, async (frames, tools) => {
    assert(tools.includes('video_summary'))
    if (!frames.length) return { name: 'video_summary', args: { episode: 1 } }
    const result = frames[0].result as { revision: number; result: { count: number } }
    if (result.revision === 1) {
      assert.equal(result.result.count, 1)
      draft.episodes[0].shots.push(shot(2))
      await save(1)
    }
    return '第一集有 ' + result.result.count + ' 个镜头'
  })
  const home = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    if (home === undefined) delete process.env.HOME
    else process.env.HOME = home
  })
  await f.core(f.dir, '', 'dist/core/main.js').ready
  const save = (base: number) =>
    f.cli(
      'studio',
      f.dir,
      'videopack',
      JSON.stringify({ method: 'save', args: draft }),
      '--revision',
      String(base),
    )
  await save(0)
  const { workspaceId, epoch, modelGeneration } = await f.cli('open', f.dir)
  const query = async (id: string, parent: string | null) => {
    const { snapshot } = await request(f.dir, {
      op: 'chat',
      workspaceId,
      epoch,
      modelGeneration,
      thread: 'review',
      id,
      parent,
      text: '第一集有几个镜头？',
      files: [],
      picks: ['/tools'],
    })
    return snapshot.turns!.at(-1)!.reply
  }
  const stale = await query('before', null)
  assert.match(stale, /已变化[\s\S]*video_summary/)
  assert.doesNotMatch(stale, /第一集有 1 个镜头/)
  assert.match(await query('after', 'before'), /第一集有 2 个镜头[\s\S]*video_summary/)
  assert.equal((await f.cli('call', f.dir, 'video_summary', '{}')).result.revision, 2)
})
