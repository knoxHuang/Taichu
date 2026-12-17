// Real renderer, disposable copies. Confirmations and OS file pickers are controlled.
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
import { cpSync, mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
const root = mkdtempSync('/tmp/vp-ui-edit-')
console.log(root)
async function run(kind) {
  const dir = join(root, kind)
  if (kind === 'manual')
    cpSync(resolve(process.argv[2]), dir, {
      recursive: true,
      filter: (p) => !p.endsWith('.taichu.lock'),
    })
  await control(dir, async ({ read }) => {
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, kind + '-profile')],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    const page = await app.firstWindow(),
      errors = []
    page.setDefaultTimeout(5500)
    page.on('pageerror', (e) => errors.push(e.message))
    const hit = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
    const nav = (n) => hit(n, page.locator('.vp-top'))
    const title = (n) => page.getByTitle(n, { exact: true }).click()
    const label = (n) => page.getByLabel(n, { exact: true })
    const shot = () => page.locator('.vp-inspector')
    const saved = async (revision) => {
      for (let i = 0; i < 75; i++) {
        const s = await read()
        if (s.revision > revision) return s
        await sleep(80)
      }
      throw Error('revision did not advance')
    }
    try {
      const target = join(root, 'copy.mp4')
      await app.evaluate(({ BrowserWindow, dialog }, filePath) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBoxSync = (_, options) => (options.buttons?.includes('放弃') ? 1 : 0)
        dialog.showMessageBox = async (_, options) => ({
          response: options.buttons?.includes('生成提案') ? options.buttons.indexOf('生成提案') : 0,
        })
        dialog.showSaveDialog = async () => ({ canceled: false, filePath })
      }, target)
      await page.locator('.online').waitFor()
      await hit('短剧制作')
      if (kind === 'proposal') {
        await label('剧名').fill('灯下的车票')
        await label('故事梗概').fill(
          '一集，两个镜头。短发女孩在车站长椅下找到一张车票。她抬头看向时钟。',
        )
        await label('制作方式').selectOption('plan')
        await hit('交给导演')
        const refine = page.getByRole('button', { name: '精调对白', exact: true })
        await refine.waitFor({ timeout: 90000 })
        const snapshot = await read()
        const plan = snapshot.jobs.find((j) => j.method === 'produce')
        assert.equal(plan.output.phase, 'proposal')
        assert(plan.output.candidate.episodes[0].shots.length > 0)
        assert.equal(snapshot.project.episodes[0].shots.length, 0)
        assert.equal(snapshot.assets.length, 0)
        assert(await refine.isDisabled())
        assert(await page.getByRole('button', { name: '精调', exact: true }).isDisabled())
        await page.getByText(/采用候选后再精调/).waitFor()
        console.log('PASS unmatched proposal shots cannot edit the empty project')
      } else if (kind === 'blank') {
        const put = (text) =>
          page
            .locator('.vp-start input[type=file]')
            .setInputFiles({ name: '潮声.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
        await put('  ')
        await page.locator('.vp-message').getByText(/UTF-8/).waitFor()
        await put('第一章\n她在海边等一只船。')
        await page.getByText(/已附潮声/).waitFor()
        await hit('创建工程')
        await page.locator('.dd-file').waitFor()
        assert.equal((await read()).project.memory, undefined)
        const msg = label('导演消息')
        await msg.fill('第一集只拟方案')
        const accepted = await msg.evaluate((el) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Enter',
              isComposing: true,
              bubbles: true,
              cancelable: true,
            }),
          ),
        )
        assert(accepted)
        await label('剧集').selectOption('+')
        assert.equal(await msg.inputValue(), '')
        assert.equal(await page.locator('.dd-file').count(), 0)
        await msg.fill('第二集只试音')
        await label('剧集').selectOption({ index: 0 })
        assert.equal(await msg.inputValue(), '第一集只拟方案')
        assert.match(await page.locator('.dd-file').innerText(), /潮声.txt/)
        assert.equal((await read()).jobs.length, 0)
        console.log('PASS invalid source, attached draft, composition, two episode drafts')
      } else {
        const state = await read(),
          original = state.project,
          e = original.episodes[0]
        assert.equal(e.shots.length, 6)
        await hit('选中第 1 镜')
        await hit('精调')
        await title('下一帧')
        assert.equal(await label('定位帧').inputValue(), '1')
        await nav('导演台')
        await page.waitForFunction(() => document.querySelector('.dd-seek')?.value === '1')
        await label('成片播放头').press('Home')
        assert.equal(await label('成片播放头').inputValue(), '0')
        await hit('精调')
        assert.equal(await label('定位帧').inputValue(), '0')
        await nav('审片')
        const menu = label('回放版本')
        await menu.selectOption({ index: 1 })
        const menuId = await menu.inputValue(),
          pick = state.jobs.find((j) => j.id === menuId)
        assert(pick.media)
        console.log('export', await page.locator('.vp-export b').innerText())
        await hit('另存 MP4')
        for (let i = 0; i < 80 && !existsSync(target); i++) await sleep(80)
        assert.equal(createHash('sha256').update(readFileSync(target)).digest('hex'), pick.media)
        await page.waitForFunction(
          () => document.querySelector('.vp-player video')?.readyState >= 2,
        )
        await title('审片下一帧')
        const atOne = () =>
          page.waitForFunction(() =>
            document.querySelector('.vp-steps output')?.textContent.endsWith(':01'),
          )
        await atOne()
        await title('版本记录')
        await label('保存版本').waitFor()
        await title('版本记录')
        await menu.waitFor()
        assert.equal(
          await menu.inputValue(),
          menuId,
          'return from history must keep the export source',
        )
        await atOne()
        await nav('分镜')
        await label('定位镜头 6').click()
        await label('画面与动作').fill('女儿望向列车。')
        await page.locator('.vp-cues button').last().click()
        await label('台词').fill('妈，我会给你打电话。')
        await label('字幕文本').fill('我会打电话。')
        await shot()
          .getByText(/当前录音与最新台词/)
          .waitFor()
        const volume = shot().getByLabel('音量', { exact: true })
        await volume.press('ArrowLeft')
        await page.locator('.vp-mix button').first().click()
        assert.equal(await shot().locator('button[aria-pressed=true]').first().innerText(), '混音')
        await nav('设定')
        await label('统一风格').fill('清晨的水彩车站')
        await nav('清单')
        const impact = page.locator('.vf .vf-impact')
        await impact.locator('summary').click()
        assert.equal(await impact.locator('p').count(), 6)
        console.log('impact', await impact.locator('summary').innerText())
        await title('保存工程')
        const update = await saved(state.revision),
          next = update.project.episodes[0].shots
        assert.deepEqual(next.slice(0, 5), e.shots.slice(0, 5))
        assert.deepEqual(next[5], {
          ...e.shots[5],
          action: '女儿望向列车。',
          line: '妈，我会给你打电话。',
          caption: '我会打电话。',
          voiceGain: e.shots[5].voiceGain - 1,
        })
        assert.equal(update.project.style, '清晨的水彩车站')
        await title('撤销')
        const undo = await saved(update.revision)
        assert.deepEqual(undo.project, original)
        await title('重做')
        assert.deepEqual((await saved(undo.revision)).project, update.project)
        console.log(
          'PASS version export, history, image, dialogue, subtitle, volume, impact, undo, redo',
        )
      }
      assert.deepEqual(errors, [])
    } catch (err) {
      await page.screenshot({ path: join(root, 'error.png') })
      throw err
    } finally {
      await app.close()
    }
  })
}
await run('blank')
await run('manual')
if (process.argv.includes('--proposal')) await run('proposal')
