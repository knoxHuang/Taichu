// Run from the repository root after npm run build. No model or media calls.
import { _electron } from 'playwright-core'
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { fixture, controlHost, controlSpec } from '../../../tests/support.ts'
import { bundleActions } from '../../../scripts/bundle-actions.ts'

const out = fs.mkdtempSync('/tmp/taichu-nav-desktop-')
console.log(out)
for (const mixed of [0, 1, 2]) {
  let cleanup, app
  const f = fixture({
    after(fn) {
      cleanup = fn
    },
  })
  f.env.TAICHU_PI_DIR = 'disabled'
  try {
    let entry = 'dist/core/main.js'
    if (mixed) {
      const controls = mixed === 1 ? ['control'] : ['movie-control', 'game-control']
      const host = controlHost(
        f,
        controls.map((id) => controlSpec(id)),
      )
      fs.cpSync('src/core/packs/videopack', join(host.root, 'videopack'), { recursive: true })
      bundleActions(f.home, ['videopack', ...controls])
      entry = host.entry
    }
    const profile = join(f.home, 'profile')
    fs.mkdirSync(profile)
    const dir = join(f.home, '留灯')
    const other = join(f.home, '一滴')
    await f.core(dir, '', entry).ready
    await f.core(other, '', entry).ready
    const { workspaceId } = JSON.parse(fs.readFileSync(join(other, 'workspace.taichu.json')))
    fs.writeFileSync(
      join(profile, 'taichu-recent.json'),
      JSON.stringify([{ directory: fs.realpathSync(other), workspaceId }]),
    )
    app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
      env: f.env,
    })
    const p = await app.firstWindow()
    p.setDefaultTimeout(5500)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 720))
    const button = (name) => p.getByRole('button', { name, exact: true })
    const shot = async (name) => {
      await p.mouse.move(20, 12)
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      await p.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect.getComputedTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {})),
        ),
      )
      await p.screenshot({ path: join(out, name + '.png'), scale: 'css' })
      console.log(name, (await p.locator('body').innerText()).replaceAll('\n', ' | ').slice(0, 400))
    }
    await button('短剧制作').waitFor()
    if (mixed) {
      await button('能力').click()
      await button('进入短剧制作').waitFor()
      const catalog = p.locator('.catalog')
      const buttons = catalog.getByRole('button', { name: '进入参数面板' })
      assert.equal(await buttons.count(), mixed)
      assert.equal(await catalog.locator('article').count(), mixed + 1)
      assert.equal(await catalog.locator('.desk,.inspector,.viewer').count(), 0)
      assert.equal(await p.locator('aside').getByText('参数面板').count(), 0)
      await shot(mixed === 1 ? 'mixed' : 'duplicate')
      console.log('catalog', await buttons.allInnerTexts())
      if (mixed === 2) {
        await button('搜索').click()
        await p.getByPlaceholder('搜索工作区、对话、草稿、素材或能力').fill('参数面板')
        assert.deepEqual((await p.locator('.result').allInnerTexts()).sort(), [
          '参数面板 · game-control',
          '参数面板 · movie-control',
        ])
        await p.keyboard.press('Escape')
        const slider = p.getByRole('slider', { name: '数值', disabled: false })
        for (const [index, value] of [
          [0, '1'],
          [1, '1'],
          [0, '2'],
          [1, '3'],
        ]) {
          await catalog
            .getByRole('article', { name: index === 0 ? /movie-control/ : /game-control/ })
            .getByRole('button', { name: '进入参数面板' })
            .click()
          await slider.waitFor()
          console.log('panel', index, await slider.inputValue())
          assert.equal(await slider.inputValue(), value)
          if (value === '1') {
            for (let step = 0; step <= index; step++) {
              await slider.press('ArrowRight')
              await p
                .locator('.viewer:visible')
                .getByText('数值 ' + (step + 2), { exact: true })
                .waitFor()
            }
          }
          await button('能力').click()
        }
      }
      continue
    }
    await shot('home')
    await button('收起侧栏').click()
    await shot('collapsed')
    await p.locator('.top .workspace').click()
    await p.locator('.picker').getByText('一滴').click()
    await p.locator('.top .workspace').getByText('一滴').waitFor()
    await shot('switched')
    await button('展开侧栏').click()
    await button('切换工作区').click()
    await p.locator('.picker').getByText('留灯').click()
    await p.locator('.workspaceRow').getByText('留灯').waitFor()
    await button('短剧制作').click()
    await p.getByText('开始一部短剧').waitFor()
    await shot('studio')
    await button('首页').click()
    await button('搜索').click()
    await p.getByPlaceholder('搜索工作区、对话、草稿、素材或能力').fill('短剧制作')
    console.log('search', await p.locator('.searchResults').innerText())
    await p.locator('.searchResults').getByText('短剧制作').click()
    await p.getByText('开始一部短剧').waitFor()
    await button('首页').click()
    await button('能力').click()
    await button('停用').waitFor()
    await shot('catalog')
    await p.locator('summary').click()
    await shot('details')
    for (const [action, next, enabled] of [
      ['停用', '启用', false],
      ['启用', '停用', true],
    ]) {
      await button(action).click()
      await button(next).waitFor()
      const nav = p.locator('.nav [aria-label="短剧制作"]')
      assert.equal(await nav.count(), Number(enabled))
      assert.equal(await button('进入短剧制作').isEnabled(), enabled)
      await shot(enabled ? 'enabled' : 'disabled')
    }
    await button('进入短剧制作').click()
    await p.getByText('开始一部短剧').waitFor()
    await button('首页').click()
    await button('切换工作区').click()
    await p.locator('.picker').getByText('临时对话').click()
    await button('短剧制作').waitFor({ state: 'detached' })
    await button('能力').click()
    await p.getByText('尚未接入能力包').waitFor()
    await shot('temporary')
  } finally {
    await app?.close()
    await cleanup()
  }
}
