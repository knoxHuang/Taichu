// Run against a compiled checkout. Only the disposable benchmark DB receives synthetic history.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { _electron } from 'playwright-core'
import { fixture } from '../../tests/support.ts'
import { project, episode, shot } from '../../src/shared/video.ts'
import { request } from '../../src/shared/client.ts'
import { selection, studioRead, studioCall } from '../../src/shared/studioClient.ts'
import { database } from '../../src/core/studio/database.ts'
import { workspace } from '../../src/core/store.ts'
import video from '../../src/core/packs/videopack/index.ts'

const root = resolve(process.argv[2] || '.')
const out = fs.mkdtempSync('/tmp/taichu-scale-')
console.log(out)
const results = []
const bytes = (x) => Buffer.byteLength(JSON.stringify(x))
const tick = () => performance.now()
const ms = (start) => +(tick() - start).toFixed(1)
const median = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)]
for (const count of [1, 10, 40]) {
  const end = [],
    f = fixture({ after: (fn) => end.push(fn) })
  const { dir } = f
  process.env.HOME = f.home
  f.env.TAICHU_PI_DIR = 'disabled'
  let app, page
  try {
    fs.mkdirSync(dir)
    const s = workspace(dir, true).snapshot()
    const doc = project('末班船')
    doc.episodes = Array.from({ length: count }, (_, i) => ({
      ...episode(i + 1),
      shots: Array.from({ length: 30 }, (_, n) => ({
        ...shot(n + 1),
        action: '望向远处',
        title: '站台' + i + '-' + n,
      })),
    }))
    const db = database(dir, s.workspaceId, 'videopack', video)
    db.transaction(() => {
      db.change(0, { data: video.parse(doc, []) })
      for (let i = 0; i < count * 10; i++)
        db.storeJob({
          id: 'j' + i,
          command: 'c' + i,
          method: 'import',
          phase: 'failed',
          base: 1,
          created: 10000 + i,
          progress: 0,
          provider: 'local',
          cost: 0,
          label: '测试记录' + i,
          signature: 'x',
          target: 'library',
          detail: '隔离负载',
        })
    })
    db.close()
    const core = f.core(dir, '', join(root, 'dist/core/main.js'))
    await core.ready
    const get = async () => (await request(dir, { op: 'open' })).snapshot
    const live = await get(),
      scope = selection(live, 'videopack')
    const read = () => studioRead(dir, scope)
    const full = await read()
    assert.deepEqual(full.project, doc)
    // Isolated SQLite projection. Never feed a partial document to a save operation.
    const reader = new DatabaseSync(join(dir, '.taichu-studios/videopack/project.sqlite'), {
      readOnly: true,
    })
    const pinned = reader
      .prepare('SELECT current, revision, sequence FROM project WHERE id=1')
      .get()
    function pageAt(offset) {
      const head = reader
        .prepare('SELECT current, revision, sequence FROM project WHERE id=1')
        .get()
      if (
        head.current !== pinned.current ||
        head.revision !== pinned.revision ||
        head.sequence !== pinned.sequence
      )
        throw Error('stale page')
      return reader
        .prepare('SELECT body FROM jobs ORDER BY rowid DESC LIMIT 25 OFFSET ?')
        .all(offset)
        .map((row) => JSON.parse(row.body))
    }
    const pages = []
    for (let i = 0; i < full.jobs.length; i += 25) pages.push(...pageAt(i))
    assert.deepEqual(pages, full.jobs)
    const index = reader
      .prepare(
        "SELECT key, json_extract(value,'$.id') id, json_extract(value,'$.name') name FROM versions,json_each(body,'$.episodes') WHERE versions.id=? ORDER BY key",
      )
      .all(pinned.current)
    const shared = JSON.parse(
      reader
        .prepare("SELECT json_remove(body,'$.episodes') body FROM versions WHERE id=?")
        .get(pinned.current).body,
    )
    const episodes = index.map((row) =>
      JSON.parse(
        reader
          .prepare('SELECT json_extract(body,?) item FROM versions WHERE id=?')
          .get('$.episodes[' + row.key + ']', pinned.current).item,
      ),
    )
    assert.deepEqual({ ...shared, episodes }, full.project)
    const matches = episodes.flatMap((e) => e.shots.filter((s) => s.title.endsWith('-29')))
    assert.deepEqual(
      matches.map((s) => s.title),
      Array.from({ length: count }, (_, i) => '站台' + i + '-29'),
    )
    const projection = { shared, index, episode: episodes.at(-1), jobs: pageAt(0) }
    const first = {
      op: 'studioRead',
      workspaceId: scope.workspaceId,
      epoch: scope.epoch,
      generation: scope.generation,
      overview: true,
    }
    const measure = async (fn) => {
      const start = tick()
      const value = await fn()
      return [ms(start), bytes(value)]
    }
    const loops = []
    for (let i = 0; i < 9; i++) {
      const pair = [() => read(), async () => (await request(dir, first, { summary: true })).studio]
      if (i % 2) pair.reverse()
      const row = [await measure(pair[0]), await measure(pair[1])]
      loops.push(i % 2 ? row.reverse() : row)
    }
    const png = join(f.home, 'check.png')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=320x180',
      '-frames:v',
      '1',
      png,
    ])
    const start = tick()
    app = await _electron.launch({
      args: [join(root, 'dist/desktop/main.js'), dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env,
    })
    page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
    })
    const link = page.locator('.workspaceItem').getByText(doc.name)
    await link.waitFor()
    const cold = ms(start)
    const home = [],
      editor = []
    for (let n = 0; n < 5; n++) {
      await page.reload({ waitUntil: 'domcontentloaded' })
      home.push(
        await page.evaluate(async () => {
          const start = performance.now()
          while (!document.querySelector('.workspaceItem[title="末班船"]')) {
            if (performance.now() - start > 10000) throw Error('title timeout')
            await new Promise((r) => requestAnimationFrame(r))
          }
          return Math.round(performance.now())
        }),
      )
      const click = tick()
      await link.evaluate((e) => e.click())
      await page.waitForFunction(() => document.querySelector('.vp-top strong'))
      editor.push(ms(click))
    }
    const hit = (name) => page.locator('.vp-top').getByRole('button', { name, exact: true }).click()
    await hit('分镜')
    const jump = tick()
    await page.getByLabel('剧集', { exact: true }).selectOption(episodes.at(-1).id)
    await page.locator('.vp-list .vp-row').last().click()
    const title = page.getByLabel('镜头名称', { exact: true })
    assert.equal(await title.inputValue(), episodes.at(-1).shots.at(-1).title)
    const last = ms(jump)
    await title.fill('终点')
    const saving = tick()
    await page.getByTitle('保存工程', { exact: true }).click()
    await page.getByText('R2', { exact: true }).waitFor()
    const save = ms(saving)
    assert.throws(() => pageAt(0), /stale page/)
    reader.close()
    doc.episodes.at(-1).shots.at(-1).title = '终点'
    assert.deepEqual((await read()).project, doc)
    await page.locator('.vp-left .vp-tabs').getByText('任务').click()
    const refresh = tick()
    await studioCall(
      live,
      { ...scope, base: 2 },
      { method: 'import', command: crypto.randomUUID() },
      png,
    )
    await page
      .locator('.vp-left .vp-take')
      .first()
      .getByText(/已完成/)
      .waitFor()
    const task = ms(refresh)
    const rss = await app.evaluate(({ app }) =>
      Math.round(app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0) / 1024),
    )
    await title.fill('断线草稿')
    const reboot = tick()
    core.child.kill('SIGKILL')
    await core.exit
    await page.getByText(/未保存的短剧草稿已保留/).waitFor()
    await page.getByTitle('保存工程', { exact: true }).waitFor()
    assert.equal(await title.inputValue(), '断线草稿')
    const reconnect = ms(reboot)
    const fresh = await get()
    const current = selection(fresh, 'videopack', 2)
    await studioCall(fresh, current, { command: crypto.randomUUID(), method: 'undo' })
    await page.getByText(/其他入口已保存/).waitFor()
    assert.equal(await title.inputValue(), '断线草稿')
    assert.deepEqual((await studioRead(dir, current)).project, full.project)
    const data = {
      count,
      history: full.jobs.length,
      bytes: bytes(full),
      projected: bytes(projection),
      overview: loops[0][1][1],
      readMs: median(loops.map((x) => x[0][0])),
      overviewMs: median(loops.map((x) => x[1][0])),
      cold,
      home,
      editor,
      last,
      save,
      task,
      reconnect,
      rss,
    }
    results.push(data)
    fs.writeFileSync(join(out, 'results.json'), JSON.stringify(results))
    console.log(JSON.stringify(data))
  } catch (e) {
    if (page && !page.isClosed()) console.log((await page.locator('body').innerText()).slice(-450))
    throw e
  } finally {
    await app?.close()
    for (const done of end) await done()
  }
}
