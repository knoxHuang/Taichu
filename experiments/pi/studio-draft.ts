// Real, direct Pi + MLX. The driver accepts the displayed diff in the unified conversation.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
      })
      const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
      const field = page.getByLabel(video ? '时长 · 秒' : '节目音量', { exact: true })
      const enter = async () => {
        await page.locator('.online').waitFor()
        await hit('展开侧栏')
        await page
          .locator('aside .capLinks')
          .getByText(video ? '短剧制作' : '播客', { exact: true })
          .click()
        if (video) await hit('分镜')
        await field.waitFor()
      }
      await enter()
      const input = page.getByLabel('对话消息', { exact: true })
      assert.equal(await page.locator('.draftEdit').count(), 0)
      assert.equal(await input.count(), 1)
      await input.fill('未发送的对话草稿')
      const split = page.getByRole('separator', { name: '调整太初对话宽度' })
      const width = () => page.locator('.assistant').evaluate((el) => el.clientWidth)
      const originalWidth = await width()
      await split.press('ArrowLeft')
      assert.equal(await width(), originalWidth + 24)
      await split.press('Enter')
      await hit('专注模式')
      assert(!(await input.isVisible()))
      await page.keyboard.press('Escape')
      await input.waitFor()
      await hit('收起太初对话')
      await hit('展开太初对话')
      assert.equal(await input.inputValue(), '未发送的对话草稿')
      const adjust = async () => {
        await page.locator('.selectionChip').waitFor()
        await input.fill('')
        await hit('查看编辑选区')
        assert.match(
          await page.locator('.contextPanel').innerText(),
          video ? /当前镜头时长 6 秒/ : /节目音量 60 点/,
        )
        await page.keyboard.press('Escape')
        const example = video ? '再缩短一秒' : '再降低 10'
        await page.locator('.selectionExamples').getByText(example, { exact: true }).click()
        assert.equal(await input.inputValue(), example)
        await input.press('Enter')
        const decision = page.locator('.studioDecision')
        await decision.or(page.locator('.chatError')).first().waitFor({ timeout: 95000 })
        assert.match(await decision.innerText(), video ? /6 → 5 秒/ : /60 → 50 点/)
        assert.equal(await field.inputValue(), video ? '6' : '60')
        if (process.env.TAICHU_PI_SCREEN) {
          await page.waitForTimeout(350)
          await page.screenshot({
            path: join(process.env.TAICHU_PI_SCREEN, id + '-decision.png'),
            scale: 'css',
          })
        }
        await hit('确认预览')
        await page.locator('.messages .streaming').waitFor({ state: 'hidden', timeout: 95000 })
        const reply = await page.locator('.messages .answer').last().innerText()
        t.diagnostic(local.agent.model + ' ' + reply)
        assert.match(reply, /已核对预览[\s\S]*adjust_draft/)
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
      await hit('撤销本次调整')
      if (!video && (await page.locator('.capLinks').getByText('短剧制作').count())) {
        const thread = f.manifest().turns.at(-1).thread
        await f.cli('studio', f.dir, 'videopack', JSON.stringify({ method: 'save', args: film }))
        await input.fill('再缩短一秒')
        await hit('短剧制作')
        await hit('分镜')
        await page.locator('.selectionChip').filter({ hasText: '镜头 01' }).waitFor()
        assert.equal(await input.inputValue(), '再缩短一秒')
        await input.press('Enter')
        await page
          .locator('.studioDecision')
          .filter({ hasText: '4 → 3 秒' })
          .waitFor({ timeout: 95000 })
        await hit('播客')
        await page.locator('.selectionChip').filter({ hasText: '节目音量' }).waitFor()
        await page.locator('.messages article:not(.streaming)').nth(1).waitFor({ timeout: 95000 })
        assert.equal(f.manifest().turns.at(-1).thread, thread)
        assert.match(f.manifest().turns.at(-1).reply, /目标.*变/)
        assert.equal((await f.cli('studio', f.dir, 'videopack', '{"method":"state"}')).revision, 1)
      }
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
      t.diagnostic(
        'Previous host → current host → previous host: original command replay and both saved versions verified',
      )
    }
  })
}

// Hold the inline decision across user edits; never grant permission in the tool payload.
test('VideoPack: a pending approval cannot follow a selection, manual edit or save', async (t) => {
  const { f, requests } = await model(t, (frames, tools, prompt) => {
    assert.doesNotMatch(prompt, /PRIVATE/)
    if (prompt.includes('只读')) {
      assert.deepEqual(tools, ['read_draft'])
      return frames.length ? '已读取' : { name: 'read_draft', args: {} }
    }
    assert.deepEqual(tools.sort(), ['adjust_draft', 'read_draft'])
    if (frames.length) return '已保存'
    if (prompt.endsWith('将原声音量减少 10 个百分点')) {
      assert.match(prompt, /"recent":"gain"/)
      return { name: 'adjust_draft', args: { property: 'gain', mode: 'subtract', amount: 10 } }
    }
    // A difference of 3 would also yield 3 seconds. It must not satisfy a set request.
    const amount = prompt.endsWith('设为 3 秒')
      ? 3
      : prompt.endsWith('减少 7 秒')
        ? 7
        : prompt.endsWith('减少 0.02 秒')
          ? 0.02
          : 1
    return {
      name: 'adjust_draft',
      args: {
        property: prompt.endsWith('减少 2 秒') ? 'gain' : 'duration',
        mode: 'subtract',
        amount,
      },
    }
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
    })
    const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
    await hit('展开侧栏')
    await page.locator('aside .workspaceItem').click()
    await hit('分镜')
    const field = page.getByLabel('时长 · 秒', { exact: true })
    await field.fill('6')
    const send = async (text: string) => {
      const input = page.getByLabel('对话消息', { exact: true })
      await page.locator('.selectionChip').waitFor()
      await input.fill(text)
      await input.press('Enter')
    }
    for (const text of [
      '只读，当前时长是多少？',
      '时长减少 7 秒',
      '时长减少 0.02 秒',
      '把时长设为 3 秒',
    ]) {
      const n = f.manifest().turns?.length ?? 0
      await send(text)
      await page.locator('.messages article:not(.streaming)').nth(n).waitFor()
      const receipt = requests.at(-1)![0]
      if (text.startsWith('只读'))
        assert.deepEqual(receipt.result, {
          recent: 'duration',
          properties: [{ property: 'duration', label: '当前镜头时长', value: 6, unit: '秒' }],
        })
      else assert.equal(receipt.error, 'ACTION_INPUT')
      assert.equal(await field.inputValue(), '6')
    }
    // Pi rejects a property outside the advertised enum before a tool dispatch.
    const before = f.manifest().turns.length
    await send('时长减少 2 秒')
    await page.locator('.chatError').filter({ hasText: '工具未完成' }).waitFor()
    assert.deepEqual(requests.at(-1), [])
    assert.equal(f.manifest().turns.length, before)
    assert.equal(await field.inputValue(), '6')
    for (const mode of ['deny', 'remove', 'edit', 'select', 'save']) {
      const n = f.manifest().turns?.length ?? 0
      await send('再缩短一秒')
      await page.locator('.studioDecision').waitFor()
      if (mode === 'deny') await hit('拒绝')
      if (mode === 'remove') {
        await hit('移除当前选区')
        await hit('关联当前选区')
      }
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
      await page.locator('.studioDecision').waitFor({ state: 'hidden' })
      await page.locator('.messages article:not(.streaming)').nth(n).waitFor()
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

    const path = join(f.home, 'sound.mp4')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=teal:s=320x180:r=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '6',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      path,
    ])
    const call = (method: string, ...args: string[]) =>
      f.cli('studio', f.dir, 'videopack', JSON.stringify({ method }), ...args)
    const imported = await call('import', '--file', path)
    for (let i = 0; i < 50; i++) {
      const state = await call('state')
      const job = state.jobs.find((j: { id: string }) => j.id === imported.job)
      if (job.phase === 'ready') {
        film.episodes[0].shots[0].media = job.media
        break
      }
      assert(!['failed', 'unknown'].includes(job.phase), job.detail)
      await page.waitForTimeout(150)
    }
    assert(film.episodes[0].shots[0].media)
    await save()
    page.once('dialog', (d) => d.accept())
    await hit('读取新版本')
    const gain = page.getByLabel('原声', { exact: true })
    await gain.waitFor()
    await field.fill('6')
    await gain.fill('80')
    const count = requests.length
    await send('再小一点')
    await page
      .locator('.messages .answer')
      .filter({ hasText: '原声音量减少多少个百分点' })
      .waitFor()
    assert.equal(requests.length, count)
    await send('10 个百分点')
    await page.locator('.studioDecision').filter({ hasText: '80 → 70 %' }).waitFor()
    assert.equal(await gain.inputValue(), '80')
    await hit('确认预览')
    await page.getByRole('button', { name: '撤销本次调整' }).waitFor()
    assert.equal(await gain.inputValue(), '70')
    assert.equal(await field.inputValue(), '6')
    assert.deepEqual(requests.at(-1)![0].result, {
      properties: [
        { property: 'duration', label: '当前镜头时长', value: 6, unit: '秒' },
        { property: 'gain', label: '原声音量', value: 70, unit: '%' },
      ],
      recent: 'gain',
    })
    await hit('撤销本次调整')
    assert.equal(await gain.inputValue(), '80')
    assert.equal(await field.inputValue(), '6')
    assert.deepEqual((await call('state')).project, film)
  } catch (error) {
    t.diagnostic((await (await app.firstWindow()).locator('body').innerText()).slice(-1200))
    t.diagnostic(JSON.stringify(requests.slice(-2)))
    throw error
  } finally {
    await app.close()
  }
})
