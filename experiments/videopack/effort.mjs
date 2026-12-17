// Equal-input comparison of scripted editing paths. Not an estimate of a human creator's speed.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'

const input = resolve(process.argv[2])
const root = fs.mkdtempSync('/tmp/tcv-effort-')
console.log(root)
const target = '第一集第1镜和第4镜的时长都改为5秒，只改这两个镜头，其余内容不动。'
const hash = (p) => createHash('sha256').update(JSON.stringify(p)).digest('hex')
const records = []
async function trial(method, order) {
  const dir = join(root, method + order)
  fs.cpSync(input, dir, { recursive: true, filter: (p) => !p.endsWith('.taichu.lock') })
  await control(dir, async ({ read }) => {
    const before = await read()
    const expected = structuredClone(before.project)
    const e = expected.episodes[0]
    assert.equal(e.shots.length, 6)
    assert.deepEqual(
      e.shots.map((x) => x.frames),
      [100, 125, 100, 150, 125, 150],
    )
    e.shots[0].frames = 125
    e.shots[3].frames = 125
    const app = await _electron.launch({
      args: [
        'dist/desktop/main.js',
        dir,
        '--user-data-dir=' + join(root, 'profile-' + method + order),
      ],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    const page = await app.firstWindow()
    const button = (name) => page.getByRole('button', { name, exact: true })
    page.setDefaultTimeout(9000)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
    })
    try {
      await page.locator('.online').waitFor()
      await button('短剧制作').click()
      await page.locator('.vp-row').first().waitFor()
      const actions = []
      const record = {
        method,
        order,
        target,
        before: hash(before.project),
        goal: hash(expected),
        actions,
        model: before.services.model,
      }
      const start = performance.now()
      if (method === 'manual') {
        for (const i of [0, 3]) {
          if (i !== 0) {
            await page.locator('.vp-row').nth(i).click()
            actions.push('选中第' + (i + 1) + '镜')
          }
          await page.getByLabel('时长 · 秒', { exact: true }).fill('5')
          actions.push('设为5秒')
        }
        await page.getByTitle('保存工程').click()
        actions.push('保存')
      } else {
        assert(before.services.model)
        await button('助手').click()
        await page.getByLabel('查看范围').selectOption('episode')
        await page.getByLabel('允许建议修改的内容').selectOption('seconds')
        await page.getByLabel('创作要求').fill(target)
        await button('生成建议').click()
        actions.push('打开助手', '选择当前集', '允许时长', '输入要求', '生成建议')
        let check
        for (let n = 0; n < 465; n++) {
          check = await read()
          const j = check.jobs[0]
          if (
            j.method === 'direct' &&
            j.id !== before.jobs[0]?.id &&
            ['ready', 'failed', 'unknown'].includes(j.phase)
          )
            break
          await wait(250)
        }
        const j = check.jobs[0]
        assert.deepEqual(check.project, before.project)
        record.job = j.id
        record.inference = j.ended - j.started
        record.cost = j.cost
        record.reply = j.output ?? j.detail
        const matches =
          j.phase === 'ready' &&
          j.output.edits.length === 2 &&
          [0, 3].every((i) =>
            j.output.edits.some(
              (x) => x.shot === e.shots[i].id && x.field === 'seconds' && x.after === 5,
            ),
          )
        if (!matches) {
          record.accepted = false
          record.elapsed = performance.now() - start
          records.push(record)
          console.log(JSON.stringify(record))
          return
        }
        await button('应用这组修改').scrollIntoViewIfNeeded()
        await page.screenshot({ path: join(root, 'before-approval-' + order + '.png') })
        await button('应用这组修改').click()
        actions.push('核对并采纳')
      }
      for (let n = 0; n < 80 && (await read()).revision === before.revision; n++) await wait(50)
      const after = await read()
      record.elapsed = +(performance.now() - start).toFixed(2)
      assert.deepEqual(after.project, expected)
      assert.deepEqual(after.assets, before.assets)
      assert.equal(after.revision, before.revision + 1)
      assert.equal(after.jobs.length, before.jobs.length + (method === 'manual' ? 0 : 1))
      record.accepted = true
      record.actual = hash(after.project)
      records.push(record)
      console.log(JSON.stringify(record))
      await page.getByTitle('撤销', { exact: true }).click()
      for (let n = 0; n < 80 && (await read()).revision === after.revision; n++) await wait(50)
      assert.deepEqual((await read()).project, before.project)
    } catch (err) {
      console.log((await page.locator('body').innerText()).slice(-620))
      throw err
    } finally {
      await app.close()
    }
  })
}
for (const [i, method] of ['manual', 'ai', 'ai', 'manual'].entries()) await trial(method, i + 1)
fs.writeFileSync(join(root, 'results.json'), JSON.stringify(records, null, 2))
assert(records.every((r) => r.before === records[0].before && r.goal === records[0].goal))
