import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { workspace } from '../src/core/store.ts'
import { fixture, isolatedHost } from './support.ts'

test('Workbench: markdown, rename, pin, persistent archives and empty assets', async (t) => {
  const f = fixture(t)
  fs.mkdirSync(f.dir)
  const store = workspace(f.dir, true)
  const { epoch, workspaceId } = store.snapshot()
  const reply = '## 场景构图\n\n先画山谷。\n\n```js\nconst sky = 1\n```'
  for (const [id, text] of [
    ['a', '山谷构图'],
    ['b', '配色'],
    ['c', '远山参考'],
  ])
    store.appendTurn({ id, thread: id, text, reply, files: [] })
  store.changeThread({
    workspaceId,
    epoch,
    op: 'thread',
    thread: 'c',
    last: 'c',
    archived: false,
    action: 'archive',
  })
  const other = join(f.home, 'other')
  fs.mkdirSync(other)
  workspace(other, true)
  // Pin the empty provider set. The compiled default now includes VideoPack.
  await f.core(f.dir, '', isolatedHost(f).entry).ready
  const profile = join(f.home, 'desk')
  for (const dir of [f.dir, other]) {
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
      env: f.env as Record<string, string>,
    })
    try {
      const p = await app.firstWindow()
      p.setDefaultTimeout(5500)
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBoxSync = () => 1
      })
      const hit = (name: string) => p.getByRole('button', { name, exact: true }).click()
      const shot = async (name: string) => {
        if (process.env.TAICHU_PI_SCREEN)
          await p.screenshot({
            path: join(process.env.TAICHU_PI_SCREEN, name + '.png'),
            scale: 'css',
          })
      }
      await p.locator('.online').waitFor()
      await hit('展开侧栏')
      if (dir === other) {
        await hit('设置')
        await hit('归档')
        await p.getByText('远山参考').waitFor()
        await hit('返回工作台')
        await p.locator('.workspaceChoices').getByText('workspace', { exact: true }).click()
        await p.locator('.threadRow').first().waitFor()
        assert.equal(await p.locator('.threadRow .child').first().innerText(), '山谷分镜')
        continue
      }
      await p.locator('.threadRow').filter({ hasText: '山谷构图' }).hover()
      await hit('会话选项 山谷构图')
      const close = p.getByRole('button', { name: '关闭', exact: true })
      const outline = () => close.evaluate((el) => getComputedStyle(el).outlineStyle)
      assert.equal(await outline(), 'none')
      await p.keyboard.press('Shift+Meta+4')
      assert.ok(await close.evaluate((el) => el === document.activeElement))
      assert.equal(await outline(), 'none')
      await p.keyboard.press('Tab')
      await p.keyboard.press('Shift+Tab')
      assert.equal(await outline(), 'solid')
      await hit('重命名')
      await p.getByLabel('会话名称').fill('山谷分镜')
      await hit('保存名称')
      await p.locator('.threadRow').filter({ hasText: '山谷分镜' }).hover()
      await hit('会话选项 山谷分镜')
      await hit('置顶')
      await hit('山谷分镜')
      await p.locator('.markdown pre code').waitFor()
      assert.equal(await p.locator('.markdown h2').innerText(), '场景构图')
      await p.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text: string) => (document.body.dataset.copied = text) },
        }),
      )
      await hit('复制代码')
      assert.equal((await p.locator('body').getAttribute('data-copied'))?.trim(), 'const sky = 1')
      await shot('messages')
      await hit('编辑消息')
      assert.equal(await p.locator('.composer textarea').inputValue(), '山谷构图')
      await hit('能力')
      await p.locator('.catalog').getByText('尚未接入能力包').waitFor()
      assert.equal(await p.locator('.catalog article,dialog[open]').count(), 0)
      assert.equal(await p.locator('.catalog [role=switch]').count(), 3)
      await p.locator('.packTabs button').filter({ hasText: '内置入口' }).click()
      assert.equal(await p.locator('.libraryScroll h3').count(), 0)
      await p
        .locator('.catalogHeading')
        .getByText(/所有工作区/)
        .waitFor()
      await hit('素材')
      await p.getByText('当前工作区还没有已发布的产物。').waitFor()
      assert.equal(await p.locator('.cards .card').count(), 0)
    } catch (e) {
      console.log((await app.windows()[0].locator('body').innerText()).slice(-300))
      throw e
    } finally {
      await app.close()
    }
  }
})
