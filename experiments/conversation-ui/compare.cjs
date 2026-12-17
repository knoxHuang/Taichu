// Build an independent lab, then drive both it and the unchanged offline prototype via Chrome.
// Action counts treat a submitted sentence, a click and a slider selection as one action each.
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const root = fs.mkdtempSync(path.join(tmpdir(), 'taichu-compare-'))
console.log(root)
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8')
const baseline = read('index.html')
const file = (name) => path.join(root, name)
const sha = (text) => createHash('sha256').update(text).digest('hex')
fs.writeFileSync(file('baseline.html'), baseline)
function substitute(html, find, replacement) {
  assert.equal(html.split(find).length, 2, 'unexpected prototype version: ' + find)
  return html.replace(find, () => replacement)
}
// Supply an optional read-only comparison style to the same renderer. No scene duplication.
let lab = substitute(
  baseline,
  'function drawScene(ctx, t, detail = false, hold = false)',
  'function drawScene(ctx, t, detail = false, hold = false, comparison)',
)
lab = substitute(
  lab,
  '!hold ? shown() : garden[id].applied',
  '!hold ? (comparison || shown()) : garden[id].applied',
)
lab = lab.replaceAll("$('select').value", "$('dialog select').value")
lab = substitute(lab, '</html>', '<script>\n' + read('contrast.js') + '\n</script></html>')
fs.writeFileSync(file('lab.html'), lab)
if (process.argv.includes('--build-only')) process.exit()
const log = (entry) => {
  fs.appendFileSync(file('observations.jsonl'), JSON.stringify(entry) + '\n')
  console.log(JSON.stringify(entry))
}
async function evaluate() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const p = await browser.newPage({
      offline: true,
      viewport: { width: 1280, height: 720 },
      reducedMotion: 'reduce',
    })
    p.setDefaultTimeout(3000)
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e)
    })
    p.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    log({ chrome: browser.version(), baseline: sha(baseline), lab: sha(lab) })
    await p.clock.install()
    const loc = (q) => p.locator(q),
      button = (a) => loc('[data-act="' + a + '"]').first()
    const advance = async () => {
      await p.clock.fastForward(1250)
    }
    let actions = [],
      mode
    const fresh = async (m = 'original', v = 'c', sample = false) => {
      mode = m
      const url = pathToFileURL(file(m === 'original' ? 'baseline.html' : 'lab.html'))
      url.searchParams.set('variant', v)
      url.searchParams.set('mode', m)
      if (!sample) url.searchParams.set('task', 'empty')
      await p.goto(url.href)
      await loc('#app main').waitFor()
      actions = []
    }
    const click = async (a) => {
      await button(a).click()
      actions.push(a)
    }
    const ask = async (text, wait = true) => {
      await loc('textarea').fill(text)
      await loc('textarea').press('Enter')
      actions.push(text)
      if (wait) await advance()
    }
    const shot = async (name) => p.screenshot({ path: file(name + '.jpg'), quality: 91 })
    const farm = async (m, v = 'c') => {
      await fresh(m, v)
      await click('farmOpen')
      await click('farmA')
      actions = []
    }
    const snapshot = async () =>
      p.evaluate(() => {
        const side = (obj) => [obj.draft, obj.applied].map((d) => d && [d.style + 1, d.speed, d.loop])
        return {
          A: side(garden.A),
          B: side(garden.B),
          target: garden.selected,
          detail: garden.detail,
          proposal: s.pending?.to,
          level: s.levels[s.target],
          input: document.querySelector('textarea')?.value,
          response: s.turns.at(-1)?.note,
        }
      })
    const report = async (name, extra = {}) => {
      const row = { name, mode, actions: actions.slice(), ...(await snapshot()), ...extra }
      log(row)
      return row
    }
    // Freeze time only for a readback on a separate canvas. Restore it before the next UI event.
    // This compares rendering, not the subjective quality of an animation.
    const film = async () =>
      sha(
        await p.evaluate(() => {
          const c = document.createElement('canvas')
          c.width = 176
          c.height = 99
          const obj = currentObject(),
            time = obj.time
          try {
            return Array.from({ length: 24 }, (_, k) => {
              obj.time = k / 12
              drawScene(c.getContext('2d'), k / 12, true, false)
              return c.toDataURL()
            }).join('|')
          } finally {
            obj.time = time
          }
        }),
      )
    const adjust = async (n) => {
      const el = loc('#fps'),
        b = await el.boundingBox()
      await el.click({ position: { x: 8 + ((b.width - 16) * (n - 1)) / 23, y: b.height / 2 } })
      assert.equal(await el.inputValue(), String(n))
      actions.push('slider ' + n)
    }
    const checkApproval = async () => {
      await click('farmReview')
      const message = await loc('dialog').innerText()
      assert.match(message, /洒水器 A/)
      await click('farmApply')
      return message
    }
    const visibility = () =>
      p.evaluate(() => {
        const read = (q) => {
          const e = [...document.querySelectorAll(q)].at(-1)
          if (!e) return null
          const b = e.getBoundingClientRect()
          let top = 0,
            bottom = innerHeight
          for (let a = e.parentElement; a; a = a.parentElement) {
            if (getComputedStyle(a).overflowY === 'visible') continue
            const r = a.getBoundingClientRect()
            top = Math.max(top, r.top)
            bottom = Math.min(bottom, r.bottom)
          }
          return [
            Math.round(b.width),
            Math.round(b.height),
            Math.round(Math.max(0, Math.min(bottom, b.bottom) - Math.max(top, b.top))),
          ]
        }
        return {
          instruction: read('.mine'),
          responseBox: read('.reply'),
          canvas: read('.pair canvas,#field:not(.pair + .plot #field)'),
          control: read('[data-act=farmReview]'),
          visiblePair: document.querySelectorAll('.pair canvas').length,
        }
      })
    // Baseline risks first. No changes to the original script.
    for (const m of ['original', 'bind']) {
      await farm(m)
      await ask('让喷水动画更自然')
      await click('farmBack')
      await click('farmB')
      await ask('刚才那个，第二个慢一点')
      let r = await report('referent', { clarification: await loc('dialog').isVisible() })
      await shot('ref-' + m)
      if (m === 'bind') {
        assert(r.clarification && !r.B[0])
        await click('labUseA')
        await advance()
        r = await report('resolved')
        assert.deepEqual(r.A[0], [2, 9, true])
        assert(!r.B[0])
      }
      await click('farmClear')
      await ask('第二个慢一点')
      r = await report('removed')
      assert.equal(r.target, null)
      if (m === 'bind') assert.equal(r.input, '第二个慢一点')
      await click('farmA')
      if (m === 'bind') await click('send')
      else await ask('第二个慢一点')
      await advance()
      await report('rebound')
      await farm(m)
      await loc('textarea').fill('速度 7 fps')
      await click('farmBack')
      await click('farmB')
      await click('send')
      await advance()
      r = await report('typed-before-switch', { clarification: await loc('dialog').isVisible() })
      if (m === 'bind') {
        assert(r.clarification && !r.B[0])
        await click('labUseB')
        await advance()
        r = await report('explicit-B')
        assert.equal(r.B[0][1], 7)
      }
    }
    for (const msg of ['刚才那个', '第二个慢一点']) {
      await farm('original')
      await ask('让喷水更自然')
      await click('farmBack')
      await click('farmB')
      await ask(msg)
      await report('isolated-reference')
    }
    for (const msg of ['让喷水慢一点', '让喷水更自然', '让喷水更机械', '把喷水变成紫色']) {
      await farm('write')
      await ask(msg)
      await report('visual-goal', { frames: await film() })
    }
    // Equal starting state, same controls, same acceptance and a held-out combination.
    const outputs = []
    for (const m of ['original', 'write', 'manual']) {
      await farm(m)
      if (m === 'manual') {
        assert.equal(await loc('textarea').count(), 0)
        await click('labPick1')
        await adjust(8)
        await loc('#loop').click()
        actions.push('loop off')
      } else {
        if (m === 'write') assert.equal(await loc('.suggestions,[data-act=farmMake]').count(), 0)
        await ask('第二种喷水，速度 8 fps，关闭循环')
      }
      const message = await checkApproval()
      outputs.push(await film())
      const r = await report('compound', { message, frames: outputs.at(-1) })
      assert.deepEqual(r.A[1], [2, 8, false])
      assert(!r.B[0] && !r.B[1])
      await click('farmUndo')
      assert(!(await snapshot()).A[1])
    }
    assert.equal(new Set(outputs).size, 1)
    // Transfer a manually revised draft, not the parameters in the last assistant reply.
    for (const m of ['original', 'manual', 'cite']) {
      await farm(m)
      if (m === 'manual') await click('labPick1')
      else await ask('第二种喷水，速度 9 fps')
      await adjust(8)
      await loc('#loop').click()
      await click('farmBack')
      await click('farmB')
      actions = []
      if (m === 'original') await ask('把刚才那台的喷水参数原样用在这里')
      if (m === 'manual') {
        await click('labPick1')
        await adjust(8)
        await loc('#loop').click()
        actions.push('loop off')
      }
      if (m === 'cite') {
        await shot('reference')
        await click('labCite')
        assert.equal(await loc('textarea').inputValue(), '第二种喷水，速度 8 fps，关闭循环')
        await click('send')
        await advance()
      }
      const r = await report('transfer')
      assert.deepEqual(r.A[0], [2, 8, false])
      if (m !== 'original') assert.deepEqual(r.B[0], r.A[0])
      else await ask('第二种喷水，速度 8 fps，关闭循环')
      await click('farmReview')
      assert.match(await loc('dialog').innerText(), /洒水器 B[\s\S]*8 fps · 单次/)
      await click('farmApply')
      const final = await report('transfer-confirmed')
      assert.deepEqual(final.B[1], final.A[0])
      assert(!final.A[1])
    }
    // Compare a single exact adjustment starting with identical existing drafts.
    for (const m of ['write', 'manual', 'original']) {
      await farm(m)
      if (m === 'manual') await click('labPick0')
      else await ask('轻柔弧线 12 fps')
      actions = []
      if (m === 'write') await ask('速度 8 fps')
      else await adjust(8)
      await checkApproval()
      const r = await report('single')
      assert.deepEqual(r.A[1], [1, 8, true])
    }
    // Same intent as compound in different words. Repeat once using canonical terms.
    await farm('write')
    await ask('用后一个效果，每秒八帧，只播一遍')
    await report('paraphrase')
    await ask('第二种喷水，速度 8 fps，关闭循环')
    await report('restatement')
    await ask('调成每秒 6 帧，只播一次')
    await report('once-after-off')
    await click('farmDrop')
    await ask('调成每秒 6 帧，只播一次')
    await report('once-from-default')
    await click('farmDrop')
    await ask('只把喷水改成紫色')
    await report('unsupported')
    await fresh('write')
    await ask('把亮度提高两档')
    await report('relative-light')
    await fresh()
    await ask('做一个可以种小麦的农场')
    await report('different-farm', { harvest: await loc('.fieldZone').innerText() })
    // Late work, cancellation and text retention.
    for (const m of ['original', 'take']) {
      await farm(m)
      await ask('轻柔弧线 12 fps')
      actions = []
      await ask('第二个慢一点', false)
      const blocked = await loc('#fps').isDisabled()
      if (blocked) await click('farmStop')
      await adjust(8)
      await advance()
      const r = await report('takeover', { blocked })
      assert.deepEqual(r.A[0], [1, 8, true])
      assert(!r.A[1])
    }
    await farm('original')
    await ask('第二个慢一点', false)
    await loc('textarea').fill('改成 7 fps')
    await loc('textarea').press('Enter')
    await report('during', { notice: await loc('#notice').textContent() })
    await click('farmStop')
    await advance()
    await report('stopped')
    await ask('改成 7 fps')
    await report('retried')
    // Manual change vs historical response. The dialog and actual controls are separate observations.
    for (const m of ['original', 'state']) {
      await farm(m)
      await ask('第二个慢一点')
      await adjust(8)
      const live = await loc('.liveValues').allTextContents()
      const reply = await loc('.reply').last().innerText()
      await click('farmReview')
      const r = await report('manual-history', { live, reply, dialog: await loc('dialog').innerText() })
      assert.match(r.dialog, /8 fps/)
      await click('dismiss')
      await ask('再慢一点')
      assert.equal((await report('after-manual')).A[0][1], 5)
    }
    for (const m of ['original', 'keep']) {
      await fresh(m)
      await click('farmOpen')
      actions = []
      await click('farmA')
      if ((await snapshot()).detail) await click('farmBack')
      await ask('让喷水更自然')
      const jumped = (await snapshot()).detail
      if (jumped) await click('farmBack')
      await report('stay-in-scene', { jumped })
      await fresh(m)
      await click('farmOpen')
      actions = []
      await click('farmA')
      await ask('让喷水更自然')
      if (!(await snapshot()).detail) await click('farmZoom')
      await report('inspect-detail')
    }
    for (const [w, h] of [
      [1280, 720],
      [1366, 860],
      [1024, 768],
    ]) {
      await p.setViewportSize({ width: w, height: h })
      for (const v of ['a', 'b', 'c']) {
        await farm('original', v)
        await ask('第二种喷水，速度 8 fps，关闭循环')
        log({ name: 'visibility', w, h, v, ...(await visibility()) })
        if (w === 1280) await shot('layout-' + v)
      }
    }
    await p.setViewportSize({ width: 1280, height: 720 })
    for (const m of ['original', 'duo']) {
      await farm(m)
      await ask('让喷水动画更自然')
      actions = []
      const dimensions = await visibility()
      if (m === 'duo') {
        const pair = await loc('.pair canvas').evaluateAll((cs) => cs.map((c) => c.toDataURL()))
        assert.equal(new Set(pair).size, 2)
        await shot('pair')
      } else await click('farm1')
      await report('both-visible', dimensions)
      if (m === 'duo') {
        await click('farm1')
        assert.equal((await snapshot()).A[0][0], 2)
      }
    }
    // Check the user-facing sample and the footer compare switch, not only deep links.
    await fresh('bind', 'c', true)
    await shot('sample')
    await click('send')
    assert(await loc('dialog').isVisible())
    await click('labCancel')
    await loc('#mode').selectOption('base')
    await click('send')
    await advance()
    assert.deepEqual((await snapshot()).B[0], [2, 9, true])
    await p.reload()
    assert.equal(await loc('#mode').inputValue(), 'base')
    assert.deepEqual(errors, [])
    log({ completed: true })
  } finally {
    await browser.close()
  }
}
evaluate().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
