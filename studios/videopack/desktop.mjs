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
    const surface = page.locator('.future-workbench')
    await surface.getByRole('button', { name: '凌晨四点的回信', exact: true }).click()
    await surface.getByRole('button', { name: '新建项目', exact: true }).click()
    await surface.getByLabel('项目名称').fill('独立工作台')
    await surface.getByRole('button', { name: '创建', exact: true }).click()
    const title = surface.getByRole('button', { name: '独立工作台', exact: true })
    await title.waitFor()
    await surface.getByRole('button', { name: '保存', exact: true }).click()
    await surface.getByText('已保存到太初工作区', { exact: true }).waitFor()
    const saved = await host.read('videopack')
    assert.equal(saved.project.name, '独立工作台')
    assert.equal(saved.project.workbench.projects[0].name, '独立工作台')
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
