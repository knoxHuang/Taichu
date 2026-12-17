// Temporary CSS experiment on the same running editor. Never bundled.
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
export async function compare(page, resize, measure, snap, report, app) {
  const style = await app.evaluate(
    ({ BrowserWindow }, css) => BrowserWindow.getAllWindows()[0].webContents.insertCSS(css),
    `
  .vp[data-option="B"] .dd,.vp[data-option="C"] .dd {position:relative;grid-template-columns:minmax(0,1fr) 38px}
  .vp[data-option="B"] .dd-chat{visibility:hidden}
  .vp[data-option="C"] .dd-chat{position:absolute;right:0;inset-block:0;width:320px;z-index:4}
  #ux-nav{position:fixed;left:50%;bottom:3px;background:#18252b;color:white;padding:3px 12px;display:flex;align-items:center;gap:12px;z-index:1111}
 `,
  )
  await page.evaluate(() => {
    const bar = document.createElement('div')
    bar.id = 'ux-nav'
    bar.innerHTML = '<button>←</button><span></span><button>→</button>'
    document.body.append(bar)
    const orig = location.href
    function set(value) {
      const url = new URL(location.href)
      url.hash = '?variant=' + value
      history.replaceState(null, '', url)
      document.querySelector('.vp').dataset.option = value
      bar.querySelector('span').textContent =
        value + ' · ' + { A: '常驻', B: '收起', C: '浮层' }[value]
    }
    const get = () => new URLSearchParams(location.hash.slice(1)).get('variant') || 'A'
    const next = (d) => set('ABC'[('ABC'.indexOf(get()) + d + 3) % 3])
    bar.firstChild.onclick = () => next(-1)
    bar.lastChild.onclick = () => next(1)
    const keys = (e) => {
      if (e.target.closest('input,textarea,select,[contenteditable]')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopImmediatePropagation()
        next(e.key === 'ArrowRight' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', keys, true)
    window.uxVariants = {
      set,
      get,
      clear: () => {
        bar.remove()
        document.querySelector('.vp').removeAttribute('data-option')
        window.removeEventListener('keydown', keys, true)
        history.replaceState(null, '', orig)
      },
    }
    set(get())
  })
  for (const [w, h] of [
    [775, 620],
    [1024, 720],
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ]) {
    await resize(w, h)
    for (const variant of ['A', 'B', 'C', 'C', 'B', 'A']) {
      await page.evaluate((x) => window.uxVariants.set(x), variant)
      await sleep(65)
      const overlap = await page.evaluate(() => {
        const a = document.querySelector('.vp-inspector').getBoundingClientRect(),
          b = document.querySelector('.dd-chat').getBoundingClientRect()
        return Math.round(Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)))
      })
      report.experiments.push({ variant, overlap, ...(await measure()) })
      if (w === 1280) await snap('option' + variant, w)
    }
  }
  await page.locator('#ux-nav button').last().click()
  assert.equal(await page.evaluate(() => window.uxVariants.get()), 'B')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.evaluate(() => window.uxVariants.get()), 'A')
  await page.getByLabel('镜头名称').press('ArrowLeft')
  assert.equal(await page.evaluate(() => window.uxVariants.get()), 'A')
  await page.evaluate(() => window.uxVariants.clear())
  await app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.removeInsertedCSS(id),
    style,
  )
}
