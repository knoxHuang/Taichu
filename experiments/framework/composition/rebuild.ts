import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'

test('a running desktop opens the creation wizard after a rebuild replaces its chunk', async (t) => {
  const f = fixture(t)
  f.env.TAICHU_PI_DIR = 'disabled'
  delete f.env.TAICHU_PI_PORT
  const dist = join(f.home, 'dist')
  fs.cpSync('dist', dist, { recursive: true })
  fs.symlinkSync(resolve('node_modules'), join(f.home, 'node_modules'))
  const assets = join(dist, 'ui/assets')
  const wizard = fs.readdirSync(assets).find((file) => /^PackWizard-.*\.js$/.test(file))
  assert(wizard, 'The build must contain a lazy creation wizard')
  const app = await _electron.launch({
    args: [join(dist, 'desktop/main.js'), '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  let renderer: string | undefined
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(6000)
    await page.locator('.online').waitFor()
    await page.getByRole('button', { name: '展开侧栏', exact: true }).click()
    const requested: string[] = []
    page.on('requestfailed', (request) =>
      requested.push(`${request.failure()?.errorText} ${request.url()}`),
    )
    renderer = fileURLToPath(new URL('.', page.url()))
    // A rebuild removes obsolete hashed chunks from its output directory.
    fs.renameSync(join(assets, wizard), join(assets, 'PackWizard-rebuilt.js'))
    await page.locator('aside').getByRole('button', { name: '创建能力包', exact: true }).click()
    const heading = page.getByRole('heading', { name: '你想创建什么能力？' })
    const failure = page.getByText('页面加载失败。')
    await heading.or(failure).waitFor()
    assert(await heading.isVisible(), requested.join('\n') || 'The creation wizard failed to load')
    await page.getByRole('button', { name: '手动选择模板' }).click()
    await page.getByRole('button', { name: /数据管理/ }).waitFor()
  } finally {
    await app.close()
  }
  assert(renderer && !fs.existsSync(renderer), 'Closing the desktop must release its UI copy')
})
