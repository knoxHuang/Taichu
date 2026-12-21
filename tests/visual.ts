import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { execFileSync, spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { actionHost, testWindow } from './support.ts'
import { once } from 'node:events'

// Capture the selected desktop against an isolated, test-only Core and the same input.
const ref = process.env.TAICHU_VISUAL_REF
if (ref) {
  const base = fs.mkdtempSync('/tmp/taichu-reference-')
  try {
    const tree = join(base, 'source.tar')
    execFileSync('git', [
      'archive',
      '--format=tar',
      '--output=' + tree,
      '--end-of-options',
      ref,
      'src',
      'scripts',
      'package.json',
      'tsconfig.json',
    ])
    execFileSync('tar', ['-xf', tree, '-C', base])
    fs.symlinkSync(resolve('node_modules'), join(base, 'node_modules'))
    execFileSync('npm', ['run', 'build'], { cwd: base, stdio: 'inherit' })
    await captureApp(process.cwd(), await captureApp(base))
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
} else await captureApp(process.cwd())

async function captureApp(root: string, expected?: string) {
  const { workspace } = await import(pathToFileURL(join(root, 'src/core/store.ts')).href)

  // Pin the content, scale and motion. Save only screenshots and their hashes.
  const sizes = [
    [775, 540],
    [1024, 768],
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ]
  const out = fs.mkdtempSync('/tmp/taichu-shots-')
  console.log(out)
  const hashes: Record<string, string> = {}
  // A fresh window per size keeps previous zoom, hover and partially painted tiles out of the next scene.
  for (const [width, height] of sizes) {
    const home = fs.mkdtempSync('/tmp/taichu-visual-')
    const dir = join(home, '山谷')
    fs.mkdirSync(dir)
    const store = workspace(dir, true)
    store.appendTurn({
      id: 'one',
      thread: 'a',
      text: '海报构图',
      reply: '## 山谷\n\n- 远山\n- 暮色',
      files: [],
    })
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: home,
      TAICHU_NODE: process.execPath,
      TAICHU_TEST_WINDOW: testWindow,
    }
    for (const k of Object.keys(env)) if (k.startsWith('TAICHU_PI_')) delete env[k]
    // The selected desktop must speak to its matching Core even across protocol versions.
    const { entry } = actionHost({ home, source: root }, 'first')
    const core = spawn(process.execPath, [entry, dir], {
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const exit = once(core, 'exit')
    try {
      await once(core.stdout!, 'data', { signal: AbortSignal.timeout(8000) })
      const app = await _electron.launch({
        args: [
          join(root, 'dist/desktop/main.js'),
          dir,
          // AppKit's automatic preference changes when mouse hardware or display state changes.
          '-AppleShowScrollBars',
          'Always',
          '--disable-gpu',
          '--force-device-scale-factor=1',
          '--disable-partial-raster',
          '--run-all-compositor-stages-before-draw',
          '--user-data-dir=' + join(home, 'profile'),
        ],
        env: env as Record<string, string>,
      })
      try {
        const p = await app.firstWindow()
        p.setDefaultTimeout(6000)
        const visible = await app.evaluate(({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows()[0]
          win.setFocusable(false)
          return win.isVisible()
        })
        // A historical reference may predate the test window option.
        if (root === process.cwd()) assert.equal(visible, testWindow === 'visible')
        const cdp = await p.context().newCDPSession(p)
        await p.emulateMedia({ reducedMotion: 'reduce' })
        await p.locator('.online').waitFor()
        const hit = (name: string) => p.getByRole('button', { name, exact: true }).click()
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          mobile: false,
          deviceScaleFactor: 1,
        })
        async function capture(scene: string) {
          await p.mouse.move(2, 2)
          await p.evaluate(async () => {
            await document.fonts.ready
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            )
            await Promise.allSettled(document.getAnimations().map((a) => a.finished))
          })
          const key = scene + '-' + width
          const png = await p.screenshot({
            path: join(out, key + '.png'),
            scale: 'css',
            animations: 'disabled',
          })
          assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height])
          hashes[key] = createHash('sha256').update(png).digest('hex')
        }
        await p.locator('.welcome .composer').waitFor()
        await capture('home')
        if (await p.locator('aside').isHidden()) await hit('展开侧栏')
        await hit('海报构图')
        await p.locator('.markdown').waitFor()
        await capture('chat')
        await hit('设置')
        await hit('归档')
        await p.locator('.archivePage').waitFor()
        await capture('archives')
        // Keep the settings backdrop independent of the user's local gateway.
        await app.evaluate(() => {
          const request = globalThis.fetch
          globalThis.fetch = (url, init) =>
            String(url) === 'http://127.0.0.1:3425/api/hello'
              ? Promise.resolve(Response.json({ name: 'magpie' }))
              : request(url, init)
        })
        await hit('模型')
        if (root === process.cwd()) await p.getByText('发现 Magpie', { exact: true }).waitFor()
        await hit('添加模型')
        await capture('dialog')
        await p.keyboard.press('Escape')
        await hit('返回工作台')
        await hit('项目')
        await p.getByLabel('结构化参数').waitFor()
        await p.locator('.workarea .composer').waitFor()
        await capture('project')
        await hit('能力')
        await capture('catalog')
        if (width !== sizes.at(-1)![0]) continue
        fs.writeFileSync(join(out, 'sha.json'), JSON.stringify(hashes, null, 2) + '\n')

        if (expected) {
          const prior = JSON.parse(fs.readFileSync(join(expected, 'sha.json'), 'utf8'))
          assert.deepEqual(Object.keys(hashes), Object.keys(prior))
          const changed = Object.keys(hashes).filter((k) => prior[k] !== hashes[k])
          // Two runs of the unmodified app differed by up to two levels on rounded edges.
          const diffs = await app.evaluate(
            ({ nativeImage }, { expected, out, changed }) =>
              changed.map((key) => {
                const bitmap = (dir: string) =>
                  nativeImage.createFromPath(dir + '/' + key + '.png').toBitmap()
                const a = bitmap(expected),
                  b = bitmap(out)
                if (!a.length || a.length !== b.length) throw Error(key + ' size mismatch')
                let peak = 0,
                  different = 0
                for (let i = 0; i < a.length; i += 4) {
                  const d = Math.max(
                    Math.abs(a[i] - b[i]),
                    Math.abs(a[i + 1] - b[i + 1]),
                    Math.abs(a[i + 2] - b[i + 2]),
                    Math.abs(a[i + 3] - b[i + 3]),
                  )
                  if (d) different++
                  peak = Math.max(peak, d)
                }
                return { key, different, peak }
              }),
            { expected, out, changed },
          )
          console.log('Differing PNGs', diffs)
          assert.deepEqual(
            diffs.filter((d) => d.peak > 2 || d.different > 100),
            [],
          )
        } else {
          const baseline = JSON.parse(
            fs.readFileSync(new URL('./fixtures/workbench-layout.json', import.meta.url), 'utf8'),
          )
          assert.deepEqual(hashes, baseline)
          console.log('Matched PNGs:', Object.keys(hashes).length)
        }
        console.log('captured', Object.keys(hashes).length)
      } finally {
        await app.close()
      }
    } finally {
      core.kill()
      await exit
      fs.rmSync(home, { recursive: true, force: true })
    }
  }
  return out
}
