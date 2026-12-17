// A disposable copy of series.mjs output. Crash only this test Core after receipt #2.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { fixture } from '../../tests/support.ts'
import { control } from './control.mjs'
import { deliveryVersion } from '../../dist/shared/video.js'
import { request } from '../../dist/shared/client.js'
import { selection, studioRead } from '../../dist/shared/studioClient.js'
const root = fs.mkdtempSync('/tmp/taichu-batch-')
console.log(root)
const dir = join(root, 'series'),
  folder = join(root, 'delivery')
fs.mkdirSync(folder)
fs.cpSync(join(resolve(process.argv[2]), 'series'), dir, { recursive: true })
const sha = (path) => createHash('sha256').update(fs.readFileSync(path)).digest('hex')
const out = (f) => join(folder, f.name)
const picks = []
let groups, before
process.env.TAICHU_PI_DIR = 'disabled'
await control(dir, async ({ read, call, task }) => {
  const original = await read()
  const p = structuredClone(original.project)
  const old = p.episodes.map((e) => original.jobs.find((j) => deliveryVersion(original, e.id, j)))
  for (const [i, e] of p.episodes.slice(0, 2).entries()) {
    e.shots[0].caption = ['船开了，他没来。', '三年前，我要离开。'][i].replace('，', '……')
    e.shots[0].captionFrames = 60
  }
  await call('save', p)
  const fresh = []
  for (const e of p.episodes.slice(0, 2)) {
    fresh.push(
      await task('render', {
        episode: e.id,
        draft: false,
        fit: 'cover',
        burn: false,
        review: true,
      }),
    )
  }
  before = await read()
  for (const [i, e] of p.episodes.entries()) {
    if (i < 2) {
      assert.notEqual(old[i].sidecar, fresh[i].sidecar)
      assert.notEqual(old[i].media, fresh[i].media)
    }
    picks.push({ episode: e.id, render: i === 0 ? fresh[i].id : old[i].id, subtitles: i !== 2 })
  }
  groups = (await call('deliveryPlan', picks)).delivery
  assert.deepEqual(
    groups.flatMap((g) => g.files.map((f) => f.id)),
    [fresh[0].media, fresh[0].sidecar, old[1].media, old[1].sidecar, old[2].media],
  )
  assert.deepEqual(groups[0].evidence.cues[0], [6, 66])
  assert.deepEqual(groups[1].evidence.cues[0], [6, 72])
  await assert.rejects(call('deliveryPlan', [picks[0], picks[0]]))
  await assert.rejects(call('deliveryPlan', [{ ...picks[0], render: old[1].id }]))
  const swap = structuredClone(groups[0])
  swap.files[1].id = old[1].sidecar
  await assert.rejects(call('deliver', { group: swap, id: swap.files[1].id }, out(swap.files[1])))
  assert.deepEqual(fs.readdirSync(folder), [])
  assert.deepEqual(await read(), before)
  console.log(
    'Two episodes with two versions each, mixed selection, swapped SRT and foreign render rejected',
  )
})
const end = [],
  f = fixture({ after: (fn) => end.unshift(fn) })
process.env.HOME = f.home
const profile = join(f.home, 'profile')
const full = join(root, 'fault')
fs.cpSync('dist/core', join(full, 'core'), { recursive: true })
fs.cpSync('dist/shared', join(full, 'shared'), { recursive: true })
fs.symlinkSync(resolve('node_modules'), join(full, 'node_modules'))
const host = join(full, 'core/studio/host.js')
const beforeReceipt = process.argv.includes('--before-receipt')
const fault = "\n if (i.command.endsWith('-1')) process.exit(49);\n"
const marker = 'earlier.transaction(() => earlier.remember(i.command, signature, result));'
const source = fs.readFileSync(host, 'utf8')
assert(source.indexOf(marker) > source.indexOf('await confirmDelivery(earlier, args.id'))
fs.writeFileSync(host, source.replace(marker, beforeReceipt ? fault + marker : marker + fault))
const snapshot = async () => (await request(dir, { op: 'open' })).snapshot
let app, page
const files = groups.flatMap((g) => g.files)
const ui = () => page.locator('.vf-delivery')
const hit = (name) => ui().getByRole('button', { name, exact: true }).click()
async function launch() {
  app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile],
    env: f.env,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  await app.evaluate(({ BrowserWindow, dialog }, folder) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    dialog.showMessageBox = async (_, q) => ({
      response: globalThis.approved ? 1 : 0,
      checkboxChecked: false,
    })
  }, folder)
  await page.locator('.workspaceItem').getByText('退潮之前').click()
  await page.locator('.vp-top').getByRole('button', { name: '清单', exact: true }).click()
  await ui().locator('summary').first().click()
}
try {
  const core = f.core(dir, '', join(full, 'core/main.js'))
  await core.ready
  await launch()
  for (const [i, pick] of picks.entries()) {
    await ui().locator('select').nth(i).selectOption(pick.render)
  }
  await ui().getByLabel('3 · 归来 附带字幕').uncheck()
  await hit('核对交付清单（3 集）')
  await ui().getByText('本次清单 · 尚未另存').waitFor()
  await page.screenshot({ path: join(root, 'plan.png') })
  await hit('选择目录并另存')
  await page.waitForFunction(() => !document.querySelector('.vf-delivery .primary')?.disabled)
  assert.deepEqual(fs.readdirSync(folder), [])
  await app.evaluate(() => {
    globalThis.approved = true
  })
  await hit('选择目录并另存')
  const exit = await Promise.race([
    core.exit,
    new Promise((_, reject) => setTimeout(() => reject(Error('fault not reached')), 9000).unref()),
  ])
  assert.equal(exit.code, 49)
  await app.close()
  app = undefined
  assert.equal(fs.readdirSync(folder).length, 2)
  const original = files.slice(0, 2).map((file) => [sha(out(file)), fs.statSync(out(file)).ino])
  const taken = out(files[2])
  fs.writeFileSync(taken, 'reserved', { flag: 'wx' })
  const reopened = f.core(dir, '', 'dist/core/main.js')
  await reopened.ready
  await launch()
  await ui().getByText('待核对', { exact: true }).waitFor()
  await app.evaluate(() => {
    globalThis.approved = true
  })
  await hit('核对并补做')
  if (beforeReceipt) {
    await ui()
      .getByText(/没有原号回执/)
      .waitFor()
    assert.equal(await ui().getByText('待核对', { exact: true }).count(), 1)
    assert.deepEqual(
      files.slice(0, 2).map((file) => [sha(out(file)), fs.statSync(out(file)).ino]),
      original,
    )
    assert.equal(fs.readFileSync(taken, 'utf8'), 'reserved')
    assert.equal(fs.readdirSync(folder).length, 3)
    console.log('PASS missing receipt with file present, no replay or next file')
  } else {
    await ui()
      .getByText(/文件名已占用/)
      .waitFor()
    assert.equal(fs.readFileSync(taken, 'utf8'), 'reserved')
    assert.equal(fs.readdirSync(folder).length, 3)
    assert.equal(await ui().getByText('已核验', { exact: true }).count(), 2)
    fs.renameSync(taken, join(root, 'original.txt'))
    await hit('核对并补做')
    await ui()
      .getByText(/已核验 5 \/ 5/)
      .waitFor()
    assert.deepEqual(
      files.slice(0, 2).map((file) => [sha(out(file)), fs.statSync(out(file)).ino]),
      original,
    )
    assert.equal(fs.readdirSync(folder).length, 5)
    for (const file of files) {
      assert.equal(sha(out(file)), file.id)
      if (file.name.endsWith('mp4')) {
        const result = JSON.parse(
          execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out(file)]),
        )
        assert.equal(result.streams.find((s) => s.codec_type === 'video').nb_frames, '300')
        assert(result.streams.some((s) => s.codec_type === 'audio'))
        execFileSync('ffmpeg', [
          '-nostdin',
          '-v',
          'error',
          '-xerror',
          '-i',
          out(file),
          '-f',
          'null',
          '-',
        ])
      }
    }
    assert.match(
      fs.readFileSync(out(files[1]), 'utf8'),
      /00:00:00,240 --> 00:00:02,640\n船开了……他没来。/,
    )
    assert.match(
      fs.readFileSync(out(files[3]), 'utf8'),
      /00:00:00,240 --> 00:00:02,880\n三年前，我要离开。/,
    )
    const journal = JSON.parse(
      fs.readFileSync(
        join(
          profile,
          fs.readdirSync(profile).find((x) => x.startsWith('delivery-')),
        ),
      ),
    )
    const db = new DatabaseSync(join(dir, '.taichu-studios/videopack/project.sqlite'), {
      readOnly: true,
    })
    const receipts = db
      .prepare('select id,receipt from commands where id like ? order by id')
      .all(journal.nonce + '-%')
    db.close()
    assert.deepEqual(
      receipts.map((x) => JSON.parse(x.receipt).media),
      files.map((f) => f.id),
    )
    const after = await studioRead(dir, selection(await snapshot(), 'videopack'))
    assert.deepEqual(after.project, before.project)
    assert.equal(after.sequence, before.sequence)
    await page.screenshot({ path: join(root, 'complete.png') })
    fs.writeFileSync(join(root, 'manifest.json'), JSON.stringify(groups, null, 2))
    console.log(
      'PASS declined, fault after second commit, cold lookup, collision, resume, 5 receipts, 3 decoded episodes and 2 matching SRT files',
    )
    const untouched = files.map((file) => fs.statSync(out(file)).ino)
    const altered = out(files[1])
    fs.renameSync(altered, join(root, 'backup.srt'))
    fs.writeFileSync(altered, Buffer.alloc(fs.statSync(join(root, 'backup.srt')).size))
    await hit('核对原文件')
    await ui()
      .getByText(/原导出文件已移动/)
      .waitFor()
    assert.equal(await ui().getByText('待核对', { exact: true }).count(), 1)
    assert.equal(await ui().getByText('已核验', { exact: true }).count(), 4)
    fs.renameSync(altered, join(root, 'wrong.srt'))
    fs.renameSync(join(root, 'backup.srt'), altered)
    await hit('核对并补做')
    await ui()
      .getByText(/已核验 5 \/ 5/)
      .waitFor()
    assert.deepEqual(
      files.map((file) => fs.statSync(out(file)).ino),
      untouched,
    )
    console.log(
      'PASS equal-length destination replacement rejected, original restored without writes',
    )
  }
} catch (error) {
  if (page && !page.isClosed()) console.log((await page.locator('body').innerText()).slice(-1100))
  throw error
} finally {
  await app?.close()
  for (const done of end) await done()
}
