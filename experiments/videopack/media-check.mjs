// Check the packaged media protocol on disposable bytes, including warm ranges and a revoked URL.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
import { deliveryRender } from '../../dist/shared/video.js'
import { assetUrl } from '../../dist/shared/studio.js'
import { request } from '../../dist/shared/client.js'
const root = mkdtempSync('/tmp/vp-opened-')
console.log(root)
const dir = join(root, 'copy')
cpSync(process.argv[2], dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
process.env.TAICHU_PI_DIR = 'disabled'
await control(dir, async ({ read, call, s, scope }) => {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  try {
    const state = await read()
    const ep = state.project.episodes[0]
    const job = deliveryRender(state, ep)
    const url = assetUrl(scope, job.media)
    const path = join(dir, '.taichu-studios/videopack/media', job.media + '.mp4')
    const original = readFileSync(path)
    const page = await app.firstWindow()
    page.setDefaultTimeout(9000)
    await page.locator('.online').waitFor()
    const range = async (a, b) =>
      app.evaluate(
        async ({ net }, { url, a, b }) => {
          const response = await net.fetch(url, { headers: { Range: 'bytes=' + a + '-' + b } })
          return [response.status, Array.from(new Uint8Array(await response.arrayBuffer()))]
        },
        { url, a, b },
      )
    const check = async (k) =>
      assert.deepEqual(await range(k, k + 99), [206, [...original.subarray(k, k + 100)]])
    const start = performance.now()
    await check(0)
    const next = performance.now()
    for (let n = 0; n < 12; n++) await check(5000 * n)
    console.log('cold ms', next - start, 'warm mean ms', (performance.now() - next) / 12)
    assert.equal((await range(original.length, original.length + 1))[0], 416)
    await page.getByRole('button', { name: '短剧制作', exact: true }).click()
    await page.locator('.vp-top').getByRole('button', { name: '审片', exact: true }).click()
    await page.getByText('人工复审 · 记录整集意见').waitFor()
    await page.locator('.vp-player video').evaluate((v) => {
      v.currentTime = 3
    })
    await page.waitForFunction(() => document.querySelector('.vp-player video').readyState >= 2)
    const broken = Buffer.from(original)
    broken[broken.length - 1] ^= 1
    chmodSync(path, 0o600)
    writeFileSync(path, broken)
    assert.notEqual((await range(0, 99))[0], 206)
    assert.equal((await page.locator('.vp-player video').getAttribute('src')).split('?')[0], url)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.getByText(/尚未核对回放文件/).waitFor()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(900)
    console.log(
      'reopen',
      await page
        .locator('.vp-player video')
        .evaluate((v) => [v.readyState, v.error?.message, v.currentSrc]),
    )
    await page.getByText('无法读取此版视频，请在素材中核对文件。').waitFor()
    assert.equal(await page.getByText('人工复审 · 记录整集意见').count(), 0)
    await assert.rejects(
      call('reviewCut', { episode: ep.id, render: job.id, previous: null, reason: '损坏对照' }),
      /BAD_OUTPUT/,
    )
    await assert.rejects(call('deliver', { id: job.media }, join(root, 'bad.mp4')), /BAD_OUTPUT/)
    writeFileSync(path, original)
    await check(500)
    await request(dir, {
      op: 'toggle',
      workspaceId: s.workspaceId,
      generation: scope.generation,
      enable: false,
    })
    assert.notEqual((await range(0, 99))[0], 206)
    console.log('PASS warm ranges, seek, equal length corruption, focus, repair and revocation')
  } finally {
    await app.close()
  }
})
