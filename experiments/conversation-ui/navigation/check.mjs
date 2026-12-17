import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
const out = fs.mkdtempSync('/tmp/taichu-nav-lab-')
console.log(out)
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const p = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(3000)
const click = (a, container = '') =>
  p
    .locator(container + ' [data-act="' + a + '"]')
    .first()
    .click()
const shot = (name) => p.screenshot({ path: join(out, name + '.png') })
const sample = (n) => p.selectOption('[data-axis="4"]', { label: '样例 · ' + n })
const goto = (v, n = 1) =>
  p.goto(new URL('index.html?variant=' + v + '&n=' + n, import.meta.url).href)
const count = (sel) => p.locator(sel).count()
const workspace = () => p.locator('[data-ws]').allTextContents()
const visible = (sel) =>
  p.locator(sel).evaluateAll(
    (nodes) =>
      nodes.filter((el) => {
        const a = el.getBoundingClientRect()
        const hit = (y) => el.contains(document.elementFromPoint(a.x + a.width / 2, y))
        return hit(a.top + 1) && hit(a.bottom - 1)
      }).length,
  )
async function fit() {
  const overflow = await p
    .locator('body,#app,aside,main,.rows,.item,.sheet,.group,.flat,footer')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 1)
        .map((n) => [n.className, n.scrollWidth - n.clientWidth]),
    )
  assert.deepEqual(overflow, [])
}
const results = []
try {
  for (const [width, height] of [
    [775, 540],
    [1100, 720],
    [1280, 800],
  ]) {
    await p.setViewportSize({ width, height })
    for (const top of 'abc') {
      await goto(top + 'bc')
      const expanded = await workspace()
      await click('fold')
      const collapsed = await workspace()
      await click('pop:spaces')
      await click('ws:1', '.picker')
      assert((await workspace()).every((w) => w === '一滴'))
      await click('fold')
      await click('enter:0', 'aside')
      const studio = await workspace()
      assert.deepEqual(
        [expanded.length, collapsed.length, studio.length],
        { a: [3, 2, 1], b: [2, 1, 0], c: [1, 1, 1] }[top],
      )
      assert.equal(await p.locator('h1').innerText(), '开始一部短剧')
      await fit()
      results.push({ width, top, expanded, collapsed, studio })
    }
    for (const nav of 'abc') {
      const variant = 'c' + nav + 'c'
      await goto(variant)
      let steps = 0
      if (nav === 'c') {
        await click('pop:list')
        steps++
      }
      await click('enter:0')
      steps++
      await p.getByText('开始一部短剧').waitFor()
      await click('go:home')
      await sample('12 项')
      await fit()
      const direct = await visible('aside [data-act^="enter:"]')
      const assets = await visible('aside [data-act="go:assets"]')
      const y = await p.locator('aside [data-ws]').evaluate((e) => e.getBoundingClientRect().top)
      assert.equal(await visible('aside [data-ws]'), 1)
      assert.equal(await visible('aside [data-act="go:manage"]'), 1)
      if (nav === 'c') await click('pop:list')
      await shot(width + '-nav-' + nav)
      const shown = await visible('[data-act^="enter:"]')
      assert.equal(await count('[data-act^="enter:"]'), 10)
      assert.equal(await count('[data-act="enter:9"]:disabled'), 1)
      assert.equal(await count('[data-act="enter:10"],[data-act="enter:11"]'), 0)
      await click('enter:8')
      assert.equal(await p.locator('h1').innerText(), '图片编辑')
      results.push({ width, nav, steps, direct, shown, assets, y })
    }
    for (const mode of 'abc') {
      await goto('cb' + mode, 2)
      await click('go:manage')
      const mixed = await p.locator('.item b').allInnerTexts()
      assert.deepEqual(mixed, mode === 'a' ? ['参数面板'] : ['短剧制作', '参数面板'])
      await sample('12 项')
      await fit()
      const first = await visible('.item')
      await shot(width + '-center-' + mode)
      results.push({ width, mode, mixed, first })
      if (mode !== 'a') {
        assert.equal(await count('.item'), 12)
        assert.equal(await count('.item[data-id="9"] .open:disabled'), 1)
        assert.equal(await count('.item[data-id="10"] .open:disabled'), 1)
        assert.equal(await count('.item[data-id="11"] .open'), 0)
        const input = p.locator('.center input')
        await input.fill('不存在')
        await p.getByText('未找到匹配能力').waitFor()
        await input.fill('VideoPack')
        await input.press('ArrowLeft')
        assert.equal(await count('.item:visible'), 1)
        await input.fill('')
        assert.equal(await count('.item:visible'), 12)
      }
      await sample('空')
      await p.getByText('尚未接入能力包').waitFor()
      assert.equal(await count('[data-act^="toggle:"], [data-act^="enter:"]'), 0)
      await sample('1 项')
      await click('toggle:0')
      assert.equal(await count('aside [data-act="enter:0"]'), 0)
      assert.equal(await count('[data-act="enter:0"]:disabled'), 1)
      await click('toggle:0')
      await click('enter:0', mode === 'c' ? '.center' : '.sheet')
      await p.getByText('开始一部短剧').waitFor()
    }
  }
  await goto('cbc')
  await p.locator('textarea').fill('留灯草稿')
  await p.locator('textarea').press('ArrowRight')
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'cbc')
  await click('go:manage')
  await click('toggle:0')
  await click('ws:1', 'aside')
  assert.equal(await p.locator('textarea').inputValue(), '')
  assert.equal(await count('aside [data-act="enter:0"]'), 1)
  await click('ws:0', 'aside')
  assert.equal(await p.locator('textarea').inputValue(), '留灯草稿')
  assert.equal(await count('aside [data-act="enter:0"]'), 0)
  await click('reset')
  assert.equal(await count('aside [data-act="enter:0"]'), 1)
  assert.equal(await p.locator('textarea').inputValue(), '')
  await p.selectOption('[data-axis="0"]', '0')
  await p.keyboard.press('ArrowLeft')
  await click('next')
  await p.keyboard.press('ArrowRight')
  await p.selectOption('[data-axis="1"]', '2')
  await p.selectOption('[data-axis="2"]', '1')
  await sample('混合 2 项')
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'bcb')
  await p.reload()
  assert.deepEqual(await p.locator('select').evaluateAll((ns) => ns.map((el) => el.value)), [
    '1',
    '2',
    '1',
    '2',
  ])
  await click('go:manage')
  await p.keyboard.press('Escape')
  await click('pop:search', 'aside')
  await p.locator('.picker input').fill('短剧')
  await click('enter:0', '.picker')
  await p.getByText('开始一部短剧').waitFor()
  for (const [width, height] of [
    [775, 540],
    [1100, 720],
    [1280, 800],
  ]) {
    await p.setViewportSize({ width, height })
    await goto('cbc')
    await sample('同名面板')
    await p.reload()
    assert.equal(await p.locator('[data-axis="3"]').inputValue(), '2')
    for (const mode of ['0', '1', '2']) {
      await p.selectOption('[data-axis="3"]', mode)
      await click('reset')
      const labels = await p.locator('aside .group button').allTextContents()
      assert.deepEqual(
        labels,
        [
          ['短剧制作', '参数面板', '游戏制作', '参数面板'],
          ['短剧制作', '短剧 · 参数面板', '游戏制作', '游戏 · 参数面板'],
          ['短剧制作', '游戏制作'],
        ][+mode],
      )
      await fit()
      await shot(width + '-panels-' + mode)
      const values = []
      for (const [id, expected] of [
        [0, 1],
        [1, 1],
        [0, 2],
        [1, 3],
      ]) {
        if (mode === '2') await click('enter:' + id, 'aside')
        await click('panel:' + id)
        assert.equal(await p.locator('h1').innerText(), id ? '游戏制作' : '短剧制作')
        assert.equal(await p.locator('output').innerText(), String(expected))
        if (expected === 1) {
          for (let i = 0; i <= id; i++) await p.locator('input[type=range]').press('ArrowRight')
          assert.equal(await p.locator('output').innerText(), String(id + 2))
        }
        if (expected !== 1) values.push(Number(await p.locator('output').innerText()))
        await fit()
        if (mode === '2' && id === 1) await shot(width + '-game')
        await click('go:home')
      }
      await click('ws:1', 'aside')
      await click('enter:0', 'aside')
      await click('panel:0')
      assert.equal(await p.locator('output').innerText(), '1')
      await click('go:home')
      await click('go:manage')
      assert.deepEqual(await p.locator('.item b').allInnerTexts(), ['短剧制作', '游戏制作'])
      await click('toggle:0')
      assert.equal(await count('aside [data-act="enter:0"], aside [data-act="panel:0"]'), 0)
      assert.equal(await count('aside [data-act="enter:1"]'), 1)
      await click('go:home')
      results.push({ width, panels: mode, labels, values })
    }
  }
  assert.deepEqual(errors, [])
  console.table(results)
  fs.writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
} finally {
  await browser.close()
}
