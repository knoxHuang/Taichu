import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { fixture, controlHost, controlledModels, piTestConfigured as configured } from './support.ts'
import { canvasModel } from './fixtures/textModel.ts'
function observe() {
  const output = document.querySelector('.viewer > output')!
  new MutationObserver(() => {
    document.body.dataset.frames = (document.body.dataset.frames ?? '') + output.textContent + ','
  }).observe(output, { childList: true, subtree: true, characterData: true })
}

test(
  'G5/G6/G7: real Pi, revoke after dispatch, new edit before delivery, offline second mount',
  { skip: !configured(), timeout: 45000 },
  async (t) => {
    const f = fixture(t)
    if (controlledModels) await canvasModel(t, f, () => true)
    const { entry } = controlHost(f)
    let originalGeneration = ''
    const flag = join(f.home, 'hold-3')
    async function receipt(suffix: string) {
      const path = flag + suffix
      for (let n = 0; n < 200 && !fs.existsSync(path); n++) await sleep(10)
      return JSON.parse(fs.readFileSync(path, 'utf8'))
    }
    for (const mode of ['live', 'offline']) {
      if (mode === 'offline') {
        delete f.env.TAICHU_PI_DIR
        delete f.env.TAICHU_PI_PORT
      }
      const core = f.core(f.dir, mode === 'live' ? 'view-order' : '', entry)
      await core.ready
      const app = await _electron.launch({
        args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, mode)],
        env: f.env as Record<string, string>,
      })
      try {
        const page = await app.firstWindow()
        page.setDefaultTimeout(10000)
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].setFocusable(false),
        )
        const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
        await hit('展开侧栏')
        await hit('项目')
        await page.locator('.liveControl input:enabled').waitFor()
        const reading = async () => Number(await page.locator('.viewer > output').innerText())
        assert.equal(await reading(), 1)
        if (mode === 'live') {
          await page.getByLabel('创作指令').fill('把数值调到 3')
          await hit('生成提案')
          await hit('保存工具')
          await page.getByText(/工具已保存/).waitFor()
          originalGeneration = (await f.cli('open', f.dir)).extensions[0].generation
          await page.evaluate(observe)
          fs.writeFileSync(flag, '')
          await hit('授权并应用')
          const draw = await receipt('.waiting')
          assert.equal(draw.value, 3)
          await hit('取消请求')
          assert(await page.locator('.liveControl input').isEnabled())
          await page.locator('.liveControl input').press('End')
          await page.locator('.viewer').getByText('数值 4', { exact: true }).waitFor()
          assert(!fs.existsSync(flag + '.released'))
          fs.unlinkSync(flag)
          assert.deepEqual(await receipt('.released'), draw)
          assert.equal(await page.locator('body').getAttribute('data-frames'), '4,')
          assert.equal(await reading(), 4)

          // Undo while Pi feedback is outstanding. Hold the second undo until
          // the user has painted a new value and selected the same value again.
          const slider = page.locator('.liveControl input')
          await slider.press('ArrowLeft')
          await page.locator('.viewer').getByText('数值 3', { exact: true }).waitFor()
          for (const delay of [false, true]) {
            await page.getByLabel('创作指令').fill('把数值调到 2')
            await hit('生成提案')
            await hit('授权并应用')
            await page.getByRole('button', { name: '停止回传' }).waitFor()
            assert.equal(await reading(), 2)
            const undo = page.getByRole('button', { name: '撤销应用' })
            assert(await undo.isEnabled())
            if (delay) {
              fs.unlinkSync(flag + '.waiting')
              fs.unlinkSync(flag + '.released')
              fs.writeFileSync(flag, '')
            }
            await undo.click()
            if (!delay) {
              await page.getByText('已撤销本次应用。').waitFor()
              assert.equal(await reading(), 3)
              continue
            }
            const restore = await receipt('.waiting')
            assert.equal(restore.value, 3)
            await slider.press('End')
            await page.locator('.viewer').getByText('数值 4', { exact: true }).waitFor()
            await slider.press('Home')
            await page.locator('.viewer').getByText('数值 1', { exact: true }).waitFor()
            await slider.press('ArrowRight')
            await page.locator('.viewer').getByText('数值 2', { exact: true }).waitFor()
            assert(!fs.existsSync(flag + '.released'))
            fs.unlinkSync(flag)
            assert.deepEqual(await receipt('.released'), restore)
            await page.evaluate('window.taichu.refresh()')
          }
          assert.equal(await reading(), 2)
          assert.equal(await page.locator('body').getAttribute('data-frames'), '4,3,2,3,2,4,1,2,')
          assert.equal(f.manifest().artifacts, undefined)
        } else {
          const state = await f.cli('open', f.dir)
          assert(!state.pi)
          assert.notEqual(state.extensions[0].generation, originalGeneration)
          await hit('授权当前画布预览')
          await page.locator('.viewer').getByText('数值 3', { exact: true }).waitFor()
          assert.equal(await reading(), 3)
          await hit('删除工具')
          await page.getByRole('button', { name: '删除工具' }).waitFor({ state: 'detached' })
        }
      } finally {
        await app.close()
        core.child.kill()
        await core.exit
      }
    }
    const { workspace } = await import('../src/core/store.ts')
    assert.equal(workspace(f.dir, false).snapshot().tool, undefined)
  },
)

test(
  'G5: Core revokes before and after drawing, blocks a paused renderer and preserves newer edits',
  { skip: !configured(), timeout: 45000 },
  async (t) => {
    const { request } = await import('../src/shared/client.ts')
    const f = fixture(t)
    let holdFeedback = true
    if (controlledModels) await canvasModel(t, f, () => holdFeedback)
    const home = process.env.HOME
    process.env.HOME = f.home
    t.after(() => {
      if (home === undefined) delete process.env.HOME
      else process.env.HOME = home
    })
    await f.core(f.dir, 'view-order', controlHost(f).entry).ready
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env as Record<string, string>,
    })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(10000)
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setFocusable(false),
      )
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const state = async () => (await request(f.dir, { op: 'open' })).snapshot
      const { workspaceId } = await state()
      const read = async (phase: string, command: string) => {
        for (let n = 0; n < 150; n++) {
          const r = (await state()).revocations?.find((r) => r.command === command)
          if (r?.phase === phase) return r
          await sleep(20)
        }
        throw Error('Missing revocation ' + phase)
      }
      await button('展开侧栏').click()
      await button('项目').click()
      const slider = page.locator('.liveControl input:enabled')
      await slider.press('End')
      await page.locator('.viewer').getByText('数值 4', { exact: true }).waitFor()
      await slider.press('ArrowLeft')
      await page.locator('.viewer').getByText('数值 3', { exact: true }).waitFor()
      await page.evaluate(observe)
      const checkReading = async (value: number) =>
        assert.equal(await page.locator('.viewer > output').innerText(), String(value))
      const flag = join(f.home, 'hold-2')
      async function propose() {
        await page.getByLabel('创作指令').fill('把数值调到 2')
        await button('生成提案').click()
        fs.writeFileSync(flag, '')
        await button('授权并应用').click()
        for (let n = 0; n < 200 && !fs.existsSync(flag + '.waiting'); n++) await sleep(10)
        const draw = JSON.parse(fs.readFileSync(flag + '.waiting', 'utf8'))
        fs.unlinkSync(flag + '.waiting')
        return draw.command as string
      }
      async function release() {
        assert(!fs.existsSync(flag + '.released'))
        fs.unlinkSync(flag)
        for (let n = 0; n < 200 && !fs.existsSync(flag + '.released'); n++) await sleep(10)
        fs.unlinkSync(flag + '.released')
      }
      const change = (base: number) =>
        request(f.dir, {
          op: 'save',
          id: 'change-' + base,
          base,
          workspaceId,
          goal: { text: 'revision ' + base },
        })

      // The desktop has not received the approved draw when Core invalidates it.
      const first = await propose()
      await change(0)
      assert.equal((await read('verified', first)).verified?.outcome, 'untouched')
      await release()
      await checkReading(3)

      // Suspend JavaScript immediately after painting, before feedback can finish.
      const second = await propose()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Debugger.enable')
      await release()
      await page.locator('.viewer').getByText('数值 2', { exact: true }).waitFor()
      await checkReading(2)
      const paused = new Promise<void>((ok) => cdp.once('Debugger.paused', () => ok()))
      const script = cdp.send('Runtime.evaluate', { expression: 'debugger;' })
      try {
        await paused
        const changed = await change(1)
        const pending = changed.snapshot.revocations?.[0]
        assert(pending && pending.phase === 'pending' && pending.command === second)
        const { target, generation, command } = pending
        const intent = {
          workspaceId,
          generation,
          target,
          command: 'conflict',
          value: 4,
          action: 'control',
          revision: 2,
        }
        const grant = () => request(f.dir, { op: 'authorize', intent })
        await assert.rejects(grant(), /VIEW_PENDING/)
        const delayed = await read('timeout', second)
        assert.equal(delayed.verified, undefined)
        await assert.rejects(grant(), /VIEW_PENDING/)
        const ack = {
          op: 'viewAck' as const,
          workspaceId,
          generation,
          target,
          command,
          mountKey: 'forged',
          outcome: 'restored' as const,
          value: 3,
          edit: pending.baseEdit + 2,
          reading: '3',
        }
        await assert.rejects(request(f.dir, { ...ack, target: 'stale' }), /DENIED/)
        await assert.rejects(request(f.dir, ack), /DENIED/)
        await assert.rejects(grant(), /VIEW_PENDING/)
      } finally {
        await cdp.send('Debugger.resume')
        await script
        await cdp.detach()
      }
      const restored = await read('verified', second)
      assert.equal(restored.verified?.outcome, 'restored')
      assert.equal(restored.verified?.edit, restored.baseEdit + 2)
      assert.equal(restored.verified?.value, 3)
      await checkReading(3)

      // An explicit revocation for the last AI draw must not revert a later
      // user edit, even if its value is indistinguishable from the AI result.
      holdFeedback = false
      const third = await propose()
      await release()
      await page.getByText(/已回传 Pi/).waitFor()
      await slider.press('End')
      await page.locator('.viewer').getByText('数值 4', { exact: true }).waitFor()
      await slider.press('Home')
      await page.locator('.viewer').getByText('数值 1', { exact: true }).waitFor()
      await slider.press('ArrowRight')
      await page.locator('.viewer').getByText('数值 2', { exact: true }).waitFor()
      await request(f.dir, {
        op: 'cancel',
        workspaceId,
        generation: restored.generation,
        command: third,
      })
      const kept = await read('verified', third)
      assert.equal(kept.verified?.outcome, 'superseded')
      assert.equal(kept.verified?.edit, kept.baseEdit + 4)
      await checkReading(2)
      assert.equal(await page.locator('body').getAttribute('data-frames'), '2,3,2,4,1,2,')
      assert.equal(f.manifest().artifacts, undefined)
    } finally {
      await app.close()
    }
  },
)
