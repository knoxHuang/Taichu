import assert from 'node:assert/strict'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const lab = await mkdtemp(join(tmpdir(), 'taichu-first-flow-'))
const localFile = join(lab, 'flow.html')
let browser

try {
  await copyFile(new URL('./flow.html', import.meta.url), localFile)
  browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const results = await Promise.all(['a', 'b'].map(runVariant))
  console.log(JSON.stringify(results, null, 2))
} finally {
  await browser?.close()
  await rm(lab, { recursive: true, force: true })
}

async function runVariant(variant) {
  const context = await browser.newContext({ offline: true, viewport: { width: 1100, height: 800 } })
  const page = await context.newPage()
  const errors = []
  page.on('request', request => {
    if (!request.url().startsWith('file:')) errors.push(request.url())
  })
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(2200)
  const getButton = name => page.getByRole('button', { name, exact: true })
  const click = name => getButton(name).click()
  const steps = page.getByRole('navigation', { name: '制作步骤' })
  const step = label => steps.getByRole('button', { name: new RegExp(label) })
  const brief = page.getByRole('textbox', { name: '这部短剧讲什么？' })
  const status = page.getByRole('status')
  const assertStatus = async text => {
    await status.filter({ hasText: text }).waitFor()
    assert.match(await status.ariaSnapshot(), /status:/)
    assert.equal(await status.getAttribute('aria-live'), 'polite')
    assert.equal(await status.getAttribute('aria-atomic'), 'true')
  }
  const heading = text => page.getByRole('heading', { name: text, exact: true })
  const assertHeading = async text => {
    await heading(text).waitFor()
    assert(await heading(text).evaluate(element => element === document.activeElement))
  }
  const confirm = () => page.getByRole('dialog', { name: '确认制作第一集草片' })
  const advanceToVideo = async () => {
    await click('校验简报')
    await assertStatus('简报校验通过')
    await click('查看分镜范围')
    await assertHeading('这次会保存什么')
    assert.match(await page.locator('#disclosure').innerText(), /5 集结构.*第一集的 8 镜.*30 秒/)
    await click('保存第一集分镜')
    await assertHeading('分镜')
    await assertStatus('分镜已保存为第 1 版')
    assert.equal(await page.locator('[data-episodes] li').count(), 5)
    assert.equal(await page.locator('[data-shots] li').count(), 8)
    const sum = await page.locator('[data-shots] li span:last-child').evaluateAll(elements =>
      elements.reduce((total, element) => total + parseInt(element.textContent, 10), 0))
    assert.equal(sum, 30)
    await click('准备制作草片')
    await assertHeading('草片与播放')
  }
  const revisit = async (target) => {
    const actions = []
    const hit = async name => { await click(name); actions.push(name) }
    if (variant === 'a') {
      const label = target === '分镜' ? '2. 分镜 可返回' : '1. 创作简报 可返回'
      await hit(label)
    } else {
      await hit('返回分镜')
      if (target === '创作简报') await hit('返回创作简报')
    }
    await assertHeading(target)
    return actions
  }
  const returnToPreview = async () => {
    if (variant === 'a') await step('草片与播放').click()
    else {
      await click('打开分镜')
      await click('前往草片与播放')
    }
    await assertHeading('草片与播放')
  }

  try {
    await page.goto(`${pathToFileURL(localFile)}?variant=${variant}`)
    await assertStatus('请先校验创作简报')
    assert.equal(await getButton('制作第一集草片').count(), 0)
    assert.equal(await getButton('保存第一集分镜').count(), 0)
    const early = []
    if (variant === 'a') {
      for (const [label, cause] of [['分镜', '请先校验简报'], ['草片与播放', '请先保存分镜']]) {
        assert(await step(`^\\d\\. ${label}`).isDisabled())
        await step(`^\\d\\. ${label}`).press('Enter')
        await assertStatus(cause)
        assert.equal(await heading('创作简报').count(), 1)
        early.push(cause)
      }
    } else {
      assert.equal(await steps.count(), 0)
      assert.equal(await getButton('打开分镜').count(), 0)
      early.push('未开放的操作无入口')
    }

    const sample = await brief.inputValue()
    await brief.fill('太短')
    await click('校验简报')
    await assertStatus('请填写至少 12 个字')
    assert.equal(await brief.getAttribute('aria-invalid'), 'true')
    assert.equal(await getButton('查看分镜范围').count(), 0)
    await brief.fill(sample)
    await advanceToVideo()

    await click('制作第一集草片')
    assert.match(await confirm().getAttribute('aria-describedby'), /confirm-scope/)
    await page.keyboard.press('Escape')
    await assertStatus('已取消草片制作')
    assert.equal(await getButton('播放草片占位').count(), 0)
    await click('制作第一集草片')
    await confirm().getByRole('button', { name: '确认制作', exact: true }).click()
    await assertStatus('草片制作中')
    await revisit('分镜')
    if (variant === 'a') await step('草片与播放').click()
    else await click('前往草片与播放')
    await assertStatus('草片制作中')
    assert.doesNotMatch(await status.innerText(), /需要确认/)
    await assertStatus('等待超时，正在准备占位预览')
    await assertStatus('降级占位预览已就绪')
    await click('播放草片占位')
    await assertStatus('正在播放占位预览')
    const progress = page.getByRole('progressbar', { name: '播放进度' })
    await page.waitForFunction(() => document.querySelector('progress').value >= 4, undefined, { timeout: 7000 })
    assert.match(await page.locator('[data-scene-title]').innerText(), /邮袋里多了一封信/)
    await status.filter({ hasText: '占位预览播放完毕' }).waitFor({ timeout: 32_000 })
    assert.equal(await progress.getAttribute('value'), '30')
    const storyboardActions = await revisit('分镜')
    if (variant === 'a') await step('草片与播放').click()
    else await click('前往草片与播放')
    const briefActions = await revisit('创作简报')

    await brief.fill(`${sample}结尾改为阿渔在灯塔收到第二封信。`)
    await assertStatus('简报有未保存的修改')
    await assertStatus('第 1 版旧预览仍可播放')
    await returnToPreview()
    assert(await getButton('制作第一集草片').isDisabled())
    await click('重播草片占位')
    await assertStatus('正在播放占位预览')
    await assertStatus('第 1 版旧预览仍可播放')
    await click('暂停播放')
    await revisit('创作简报')
    await click('校验简报')
    await click('查看分镜范围')
    await click('保存第一集分镜')
    await assertStatus('分镜已保存为第 2 版')
    await click('前往草片与播放')
    assert(await getButton('制作第一集草片').isEnabled())
    await assertStatus('第 1 版旧预览仍可播放')
    await page.getByRole('checkbox', { name: '模拟制作延迟并切换到占位预览' }).uncheck()
    await click('制作第一集草片')
    await confirm().getByRole('button', { name: '确认制作', exact: true }).click()
    await assertStatus('草片占位已就绪')
    assert.match(await page.locator('#player-heading').innerText(), /第 2 版/)
    assert.doesNotMatch(await status.innerText(), /旧预览/)

    await click('下一个方案')
    const alternate = variant === 'a' ? 'b' : 'a'
    assert.equal(new URL(page.url()).searchParams.get('variant'), alternate)
    assert.match(await page.locator('#player-heading').innerText(), /第 2 版/)
    await page.locator('#video-heading').focus()
    await page.keyboard.press('ArrowLeft')
    assert.equal(new URL(page.url()).searchParams.get('variant'), variant)
    await click('重置流程')
    assert.equal(await brief.inputValue(), sample)
    await brief.focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(new URL(page.url()).searchParams.get('variant'), variant)
    await page.reload()
    assert.match(await page.locator('#variant-name').innerText(), new RegExp(`^${variant.toUpperCase()} ·`))
    await page.setViewportSize({ width: 360, height: 740 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
    assert.deepEqual(errors, [])

    return { variant, early, episodes: 5, shots: 8, secondsPlayed: 30, storyboardActions, briefActions,
      status: ['校验失败', '制作中', '等待超时', '降级占位预览已就绪', '占位预览播放完毕', '简报有未保存的修改', '旧预览仍可播放'],
      cancelKeepsPreviewAbsent: true, savedRevisionReplacesOldPreviewAfterConfirm: true,
      variantSwitchKeepsState: true, querySurvivesReload: true, mobileNoOverflow: true, errors }
  } finally {
    await context.close()
  }
}
