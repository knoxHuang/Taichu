import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { workspace } from '../../../src/core/store.ts'

const out = fs.mkdtempSync('/tmp/taichu-walk-')
console.log(out)
const dir = join(out, '雾谷手记')
fs.mkdirSync(dir)
const w = workspace(dir, true)
const { epoch, workspaceId } = w.snapshot()
function add(thread, text, reply, id = thread) {
  w.appendTurn({ id, thread, text, reply, files: [] })
}
for (const [i, title] of [
  '夜航的开场旁白',
  '角色剪影和灯光',
  '封面构图 · 备选',
  '山谷配色和气氛',
  '第一幕的镜头节奏',
  '分镜脚本 v03 / 远山、林线和海面',
].entries()) {
  const id = 'thread' + i
  add(id, title, '保持地平线的位置，先确定主体轮廓。')
  if (i < 3)
    w.changeThread({
      workspaceId,
      epoch,
      op: 'thread',
      thread: id,
      last: id,
      archived: false,
      action: 'archive',
    })
}
add(
  'long',
  '长文与代码',
  '## 夜航\n\n' +
    ('远处的山脊在薄雾中逐渐隐去。'.repeat(28) + '\n\n').repeat(4) +
    '```css\n' +
    '.valley { color: #aabccc } '.repeat(15) +
    '\n```\n' +
    'W'.repeat(200),
)
add(
  'notes',
  '山谷海报的构图建议',
  '把日落放在右上方的三分点。前景用深色山脊压住画面，让视线顺着雾气向远处移动。',
)
add(
  'notes',
  '想保留傍晚的暖色，但不要太艳。',
  '可以把暖色留给天空，远山逐层偏蓝。\n\n- 天空用淡杏色，避免纯白\n- 山脊保留一条冷色的轮廓',
  'second',
)
add(
  'notes',
  '给这组画面取个名字。',
  '**暮色入谷**\n\n也可以用更简短的「山暮」，适合放在海报左下角。',
  'third',
)
const empty = process.argv.includes('--empty')
const layout = process.argv.includes('--layout')
const reference = process.argv.includes('--reference')
const env = {
  ...process.env,
  HOME: out,
  TAICHU_NODE: process.execPath,
}
if (empty) for (const key of Object.keys(env)) if (key.startsWith('TAICHU_PI_')) delete env[key]
const app = await _electron.launch({
  args: [
    'dist/desktop/main.js',
    ...(empty ? [] : [dir]),
    '--user-data-dir=' + join(out, 'profile'),
  ],
  env,
})
const p = await app.firstWindow()
p.setDefaultTimeout(5500)
await app.evaluate(({ BrowserWindow, dialog }) => {
  BrowserWindow.getAllWindows()[0].setFocusable(false)
  dialog.showMessageBoxSync = () => 1
})
const btn = (name) => p.getByRole('button', { name, exact: true })
const hit = (name) => btn(name).click()
const loc = (s) => p.locator(s).first()
const sizes = [
  [775, 540],
  [1024, 768],
  [1440, 900],
  [1920, 1080],
  [1280, 800],
]
const cdp = await p.context().newCDPSession(p)
const input = loc('.composer textarea')
const esc = () => p.keyboard.press('Escape')
const live = !!(env.TAICHU_PI_PORT && env.TAICHU_PI_DIR)
async function shot(name, all = false) {
  await p.mouse.move(3, 3)
  if (name === 'chat') await input.blur()
  if (reference && !['home', 'chat', 'models', 'add'].includes(name)) return
  if (reference) all = false
  for (const [width, height] of all ? sizes : [sizes.at(-1)]) {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      [width, height],
    )
    await p.waitForTimeout(120)
    const native = await p.evaluate(
      ([w, h]) => innerWidth === w && innerHeight === h,
      [width, height],
    )
    if (!native)
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        mobile: false,
        deviceScaleFactor: 1,
      })
    await p.waitForTimeout(120)
    const info = await p.evaluate(() => {
      const rects = {}
      for (const selector of [
        '.welcome h1',
        '.entry',
        '.composer',
        '.where',
        '.messages',
        '.messages article:last-child',
        '.messages article:last-child .answer',
        '.inputZone',
        '.sessions .child',
        '.sessions',
        '.tabs',
        '.home',
        '.archiveFilters',
        '.block',
        '.answer',
        '.inspector',
        '.reviewActions',
        '.dialogBody',
        '.details',
        '.assistant',
        '.settingsPage',
        '.modelGroup',
        '.modelDialog[open]',
        '.catalog',
        '.popup',
        '.engine .cut',
        '.workspace span',
      ]) {
        const el = [...document.querySelectorAll(selector)].find((e) => e.offsetWidth)
        if (el) {
          const { x, y, width, height } = el.getBoundingClientRect()
          rects[selector] = [x, y, width, height, el.scrollHeight].map(Math.round)
        }
      }
      const clips = [
        ...document.querySelectorAll(
          'body,main,.desk,.line,.controls,.catalog,.inspector,.popup,.settingsPage,.modelForm,.dialogBody,.composeBlock,.messages,.where,.home,.assistant,.tabs,.details',
        ),
      ]
        .filter((e) => e.offsetWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className, e.scrollWidth - e.clientWidth])
      const log = document.querySelector('.messages')
      const tail = log ? Math.round(log.scrollHeight - log.clientHeight - log.scrollTop) : null
      const covered = []
      for (const el of document.querySelectorAll(
        '.popup,.controls .send,.reviewActions .primary,.modelDialog[open] .primary',
      )) {
        if (
          !el.offsetWidth ||
          document.querySelector('.viewer.large') ||
          (!el.closest('dialog') && document.querySelector('dialog[open]'))
        )
          continue
        const r = el.getBoundingClientRect()
        if (
          r.y < 0 ||
          r.bottom > innerHeight + 1 ||
          !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          covered.push(el.className)
      }
      return { w: innerWidth, h: innerHeight, rects, clips, tail, covered }
    })
    if (
      layout &&
      width === 1280 &&
      [
        'home',
        'short',
        'chat',
        'long',
        'general',
        'models',
        'add',
        'archive',
        'assets',
        'center',
      ].includes(name)
    ) {
      const html = await p.evaluate(() => {
        const copy = document.getElementById('root').cloneNode(true)
        copy
          .querySelectorAll('textarea')
          .forEach(
            (el, i) => (el.textContent = document.querySelectorAll('#root textarea')[i].value),
          )
        copy
          .querySelectorAll('input[type=password],input[type=file]')
          .forEach((el) => el.removeAttribute('value'))
        return copy.outerHTML
      })
      fs.writeFileSync(join(out, name + '.html'), html)
    }
    if (info.w !== width || info.h !== height) throw Error('viewport')
    fs.appendFileSync(join(out, 'metrics.jsonl'), JSON.stringify({ name, native, ...info }) + '\n')
    await p.screenshot({ path: join(out, name + '-' + width + '.png'), scale: 'css' })
    if (info.clips.length || info.covered.length || Math.abs(info.tail ?? 0) > 1)
      throw Error(name + ' ' + JSON.stringify(info))
  }
  console.log(name)
}
try {
  await loc(empty ? '.welcome' : '.online').waitFor()
  if (empty) {
    await shot('temporary', true)
    await hit('能力')
    await shot('blank')
    await esc()
    await hit('设置')
    await hit('归档')
    await shot('empty-archive')
    await hit('模型')
    await hit('添加模型')
    await p.getByLabel('Base URL').fill('http://127.0.0.1:9451/v1')
    await p.getByLabel('模型 ID').fill('poster-model')
    await p.getByLabel('显示名称').fill('海报助手')
    await hit('保存')
    await hit('编辑 海报助手')
    await shot('edit-model')
    await esc()
    await hit('移除 海报助手')
    await shot('remove-model')
    await esc()
    await hit('返回工作台')
    await hit('收起侧栏')
    await shot('collapsed')
    if (await loc('main').evaluate((e) => e.offsetWidth > 0)) await hit('展开侧栏')
  } else {
    await shot('home', true)
    await hit('切换工作区')
    await shot('workspaces', true)
    await p.getByText('暂无其他工作区').waitFor()
    await shot('no-other-workspaces')
    await esc()
    await loc('.engine').click()
    await shot('picker', true)
    await esc()
    await input.fill('一段未发送的构图说明')
    await hit('添加')
    await shot('more', true)
    await p.getByText('引用文本文件').first().click()
    await shot('files')
    await esc()
    await hit('添加')
    await hit('放弃草稿…')
    await shot('discard')
    await p.locator('dialog').getByText('放弃草稿', { exact: true }).last().click()
    await hit('搜索')
    await shot('search')
    await esc()
    await loc('.threadRow').hover()
    await loc('.threadRow .icon').click()
    await shot('options')
    await hit('重命名')
    await shot('rename')
    await esc()
    if (layout) {
      await hit('第一幕的镜头节奏')
      await shot('short', true)
    }
    await hit('长文与代码')
    await input.fill('山谷的晨雾。'.repeat(140))
    await shot('long', true)
    const log = loc('.messages')
    await log.evaluate((el) => (el.scrollTop = 25))
    await p.waitForTimeout(100)
    await input.fill('')
    await p.waitForTimeout(120)
    if (
      !reference &&
      (await log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop < 60))
    )
      throw Error('Lost reading position')

    await hit('山谷海报的构图建议')
    await shot('chat', true)
    await loc('.messages article').hover()
    await p.screenshot({ path: join(out, 'hover-1280.png'), scale: 'css' })
    await hit('设置')
    await shot('general', true)
    const goal = p.getByLabel('项目偏好', { exact: true })
    await goal.fill('海报采用冷暖对比，正文使用中文。')
    await hit('保存项目偏好')
    await btn('保存项目偏好').evaluate((e) => e.blur())
    await p.getByText('修订 1').waitFor()
    await goal.fill('')
    await hit('清空项目偏好')
    await shot('clear')
    await esc()
    await hit('取消编辑项目偏好')
    await hit('归档')
    await shot('archive', true)
    await loc('.archiveRow .danger').click()
    await shot('delete')
    await esc()
    await hit('模型')
    await shot('models', true)
    await hit('添加模型')
    await shot('add', true)
    await p.getByLabel('Base URL').fill('http:')
    await shot('invalid')
    await esc()
    await hit('返回工作台')
    await hit('能力')
    await shot('center', true)
    await esc()
    await hit('素材')
    await shot('assets', true)
    await hit('新对话')
    if (!reference) {
      await input.fill('分镜图和山谷的气氛。'.repeat(80))
      await hit('添加')
      await p.getByText('引用文本文件').first().click()
      const [choose] = await Promise.all([
        p.waitForEvent('filechooser'),
        p.getByText('选择文件', { exact: false }).first().click(),
      ])
      await choose.setFiles({
        name: '雾谷参考.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('清晨'),
      })
      await shot('attachment', true)
      await p.getByTitle('移除 雾谷参考.txt').click()
      await input.fill('')

      if (live) {
        await input.fill('给月球小镇取一个四字中文名，只回复名字。')
        await hit('发送消息')
        await p.getByText('1 轮', { exact: true }).waitFor({ timeout: 30000 })
        await input.fill('用刚才的名字写一段 50 字的开场旁白，描写第一艘飞船抵达时的场景。')
        await hit('发送消息')
        await p.getByText('2 轮', { exact: true }).waitFor({ timeout: 30000 })
        await shot('pi', true)
      }
    }
  }
} catch (e) {
  console.log((await loc('body').innerText()).slice(-700))
  throw e
} finally {
  await app.close()
}
