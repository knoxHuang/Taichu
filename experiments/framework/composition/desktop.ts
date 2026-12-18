import { _electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import fs from 'node:fs'
import { test } from 'node:test'
import { fixture } from '../../../tests/support.ts'

test('create and recover a composition through the real desktop', async (t) => {
  const f = fixture(t)
  const out = fs.mkdtempSync('/tmp/taichu-library-ui-')
  console.log(out)
  const live = process.env.TAICHU_TEST_COMPOSITION_MODEL === '1'
  if (!live) delete f.env.TAICHU_PI_DIR
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const p = await app.firstWindow()
    const errors: string[] = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(6000)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
      dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
    })
    const btn = (name: string) => p.getByRole('button', { name, exact: true })
    const hit = (name: string) => btn(name).click()
    const nav = (name: string) =>
      p.locator('.nav').getByRole('button', { name, exact: true }).click()
    const shot = async (name: string) => {
      await p.mouse.move(0, 0)
      await p.screenshot({ path: join(out, name + '.png'), animations: 'disabled', scale: 'css' })
    }
    const field = (name: string) => p.getByLabel(name, { exact: true })
    const category = (name: string) =>
      p.locator('.packTabs button').filter({ hasText: name }).click()
    const wizard = async () => {
      await nav('创建能力包')
      await hit('手动选择模板')
    }
    const create = async (name: string, id: string) => {
      await field('能力包名称').fill(name)
      await hit('下一步')
      await field('包标识').fill(id)
      await shot('confirm')
      await hit('确认创建')
      await p.locator('.packEditor').waitFor()
    }
    await p.locator('.online').waitFor({ timeout: 40000 })
    await p.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await nav('搜索')
    const searchHeight = await p
      .locator('.sidebarField')
      .evaluate((el) => el.getBoundingClientRect().height)
    assert.equal(searchHeight, 28)
    await shot('search-empty')
    await hit('退出搜索')
    await nav('新建或打开工作区')
    assert.equal(
      await field('工作区名称').evaluate((el) => el.getBoundingClientRect().height),
      searchHeight,
    )
    await field('工作区名称').fill('剪辑')
    await hit('创建并切换')
    await p.locator('.workspaceRow').getByText('剪辑').waitFor()
    await shot('home')
    const bar = p.locator('.composer .controls')
    const checkComposer = async (label: string, send: string) => {
      await field(label).waitFor()
      for (const name of ['添加', '批准策略', '查看上下文', send])
        assert(await bar.getByRole('button', { name, exact: true }).isVisible(), name)
      assert.equal(await btn(send).isDisabled(), true)
      await field(label).fill('保留输入')
      await field(label).press('Shift+Enter')
      assert.equal(await field(label).inputValue(), '保留输入\n')
      await hit('查看上下文')
      await p.locator('.contextSummary').waitFor()
      await p.keyboard.press('Escape')
      await hit('批准策略')
      await p.locator('.approvalPanel:popover-open').waitFor()
      await p.keyboard.press('Escape')
      await hit('添加')
      await p.getByRole('group', { name: '添加菜单' }).waitFor()
      const chosen = p.waitForEvent('filechooser')
      await hit('插入文本文件')
      await (
        await chosen
      ).setFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('补充内容') })
      await p.waitForFunction(() =>
        document
          .querySelector<HTMLTextAreaElement>('.packComposer textarea')
          ?.value.endsWith('补充内容'),
      )
      await bar.locator('.engine').click()
      const picker = p.locator('.modelPicker')
      await picker.waitFor()
      assert(
        await picker.evaluate((el) => {
          const r = el.getBoundingClientRect()
          return r.x >= 0 && r.right <= innerWidth && r.top >= 34 && r.bottom <= innerHeight
        }),
      )
      await p.keyboard.press('Escape')
      if (!live) {
        await field(label).press('Enter')
        assert(await btn(send).isDisabled())
      }
      assert.match(await field(label).inputValue(), /保留输入/)
      await field(label).fill('')
      assert(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth))
    }
    await nav('创建能力包')
    await field('需求描述').waitFor()
    await shot('prompt')
    await checkComposer('需求描述', '生成方案')
    await hit('手动选择模板')
    await shot('wizard')
    await p.locator('.templateGrid button').filter({ hasText: '数据管理' }).click()
    await field('对话面板').check()
    await shot('configure')
    await hit('先试用')
    await checkComposer('助手消息', '发送给助手')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(775, 540),
    )
    await p.waitForFunction(() => innerWidth === 775)
    await checkComposer('助手消息', '发送给助手')
    await shot('narrow')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1280, 800),
    )
    await hit('新增记录')
    await field('任务名称 1').fill('仅试用')
    await hit('返回配置')
    await create('我的清单', 'tasks-demo')
    await checkComposer('助手消息', '发送给助手')
    const grip = p.getByRole('separator', { name: '调整对话面板宽度' })
    const right = p.locator('.packAssistant')
    const initial = (await right.boundingBox())!
    const edge = (await grip.boundingBox())!
    const x = edge.x + edge.width / 2
    assert(Math.abs(x - initial.x) < 1)
    await p.mouse.move(x, edge.y + 50)
    await p.mouse.down()
    await p.mouse.move(x - 100, edge.y + 50, { steps: 5 })
    await p.mouse.up()
    assert(Math.abs((await right.boundingBox())!.width - initial.width - 100) < 1)
    await shot('wide-chat')
    await grip.dblclick()
    assert.equal((await right.boundingBox())!.width, initial.width)
    assert.equal(await field('任务名称 1').count(), 0)
    const checkFilters = async (page: typeof p) => {
      const search = await page.locator('.packFilters .search').boundingBox()
      const filter = await page.getByLabel('筛选状态').boundingBox()
      assert(search && filter)
      assert.equal(search.height, filter.height)
      assert.equal(search.y, filter.y)
    }
    await checkFilters(p)
    const project = join(f.home, 'Taichu/Packs/tasks-demo')
    const preview = join(f.home, 'moved')
    fs.cpSync(project, preview, { recursive: true })
    const { chromium } = await import('playwright-core')
    const { pathToFileURL } = await import('node:url')
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const standalone = await browser.newPage()
      await standalone.goto(pathToFileURL(join(preview, 'index.html')).href)
      await standalone.getByText('新增记录', { exact: true }).click({ timeout: 5000 })
      await checkFilters(standalone)
      await standalone.getByLabel('任务名称 1').fill('独立项目')
      assert.equal(await standalone.getByLabel('任务名称 1').inputValue(), '独立项目')
      assert(await standalone.evaluate(() => !('taichu' in window)))
      assert(await standalone.getByLabel('发送给助手').isDisabled())
      assert(await standalone.locator('.composer .contextButton').isVisible())
      const split = standalone.getByRole('separator', { name: '调整对话面板宽度' })
      const panel = standalone.locator('.packAssistant')
      const before = (await panel.boundingBox())!
      await split.press('ArrowLeft')
      assert(Math.abs((await panel.boundingBox())!.width - before.width - 24) < 1)
    } finally {
      await browser.close()
    }
    await hit('新增记录')
    await field('任务名称 1').fill('录制配音')
    await field('负责人 1').fill('小林')
    await hit('保存内容')
    await p.getByText('已保存 · 1').waitFor()
    await shot('table')
    await hit('保存到素材')
    await p.getByText('已存到素材').waitFor()
    await nav('素材')
    await p.locator('.card').first().click()
    await p
      .locator('.recordText')
      .filter({ hasText: /录制配音.*小林/ })
      .waitFor()
    await nav('能力')
    await shot('manager')
    await category('我的能力包')
    assert.equal(await p.locator('.libraryScroll h3').count(), 0)
    const toggle = p.getByRole('switch', { name: '我的清单' })
    await toggle.click()
    await p.locator('.nav').getByText('我的清单').waitFor({ state: 'hidden' })
    await toggle.click()
    await nav('我的清单')
    await field('任务名称 1').waitFor()
    assert.equal(await field('任务名称 1').inputValue(), '录制配音')
    await nav('能力')
    await p.locator('.managed summary').click()
    await hit('移除能力包')
    await hit('回收站 1')
    await hit('恢复')
    await category('我的能力包')
    await toggle.click()
    await nav('我的清单')
    await field('任务名称 1').waitFor()
    assert.equal(await field('任务名称 1').inputValue(), '录制配音')
    await nav('能力')
    await hit('只保留管理器')
    await p.locator('.nav').getByText('设置').waitFor({ state: 'hidden' })
    await shot('safe')
    await hit('恢复默认')
    await nav('新对话')
    await hit('展开侧栏')
    if (live) {
      await nav('创建能力包')
      await field('需求描述').fill('我想要一个学习助手，支持多轮对话，提供会话列表和常用提问。')
      await hit('生成方案')
      await field('能力包名称').waitFor({ timeout: 92000 })
      await shot('suggestion')
      await create('我的助手', 'study-agent')
      await field('助手消息').fill('只回答数字。二十三加上十九等于多少？')
      await hit('发送给助手')
      await p.locator('.packTurn div:not([role])').waitFor({ timeout: 93000 })
      assert.match(await p.locator('.packTurn div').innerText(), /42|四十二/)
      await hit('保存内容')
      await p.getByText('已保存 · 1').waitFor()
      await shot('answer')
    }
    await wizard()
    await p.locator('.templateGrid button').filter({ hasText: '后台工具' }).click()
    await create('清理文本', 'clean-input')
    await field('输入文本').fill('甲\n乙\n甲')
    await hit('运行按行去重')
    await p.locator('pre').getByText('甲 乙', { exact: true }).waitFor()
    await shot('tool')
    await nav('设置')
    await hit('Agent')
    await field('允许 Agent 使用已启用的组合文本工具').click()
    await p.getByText('已更新当前工作区的工具授权。').waitFor()
    assert(await field('允许 Agent 使用已启用的组合文本工具').isChecked())
    await hit('返回工作台')
    await nav('工作区列表')
    assert(await p.locator('#workspaceList').isHidden())
    await nav('工作区列表')
    await nav('新建或打开工作区')
    await field('工作区名称').fill('第二个')
    await hit('创建并切换')
    await p.locator('.workspaceRow').getByText('第二个').waitFor()
    assert.equal(await p.locator('.nav').getByText('清理文本').count(), 0)
    await nav('搜索')
    await field('侧栏搜索').fill('剪辑')
    await p.getByRole('option', { name: '剪辑' }).click()
    await nav('清理文本')
    await wizard()
    await p.locator('.templateGrid button').filter({ hasText: '文档工作台' }).click()
    await hit('先试用')
    const outline = p.getByRole('separator', { name: '调整文档目录宽度' })
    const width = (selector: string) =>
      p.locator(selector).evaluate((el) => el.getBoundingClientRect().width)
    const list = await width('.packSide')
    await outline.press('ArrowRight')
    assert(Math.abs((await width('.packSide')) - list - 24) < 1)
    await grip.press('ArrowLeft')
    await shot('both-sides')
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(775, 540),
    )
    await p.waitForFunction(() => innerWidth === 775)
    assert((await width('.packPaper')) >= 188)
    assert((await width('.packAssistant')) >= 220)
    assert(await p.locator('.packArea').evaluate((el) => el.scrollWidth === el.clientWidth))
    await shot('both-narrow')
    await hit('返回配置')
    await hit('返回')
    await hit('手动选择模板')
    await p.locator('.templateGrid button').filter({ hasText: '对话助手' }).click()
    await hit('先试用')
    const history = p.getByRole('separator', { name: '调整会话列表宽度' })
    const before = await width('.packSide')
    await history.press('ArrowLeft')
    assert.equal(await width('.packSide'), before - 24)
    assert.deepEqual(errors, [])
  } catch (e) {
    const p = (await app.windows())[0]
    console.log((await p.locator('body').innerText()).slice(-800))
    await p.screenshot({ path: join(out, 'failure.png') })
    throw e
  } finally {
    await app.close()
  }
})
