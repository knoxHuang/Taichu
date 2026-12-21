import { test } from 'node:test'
import { fixture, controlHost, controlSpec } from '../../../tests/support.ts'
import { request } from '../../../src/shared/client.ts'
import { workspace } from '../../../src/core/store.ts'
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'

test('real workspace lists, pinned controls and groups', async (t) => {
  const f = fixture(t),
    old = process.env.HOME
  process.env.HOME = f.home
  t.after(() => {
    process.env.HOME = old
  })
  delete f.env.TAICHU_PI_DIR
  const profile = join(f.home, 'profile')
  const rows = []
  for (let i = 1; i <= 40; i++) {
    const name = i === 1 ? f.dir : join(f.home, '工作区' + i)
    fs.mkdirSync(name)
    const root = fs.realpathSync(name)
    const w = workspace(root, true)
    const { directory, workspaceId } = w.snapshot()
    rows.push({ directory, workspaceId })
    if (i === 1)
      for (let j = 1; j <= 100; j++)
        w.appendTurn({
          id: 'ask' + j,
          thread: 'thread' + j,
          text: '讨论 ' + j,
          reply: '答复 ' + j,
          files: [],
        })
  }
  fs.mkdirSync(profile)
  fs.writeFileSync(join(profile, 'taichu-recent.json'), JSON.stringify(rows))
  const { entry } = controlHost(
    f,
    Array.from({ length: 60 }, (_, i) => controlSpec('control' + i)),
  )
  await f.core(f.dir, '', entry).ready
  let s = (await request(f.dir, { op: 'open' })).snapshot
  for (let i = 1; i <= 57; i++) {
    s = (
      await request(f.dir, {
        op: 'library',
        workspaceId: s.workspaceId,
        epoch: s.epoch,
        version: s.library!.version,
        action: {
          type: 'create',
          enable: true,
          pack: { id: 'pack-' + i, kind: 'doc', name: '工作笔记 ' + i, parts: [], purpose: '' },
        },
      })
    ).snapshot
  }
  const out = fs.mkdtempSync('/tmp/taichu-visible-')
  console.log(out)
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + profile],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(5000)
    await page.locator('.online').waitFor()
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    const nav = (name: string) =>
      page.locator('aside').getByRole('button', { name, exact: true }).click()
    await nav('能力')
    assert.equal(await page.locator('.capLinks button').count(), 57)
    assert.equal(await page.locator('.workspaceRow, .workspaceChoices > button').count(), 40)
    assert.equal(await page.locator('.threadRow').count(), 100)
    for (const [w, h] of [
      [1280, 800],
      [980, 610],
      [775, 540],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setSize(w, h),
        [w, h],
      )
      await page.waitForFunction((w) => innerWidth === w, w)
      await page.locator('.packTabs button').filter({ hasText: '专业能力' }).click()
      assert.equal(await page.locator('.catalog article').count(), 60)
      assert.equal(await page.locator('.libraryScroll h3').count(), 0)
      const data = await page.evaluate(() =>
        [...document.querySelectorAll('.workspaceChoices,.capLinks,.sessions,.libraryScroll')].map(
          (el) => {
            el.scrollTop = el.scrollHeight
            return [
              el.className,
              el.clientHeight,
              el.scrollTop,
              el.scrollWidth - el.clientWidth,
            ] as const
          },
        ),
      )
      console.log(w, data)
      assert(
        data.every(([, height, offset, overflow]) => height > 25 && offset > 0 && overflow < 2),
      )
      await page.screenshot({ path: join(out, w + '.png'), scale: 'css', animations: 'disabled' })
    }
    for (const name of ['能力列表', '工作区列表', 'workspace']) {
      await nav(name)
      assert.equal(await page.locator('dialog[open],.popup').count(), 0)
      await nav(name)
    }
    const positions = () =>
      page
        .locator('.workspaceChoices,.capLinks,.sessions')
        .evaluateAll((els) => els.map((el) => el.scrollTop))
    const offsets = await positions()
    assert(offsets.every((offset) => offset > 0))
    await nav('搜索')
    const search = page.getByRole('combobox', { name: '侧栏搜索' })
    const results = page.getByRole('listbox', { name: '搜索结果' })
    const selected = results.getByRole('option', { selected: true })
    await search.fill('工作')
    assert.deepEqual(
      await results
        .getByRole('group')
        .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))),
      ['能力', '工作区'],
    )
    await page.screenshot({ path: join(out, 'search.png'), scale: 'css', animations: 'disabled' })
    await search.press('ArrowUp')
    assert.equal(await selected.innerText(), '工作区40')
    assert(await results.evaluate((el) => el.scrollTop > 0 && el.scrollWidth === el.clientWidth))
    await search.press('ArrowDown')
    assert.match(await selected.innerText(), /工作笔记/)
    await search.press('Escape')
    assert.deepEqual(await positions(), offsets)
    await page.keyboard.press('Meta+k')
    await search.fill('工作区40')
    await search.press('Enter')
    await page.locator('.workspaceRow').getByText('工作区40').waitFor()
    assert.equal(await page.locator('.capLinks button').count(), 1)
  } finally {
    await app.close()
  }
})
