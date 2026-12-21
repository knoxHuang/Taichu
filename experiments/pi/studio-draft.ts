// Real, direct Pi + MLX. The only simulated user decision is accepting the displayed diff.
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { _electron } from 'playwright-core'
import { fixture } from '../../tests/support.ts'
import { project, shot } from '../../src/shared/video.ts'
import { runtime } from '../../src/shared/piRuntime.ts'
import { model } from '../../tests/fixtures/toolModel.ts'

const podcast = process.env.TAICHU_PODCAST_APP
for (const id of podcast ? ['videopack', 'podcast'] : ['videopack']) {
  test(id + ': unsaved manual input → live preview → undo → save and reopen', async (t) => {
    const local = runtime()
    assert(local?.nativeTools)
    const video = id === 'videopack'
    const root = video ? process.cwd() : resolve(podcast!)
    const f = fixture(t)
    const previous = video && process.env.TAICHU_PREVIOUS_APP
    const start = async (dir: string) => {
      const core = f.core(f.dir, '', join(dir, 'dist/core/main.js'))
      await core.ready
      return core
    }
    let core = await start(previous || root)
    const film = project('草稿交接')
    film.episodes[0].shots.push(shot(1), shot(2))
    const original = video ? film : { volume: 75 }
    const state = () => f.cli('studio', f.dir, id, '{"method":"state"}')
    const save = () =>
      f.cli(
        'studio',
        f.dir,
        id,
        JSON.stringify({ method: 'save', args: original }),
        '--id',
        'initial',
        '--revision',
        '0',
      )
    await save()
    const saved = await state()
    assert.equal(saved.revision, 1)
    assert.deepEqual(saved.project, original)
    if (previous) {
      core.child.kill()
      await core.exit
      core = await start(root)
      assert((await save()).replayed)
      assert.deepEqual(await state(), saved)
    }
    assert(
      !(await f.cli('tools', f.dir)).some((op: { name: string }) => op.name.endsWith('_draft')),
    )
    await f.rejects('MISSING', 'call', f.dir, 'adjust_draft', '{"mode":"subtract","amount":1}')
    const app = await _electron.launch({
      args: [
        join(root, 'dist/desktop/main.js'),
        f.dir,
        '--user-data-dir=' + join(f.home, 'profile'),
      ],
      env: f.env as Record<string, string>,
    })
    const page = await app.firstWindow()
    try {
      page.setDefaultTimeout(9000)
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBoxSync = () => 1
        dialog.showMessageBox = async (
          _win: unknown,
          opts?: import('electron').MessageBoxOptions,
        ) => {
          const ok = opts?.buttons?.[1] === '应用到草稿' && opts.defaultId === 0
          if (ok) Object.assign(globalThis, { diff: opts.detail })
          return { response: ok ? 1 : 0, checkboxChecked: false }
        }
      })
      const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
      const field = page.getByLabel(video ? '时长 · 秒' : '节目音量', { exact: true })
      const enter = async () => {
        await page.locator('.online').waitFor()
        await hit('展开侧栏')
        await page.locator('aside .workspaceItem').click()
        if (video) await hit('分镜')
        await field.waitFor()
      }
      await enter()
      const input = page.locator('.draftEdit input')
      const adjust = async () => {
        await input.fill(video ? '再缩短一秒' : '再降低 10')
        await hit('试调')
        const status = page.locator('.draftEdit [role=status]')
        await status.filter({ hasNotText: '正在核对' }).waitFor({ timeout: 95000 })
        const reply = await status.innerText()
        t.diagnostic(local.agent.model + ' ' + reply)
        assert.match(reply, /已核对预览[\s\S]*adjust_draft/)
        assert.match(
          await app.evaluate(() => Reflect.get(globalThis, 'diff')),
          video ? /6 → 5 秒/ : /60 → 50 点/,
        )
        assert.equal(await field.inputValue(), video ? '5' : '50')
      }
      assert.equal(await field.inputValue(), video ? '4' : '75')
      await field.fill(video ? '6' : '60')
      await adjust()
      assert.deepEqual(await state(), saved)
      if (process.env.TAICHU_PI_SCREEN)
        await page.screenshot({
          path: join(process.env.TAICHU_PI_SCREEN, id + '.png'),
          scale: 'css',
        })
      if (video) await page.getByTitle('撤销', { exact: true }).click()
      else await hit('撤销')
      assert.equal(await field.inputValue(), video ? '6' : '60')
      await adjust()
      if (video) await page.getByTitle('保存工程').click()
      else await hit('保存')
      await page.getByText('已保存', { exact: true }).first().waitFor()
      await page.reload()
      await enter()
      assert.equal(await field.inputValue(), video ? '5' : '50')
      const committed = await state()
      assert.equal(committed.revision, 2)
      film.episodes[0].shots[0].frames = 125
      assert.deepEqual(committed.project, video ? film : { volume: 50 })
    } catch (e) {
      t.diagnostic((await page.locator('body').innerText()).slice(-1100))
      throw e
    } finally {
      await app.close()
    }
    if (previous) {
      const latest = await state()
      core.child.kill()
      await core.exit
      await start(previous)
      assert.deepEqual(await state(), latest)
      t.diagnostic('Host 3 → 4 → 3: original command replay and both saved versions verified')
    }
  })
}

// Hold the native decision across user edits; never grant permission in the tool payload.
test('VideoPack: a pending approval cannot follow a selection, manual edit or save', async (t) => {
  const { f, requests } = await model(t, (frames, tools, prompt) => {
    assert.doesNotMatch(prompt, /PRIVATE/)
    if (prompt.includes('只读')) {
      assert.deepEqual(tools, ['read_draft'])
      return frames.length ? '读数 ' + frames[0].result!.value : { name: 'read_draft', args: {} }
    }
    assert.deepEqual(tools.sort(), ['adjust_draft', 'read_draft'])
    if (frames.length) return '已保存'
    const amount = prompt.includes('越界') ? 7 : prompt.includes('半帧') ? 0.02 : 1
    return { name: 'adjust_draft', args: { mode: 'subtract', amount } }
  })
  await f.core(f.dir, '', 'dist/core/main.js').ready
  const film = project('PRIVATE')
  film.episodes[0].shots.push(shot(1), shot(2))
  const save = () =>
    f.cli('studio', f.dir, 'videopack', JSON.stringify({ method: 'save', args: film }))
  await save()
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(7000)
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
      dialog.showMessageBox = async (
        _win: unknown,
        options?: import('electron').MessageBoxOptions,
      ) => {
        if (options?.buttons?.[1] !== '应用到草稿') throw Error('Unexpected approval')
        return new Promise((resolve) => {
          Object.assign(globalThis, {
            decide: (response: number) => {
              Reflect.deleteProperty(globalThis, 'decide')
              resolve({ response, checkboxChecked: false })
            },
          })
        })
      }
    })
    const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await hit('展开侧栏')
    await page.locator('aside .workspaceItem').click()
    await hit('分镜')
    const field = page.getByLabel('时长 · 秒', { exact: true })
    await field.fill('6')
    const send = async (text: string) => {
      await page.locator('.draftEdit input').fill(text)
      await hit('试调')
    }
    for (const text of ['只读，当前时长是多少？', '越界', '半帧']) {
      await send(text)
      await page.locator('.draftEdit [role=status]').filter({ hasNotText: '正在核对' }).waitFor()
      const receipt = requests.at(-1)![0]
      if (text.startsWith('只读')) assert.equal(receipt.result?.value, 6)
      else assert.equal(receipt.error, 'ACTION_INPUT')
      assert.equal(await field.inputValue(), '6')
    }
    for (const mode of ['deny', 'edit', 'select', 'save']) {
      const n = f.manifest().turns?.length ?? 0
      await send('再缩短一秒')
      for (let i = 0; i < 150; ++i) {
        if (await app.evaluate(() => Reflect.has(globalThis, 'decide'))) break
        await page.waitForTimeout(30)
      }
      assert(await app.evaluate(() => Reflect.has(globalThis, 'decide')))
      if (mode === 'edit') {
        await field.fill('8')
        await field.fill('6')
      }
      if (mode === 'select') await page.locator('.vp-row').nth(1).click()
      if (mode === 'save') {
        film.name = '新稿'
        await save()
        await page.getByText(/其他入口已保存/).waitFor()
      }
      await app.evaluate(
        (_, response) => Reflect.get(globalThis, 'decide')(response),
        mode === 'deny' ? 0 : 1,
      )
      await page.getByRole('button', { name: '停止回复', exact: true }).waitFor({ state: 'hidden' })
      assert.equal(f.manifest().turns.length, n + 1)
      assert.doesNotMatch(f.manifest().turns.at(-1).reply, /已核对预览|已保存/)
      assert.equal(requests.at(-1)![0].error, mode === 'deny' ? 'DENIED' : 'CHANGED')
      assert.equal(await field.inputValue(), mode === 'select' || mode === 'save' ? '4' : '6')
      t.diagnostic(mode + ' → ' + requests.at(-1)![0].error)
    }
    const persisted = await f.cli('studio', f.dir, 'videopack', '{"method":"state"}')
    assert.equal(persisted.revision, 2)
    assert.deepEqual(persisted.project, film)
    await page.locator('.vp-row').first().click()
    assert.equal(await field.inputValue(), '6')
  } finally {
    await app.close()
  }
})
