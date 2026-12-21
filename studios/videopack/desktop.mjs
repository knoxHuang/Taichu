import assert from 'node:assert/strict'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { testHost } from 'taichu/testing'

const host = await testHost()
try {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', host.dir, '--user-data-dir=' + join(host.home, 'desktop')],
    env: {
      HOME: host.home,
      PATH: process.env.PATH,
      TAICHU_NODE: process.execPath,
      TAICHU_PI_DIR: 'disabled',
      TAICHU_TEST_WINDOW: process.env.TAICHU_TEST_WINDOW === 'visible' ? 'visible' : 'hidden',
    },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    const openStudio = async () => {
      await page.locator('.online').waitFor()
      const expand = page.getByRole('button', { name: '展开侧栏', exact: true })
      if (await expand.isVisible()) await expand.click()
      await page.locator('aside .capLinks').getByText('短剧制作').click()
    }
    await openStudio()
    await page.getByLabel('剧名', { exact: true }).fill('独立工作台')
    await page.getByRole('button', { name: '创建工程', exact: true }).click()
    const title = page.locator('.vp-top').getByText('独立工作台', { exact: true })
    await title.waitFor()
    const saved = await host.read('videopack')
    assert.equal(saved.project.name, '独立工作台')
    await page.reload()
    await page.locator('.online').waitFor()
    if (!(await title.isVisible())) await openStudio()
    await title.waitFor()
    assert.deepEqual(await host.read('videopack'), saved)
    console.log('VideoPack desktop OK: create, Core readback and reload')
  } finally {
    await app.close()
  }
} finally {
  await host.close()
}
