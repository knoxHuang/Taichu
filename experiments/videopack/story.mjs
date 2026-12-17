// Real one-sentence start in a disposable persistent workspace with no files or draft.
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'

const root = fs.mkdtempSync('/tmp/tcv-story-')
const idea = '外星温室的机器人七号等来一场只有一滴水的雨，女站长担心不够，第一颗种子却发芽了。'
console.log(root)
await control(join(root, 'work'), async ({ read, dir }) => {
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'desk')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  const page = await app.firstWindow()
  const hit = (name) => page.getByRole('button', { name, exact: true }).click()
  page.setDefaultTimeout(10000)
  try {
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
    })
    await page.locator('.online').waitFor()
    await hit('短剧制作')
    await page.getByLabel('剧名').fill('一滴')
    await page.getByLabel('故事梗概').fill(idea)
    await hit('创建工程')
    await hit('剧本')
    await page.getByLabel('镜头数量').selectOption('4')
    await page.getByLabel('创作要求').fill('让七号和站长用短句对话，结尾让嫩芽代替回答。')
    const initial = await read()
    assert(initial.services.model)
    assert.equal(initial.project.episodes[0].script, '')
    await hit('生成分镜草案')
    let state
    for (let i = 0; i < 480; i++) {
      state = await read()
      if (['ready', 'failed'].includes(state.jobs[0]?.phase)) break
      await wait(200)
    }
    const job = state.jobs[0]
    console.log(JSON.stringify(job))
    assert.deepEqual(state.project, initial.project)
    assert.equal(job.phase, 'ready')
    assert.equal(job.output.shots.length, 4)
    assert(job.output.shots.some((x) => x.line))
    assert.match(JSON.stringify(job.output), /芽/)
    console.log('ending without invented speech', !job.output.shots.at(-1).line.trim())
    const accept = page.getByRole('button', { name: '采纳本集分镜' })
    await accept.scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(root, 'writing.png') })
    await accept.click()
    await page.getByText('已保存', { exact: true }).waitFor()
    const after = await read()
    const e = after.project.episodes[0]
    assert.equal(e.shots.length, 4)
    assert(new Set(e.shots.map((x) => x.id)).size === 4)
    assert.deepEqual(
      e.shots.map((x) => x.action),
      job.output.shots.map((x) => x.action),
    )
    assert(e.shots.every((s) => e.script.includes(s.action) && e.script.includes(s.line)))
    assert.equal(after.jobs.length, 1)
    assert.equal(after.assets.length, 0)
    await page.getByTitle('撤销', { exact: true }).click()
    for (let i = 0; i < 60 && (await read()).revision === after.revision; i++) await wait(100)
    assert.deepEqual((await read()).project, initial.project)
    console.log('unchanged before review, accepted four, restored blank original')
  } finally {
    await app.close()
  }
})
