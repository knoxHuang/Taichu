// Compare the same final shot on two disposable copies. Pin picture and duration.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { observe } from './observe.mjs'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/director-audio-')
const six = process.argv.includes('--six')
const count = six ? 6 : 3
const frames = six ? 125 : 75
console.log(root)
await observe(join(root, 'received.jsonl'))
for (const [name, line, expected] of [
  ['short', '靠岸了。', 'keep'],
  ['long', '夕阳落在海面上，远处的灯塔亮起了灯，我们终于在天黑之前回到了熟悉的家。', 'stop'],
]) {
  const dir = join(root, name)
  cpSync(resolve(process.argv[2]), dir, {
    recursive: true,
    filter: (s) => !s.endsWith('.taichu.lock'),
  })
  process.env.TAICHU_VIDEO_TRACE = join(root, name + '.jsonl')
  await control(dir, async ({ read }) => {
    const before = await read()
    const ep = before.project.episodes[0]
    assert.equal(ep.shots.length, count)
    assert.equal(ep.shots[count - 1].frames, frames)
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile-' + name)],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(12000)
      const hit = (name) => page.getByRole('button', { name, exact: true }).click()
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBox = async (_, o) => ({
          response: o.buttons?.includes('批准本次范围') ? 1 : 0,
          checkboxChecked: false,
        })
      })
      await page.locator('.online').waitFor()
      await hit('短剧制作')
      if (!(await page.getByLabel('导演消息').isVisible())) await hit('导演台')
      await page
        .getByLabel('导演消息')
        .fill('只把第 ' + count + ' 镜台词改为“' + line + '”，保留时长和画面，重新配音。')
      await hit('发送给导演')
      let job, state
      for (let i = 0; i < 650; i++) {
        state = await read()
        job = state.jobs.find(
          (j) => j.method === 'produce' && !before.jobs.some((prev) => prev.id === j.id),
        )
        if (job && ['failed', 'ready', 'cancelled', 'unknown'].includes(job.phase)) break
        await sleep(250)
      }
      console.log(name, job?.phase, job?.detail, job?.output?.trace)
      assert(job)
      writeFileSync(join(root, name + '.json'), JSON.stringify(job, null, 2))
      assert.deepEqual(state.project, before.project)
      assert.equal(job.output.plan.value, line)
      const audio = state.jobs.filter((j) => j.parent === job.id && j.method === 'speech')
      assert.equal(audio.length, 1)
      const length = state.assets.find((a) => a.id === audio[0].media).frames
      console.log('duration, delay, limit', length, ep.shots[count - 1].delay, frames)
      assert.equal(length + ep.shots[count - 1].delay > frames, name === 'long')
      assert.equal(
        JSON.parse(job.output.trace.find((t) => t.action === 'timing').facts).decision,
        expected,
      )
      assert.equal(job.phase, name === 'short' ? 'ready' : 'failed')
      if (name === 'short') {
        await hit('拒绝')
        await page.getByText('已保留原版', { exact: true }).waitFor()
        assert.deepEqual((await read()).project, before.project)
      } else assert(!job.media)
      await page.screenshot({ path: join(root, name + '.png') })
    } finally {
      await app.close()
    }
  })
}
