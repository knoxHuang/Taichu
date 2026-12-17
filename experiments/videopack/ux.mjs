// Built Electron app. Always use a new copy; no connection to real generation services.
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { episode, shot } from '../../dist/shared/video.js'
const [input, folder, mode = 'before'] = process.argv.slice(2)
const root = resolve(folder)
mkdirSync(root)
const report = { screens: [], errors: [], experiments: [], flows: {}, stress: {} }
const save = () => writeFileSync(join(root, 'result.json'), JSON.stringify(report, null, 2))
const sizes = [
  [775, 620],
  [1024, 720],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
]
const now = () => Math.round(performance.now())
async function run(kind) {
  const dir = join(root, kind)
  if (kind !== 'start')
    cpSync(resolve(input), dir, { recursive: true, filter: (f) => !f.endsWith('.taichu.lock') })
  if (kind === 'start' || kind === 'stress') {
    process.env.TAICHU_PI_DIR = 'disabled'
    delete process.env.TAICHU_PI_PORT
  }
  await control(dir, async ({ read, call }) => {
    if (kind === 'stress') {
      const p = (await read()).project
      p.name = '很长的片名 · ' + '旅途中的下一个站台'.repeat(9)
      const e = p.episodes[0]
      e.name = '第一集 · ' + '穿过山隧道的火车与旅人'.repeat(8)
      e.script = '他带着一封没寄出的信，走过了许多个站台。\n'.repeat(650)
      e.shots.push(
        ...Array.from({ length: 54 }, (_, i) => ({
          ...shot(i + 7),
          title: '长镜头名称'.repeat(14),
          action: '人物动作，场景，表情和镜头运动。'.repeat(60),
        })),
      )
      for (let i = 0; i < 20; i++)
        p.cast.push({
          id: crypto.randomUUID(),
          name: '角色' + i,
          voice: 'Tingting',
          look: '旧呢外套',
        })
      p.episodes.push(episode(2))
      p.memory = {
        chapters: [{ name: '第一章', text: e.script }],
        identities: [],
        continuity: [
          { episode: e.id, time: '傍晚', state: '回到车站', chapters: [1], revealed: '认出同伴' },
        ],
      }
      await call('save', p)
    }
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, kind + '-profile')],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(5200)
    page.on('pageerror', (e) => report.errors.push(e.message))
    const resize = async (w, h) => {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size),
        [w, h],
      )
      await wait(105)
    }
    const hit = (name, area = page) => area.getByRole('button', { name, exact: true }).click()
    const nav = (n) => hit(n, page.locator('.vp-top'))
    const canvas = page.locator('.dd-canvas')
    const panel = (n) => hit(n, canvas)
    const title = (n) => page.getByTitle(n, { exact: true }).click()
    const snap = async (name, w) => {
      await wait(80)
      await page.screenshot({
        path: join(root, name + '-' + w + '.jpg'),
        type: 'jpeg',
        quality: 82,
        scale: 'css',
      })
    }
    const measure = async () =>
      page.evaluate(() => {
        const vp = document.querySelector('.vp')
        const rect = (n) => n?.getBoundingClientRect()
        const dims = (s) => {
          const r = rect(vp.querySelector(s))
          return r ? [Math.round(r.width), Math.round(r.height)] : null
        }
        const video = vp.querySelector('.dd-stage video,.vp-picture video,.vp-player video')
        let area = 0
        if (video) {
          const r = rect(video),
            width = Math.min(r.width, (r.height * 16) / 9)
          area = Math.round((width ** 2 * 9) / 16)
        }
        const overflow = [
          ...vp.querySelectorAll(
            '.vp-top,.vp-monitor,.vp-work,.vp-toolbar,.vp-form,.vp-inspector,.vp-tabs,.vp-pad,.dd-doc,.dd,.dd-chat,.dd-bar,.dd-write,.dd-tools,.vp-player,.vp-review,.vp-message,.vp-start,.vp-field,.vp-transport,.vp-card,.vp-take,.vp-asset,.vp-pair',
          ),
        ]
          .filter(
            (n) =>
              n.clientWidth &&
              n.scrollWidth > n.clientWidth + 3 &&
              getComputedStyle(n).overflowX !== 'auto',
          )
          .map((n) => [n.className, n.scrollWidth - n.clientWidth])
        const hidden = [...vp.querySelectorAll('button,input,select,textarea,summary')]
          .filter((n) => {
            const r = rect(n)
            if (!r?.width || !r.height || n.closest('[hidden]')) return false
            let p = n.parentElement
            while (p && p !== document.body) {
              const b = rect(p),
                cs = getComputedStyle(p)
              if (['auto', 'scroll'].includes(cs.overflowX)) break
              if (
                ['hidden', 'clip'].includes(cs.overflowX) &&
                (r.left < b.left - 3 || r.right > b.right + 3)
              )
                return true
              p = p.parentElement
            }
            return false
          })
          .map((n) => n.title || n.getAttribute('aria-label') || n.innerText.slice(0, 15))
        return {
          w: innerWidth,
          h: innerHeight,
          editor: dims('.vp-top'),
          picture: dims('.vp-picture'),
          chat: dims('.dd-chat'),
          panel: dims('.vp-inspector'),
          timeline: dims('.vp-timeline'),
          videoArea: area,
          overflow: overflow.slice(0, 5),
          hidden: hidden.slice(0, 6),
        }
      })
    const survey = async (name) => {
      for (const [w, h] of sizes) {
        await resize(w, h)
        const item = { name, ...(await measure()) }
        report.screens.push(item)
        await snap(name, w)
      }
      save()
    }
    try {
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBox = async () => ({ response: 0 })
        dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
        dialog.showSaveDialog = async () => ({ canceled: true })
      })
      await page.locator('.online').waitFor()
      await hit('短剧制作')
      if (kind === 'start') {
        await page.getByLabel('故事梗概', { exact: true }).waitFor()
        await survey('start')
        await page.locator('.vp-start summary').first().click()
        await survey('options')
        await page.getByLabel('剧名', { exact: true }).fill('树影')
        await page
          .getByLabel('故事梗概', { exact: true })
          .fill('赶最后一班车的人收到一张陌生人的明信片。')
        await hit('创建工程')
        await page.locator('.vp-monitor,.vp-center,.dd-empty').first().waitFor()
        await survey('blank')
        return
      }
      await page.locator('.vp-top').waitFor()
      if (kind === 'stress') {
        await nav('导演台')
        await survey('long')
        await nav('分镜')
        await survey('sixty')
        if (mode !== 'before') {
          await resize(775, 620)
          await page.locator('.vp-list .vp-row').last().click()
          const selected = page.getByLabel('定位镜头 60', { exact: true })
          assert.equal(await selected.getAttribute('aria-pressed'), 'true')
          report.stress.lastVisible = await selected.evaluate((el) => {
            const item = el.getBoundingClientRect()
            const bar = el.closest('.vp-scroll').getBoundingClientRect()
            return item.left >= bar.left - 1 && item.right <= bar.right + 1
          })
          assert(report.stress.lastVisible)
          await snap('last', 775)
          const slate = page.locator('.vp-slate')
          report.stress.firstLine = await slate.evaluate((el) =>
            Math.round(
              el.firstElementChild.getBoundingClientRect().top - el.getBoundingClientRect().top,
            ),
          )
          save()
          assert(report.stress.firstLine >= 0, 'first line outside scroll area')
          const badge = page.locator('.vp-monitor > .vp-toolbar small')
          assert(
            await badge.evaluate(
              (el) => el.clientHeight < 2 * parseFloat(getComputedStyle(el).fontSize),
            ),
          )
          await page.locator('.vp-list .vp-row').first().click()
        }
        await nav('设定')
        await survey('cast')
        await nav('剧本')
        await survey('novel')
        return
      }
      await page.getByLabel('导演消息').waitFor()
      await page.locator('.dd-stage video').waitFor()
      await page.locator('.dd-stage video').evaluate((v) => {
        v.currentTime = 0
      })
      await wait(500)
      await survey('desk')
      await title('制作选项')
      await survey('settings')
      await hit('管理媒体模型')
      await survey('modal')
      await title('关闭设置')
      await title('制作选项')
      for (const [k, n] of [
        ['script', '剧本'],
        ['assets', '资产'],
        ['analysis', '审片'],
        ['work', '清单'],
      ]) {
        await panel(n)
        await survey(k)
      }
      await panel('预览')
      await nav('分镜')
      await survey('edit')
      if (mode === 'before') {
        const source = await import('./ux-variants.mjs')
        await source.compare(page, resize, measure, snap, report, app)
        save()
      }
      const tab = (n) => hit(n, page.locator('.vp-inspector'))
      for (const [k, n] of [
        ['audio', '对白'],
        ['mix', '混音'],
        ['generate', '生成'],
      ]) {
        await tab(n)
        await survey(k)
      }
      await hit('工程素材', page.locator('.vp-left'))
      await survey('library')
      await page.locator('.vp-left > .vp-tabs button').last().click()
      await survey('jobs')
      await page.locator('.vp-left > .vp-tabs button').first().click()
      for (const [k, n] of [
        ['write', '剧本'],
        ['setup', '设定'],
        ['assistant', '助手'],
        ['review', '审片'],
      ]) {
        await nav(n)
        await survey(k)
      }
      await title('版本记录')
      await page.getByLabel('保存版本').selectOption({ index: 2 })
      await survey('versions')
      await nav('导演台')
      await title('专注模式')
      await resize(1024, 650)
      await snap('focused', 1024)
      await page.keyboard.press('Escape')
      await resize(1280, 800)
      await panel('预览')
      await inputFlows(page, hit, nav, panel, tab, title, report, now)
      save()
    } catch (err) {
      console.error(kind, String(err).slice(0, 500))
      await snap('error' + kind, 0)
      save()
      throw err
    } finally {
      await app.close()
    }
  })
}
async function inputFlows(page, hit, nav, panel, tab, title, report, now) {
  await page.evaluate(() => {
    window.counts = { clicks: 0, scroll: 0 }
    document.addEventListener('click', () => window.counts.clicks++, true)
    document.addEventListener('wheel', (e) => (window.counts.scroll += Math.abs(e.deltaY)), true)
  })
  async function path(key, fn) {
    await page.evaluate(() => (window.counts = { clicks: 0, scroll: 0 }))
    const begin = now()
    await fn()
    report.flows[key] = { ...(await page.evaluate(() => window.counts)), elapsed: now() - begin }
  }
  await path('editLine', async () => {
    if (mode === 'before') {
      await hit('选中第 6 镜')
      await hit('精调')
      await tab('对白')
    } else {
      await hit('选中第 6 镜')
      await hit('精调对白')
    }
    await page.getByPlaceholder('写下角色说的话').waitFor()
  })
  await title('下一帧')
  const at = await page.getByLabel('定位帧').inputValue()
  await path('back', async () => {
    await nav('导演台')
    await nav('分镜')
  })
  report.flows.back.before = at
  report.flows.back.after = await page.getByLabel('定位帧').inputValue()
  report.flows.back.tab = await page
    .locator('.vp-inspector button[aria-pressed=true]')
    .first()
    .innerText()
  await path('review', async () => {
    await nav('审片')
    await page.getByLabel('回放版本').waitFor()
  })
  await path('worklist', async () => {
    if (mode === 'before') {
      await nav('导演台')
      await panel('清单')
    } else await nav('清单')
    await page.locator('.vf').waitFor()
  })
  if (mode !== 'before') await nav('导演台')
  await panel('预览')
  await page.getByLabel('导演消息').fill('只讨论第二镜的节奏')
  await nav('剧本')
  await nav('导演台')
  report.flows.prompt = await page.getByLabel('导演消息').inputValue()
}
for (const k of ['normal', 'start', 'stress']) await run(k)
save()
assert.deepEqual(report.errors, [])
if (mode !== 'before') {
  assert.equal(report.screens.length, 125)
  for (const item of report.screens) {
    assert.deepEqual([...item.overflow, ...item.hidden], [], item.name + ' @ ' + item.w)
  }
  assert.equal(report.flows.back.tab, '对白')
  assert.equal(report.flows.back.before, '1')
  assert.equal(report.flows.back.after, '1')
  assert.equal(report.flows.prompt, '只讨论第二镜的节奏')
}
console.log(
  JSON.stringify({ count: report.screens.length, errors: report.errors, flows: report.flows }),
)
