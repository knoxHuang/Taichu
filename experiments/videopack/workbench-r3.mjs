// Run from the repository root with a dedicated, already initialized workspace.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

const [directory, output] = process.argv.slice(2)
if (!directory || !output)
  throw Error('node experiments/videopack/workbench-r3.mjs WORKSPACE EVIDENCE_DIRECTORY')
const workspace = resolve(directory)
const evidence = resolve(output)
await mkdir(evidence, { recursive: true })
const profile = await mkdtemp(join(tmpdir(), 'taichu-r3-desktop-'))
const projectName = 'R3 桌面验收'
const errors = []
const launch = () => _electron.launch({
  args: ['dist/desktop/main.js', workspace, '--user-data-dir=' + profile],
})
const acceptTestDialogs = (app) => app.evaluate(({ dialog, session }, folder) => {
  dialog.showMessageBoxSync = () => 1
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSavePath(folder + '/' + item.getFilename())
  })
}, evidence)
let app = await launch()
await acceptTestDialogs(app)
try {
  async function open() {
    const page = await app.firstWindow()
    page.setDefaultTimeout(9000)
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (/Content Security Policy/.test(message.text())) errors.push({message:message.text(),location:message.location()})
    })
    await page.locator('.top.online').waitFor()
    const host = page.locator('.future-workbench')
    if (!(await host.isVisible())) {
      const nav = page.getByRole('button', { name: '展开侧栏', exact: true })
      if (await nav.isVisible()) await nav.click()
      await page.locator('aside .capLinks').getByText('短剧制作', { exact: true }).click()
    }
    await host.locator('#canvas').waitFor()
    return { page, host }
  }
  const { page, host } = await open()
  const button = (name, scope = host) => scope.getByRole('button', { name, exact: true }).first()
  const click = (name, scope) => button(name, scope).click()
  const dialog = host.locator('dialog')
  const rail = host.locator('#rail')
  const name = host.locator('.projectName')
  await name.click()
  const savedRow = dialog.locator('.scriptrow').filter({ hasText: projectName })
  if (await savedRow.count()) await click('打开', savedRow)
  else {
    await click('新建项目', dialog)
    await dialog.getByLabel('项目名称').fill(projectName)
    await click('创建', dialog)
  }
  const episodes = host.getByRole('combobox', { name: '切换分集' })
  if ((await episodes.locator('option').count()) === 1) {
    await click('剧本', rail)
    await click('导入剧本')
    await click('填入示例', dialog)
    await click('检查分集', dialog)
    assert.match(await dialog.innerText(), /末班信 · 2 镜 · 2 句/)
    await click('导入分集', dialog)
  }
  assert.equal(await episodes.locator('option').count(), 2)
  await episodes.selectOption({ index: 0 })
  await click('画布', rail)
  const canvas = host.locator('#canvas')
  const shot = canvas.locator('[data-kind=shot]').first()
  const card = host.getByRole('region', { name: '卡片配置' })
  const edge = canvas.locator('path[data-from]').first()
  await click('适合视图')
  assert((await edge.getAttribute('d'))?.startsWith('M '))
  const base = await shot.boundingBox()
  assert(base)
  await shot.locator('.node-hit').click()
  assert.equal(await card.count(), 0)
  await shot.locator('.node-hit').dblclick()
  await card.waitFor()

  const positions = () => canvas.locator('.node').evaluateAll((nodes) =>
    nodes.map((node) => [node.dataset.node, node.style.left, node.style.top]))
  await page.waitForTimeout(300)
  const before = await positions()
  const height = (await shot.boundingBox()).height
  await click('引用', card)
  await click('对白', card)
  await click('版本', card)
  assert.equal((await shot.boundingBox()).height, height)
  assert.deepEqual(await positions(), before)
  await click('引用', card)
  await click('生成设置', card)
  if (await button('连接分镜输出', dialog).count()) await click('连接分镜输出', dialog)
  const takesBefore = await canvas.locator('.node[data-kind=take]').count()
  await click('运行模拟任务', dialog)
  await click('版本', card)
  await card.getByText('模拟运行中', { exact: true }).waitFor({ state: 'hidden' })
  assert(await canvas.locator('.node[data-kind=take]').count() >= takesBefore)
  const latest = card.locator('[data-a=take-preview]').last()
  assert(await latest.count())
  await latest.click()
  const adopt = card.locator('[data-a=adopt]')
  assert(await adopt.isEnabled())
  await adopt.click()
  assert.match(await host.locator('.track-picture').first().innerText(), /门缝里的光/)
  const timing = await host.locator('.track-picture').first().evaluate((node) => ({
    width: node.style.width, fill: node.getBoundingClientRect().width,
  }))
  assert(timing.width.endsWith('%') && timing.fill > 40, '轨道宽度必须通过桌面 CSP 正常呈现')
  await page.screenshot({ path: join(evidence, 'desktop-canvas.png') })

  await click('审片', rail)
  await click('添加帧批注')
  await dialog.getByLabel('意见').fill('桌面复测：画面与字幕已确认。')
  await click('记录到此版本', dialog)
  await click('交付当前稿')
  await click('配置交付')
  await dialog.getByLabel('交付名称').fill('R3-第一集')
  await dialog.getByLabel('包含内容').selectOption('srt')
  await click('创建交付包', dialog)
  await host.locator('#work').getByRole('button', { name: '下载', exact: true }).last().click()
  const file = join(evidence, 'R3-第一集.srt')
  let downloaded = ''
  for (let i = 0; i < 60 && !downloaded; i++) {
    await new Promise(resolve => setTimeout(resolve, 100))
    downloaded = await readFile(file, 'utf8').catch(() => '')
  }
  assert.match(downloaded, /还有人吗？/)
  await click('保存', host.locator('#mast'))
  await host.getByText('已保存到太初工作区', { exact: true }).waitFor()
  await app.close()
  app = await launch()
  await acceptTestDialogs(app)
  const restored = await open()
  assert.equal(await restored.host.locator('.projectName').innerText(), projectName)
  assert.equal(await restored.host.getByRole('combobox', { name: '切换分集' }).locator('option').count(), 2)
  await restored.host.locator('#rail').getByRole('button', { name: '交付', exact: true }).click()
  await restored.host.getByText('R3-第一集', { exact: false }).last().waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS Electron：两集导入、画布双击与页签等高、候选采用、审片、SRT 实际下载、工作区保存及冷重开')
} finally {
  await app.close()
}
