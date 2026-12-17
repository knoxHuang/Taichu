// Assemble the visual study without changing the previous layout experiment.
const fs = require('node:fs')
const path = require('node:path')
const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const icons = require('lucide-react')
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8')
const [art, output] = process.argv.slice(2)
if (!art || !output) throw Error('node build.cjs <1586x992 reference PNG> <output.html>')
// A previously delivered standalone page also carries its own reference sheet.
const sheet = art.endsWith('.html') ? Buffer.from(readSheet(art), 'base64') : fs.readFileSync(art)
function readSheet(file) {
  const data = fs
    .readFileSync(file, 'utf8')
    .match(/\.still\.tile\{background-image:url\(data:image\/png;base64,([A-Za-z0-9+/=]+)\)/)
  if (!data) throw Error('Expected a Taichu dark study')
  return data[1]
}
if (
  sheet.toString('ascii', 1, 4) !== 'PNG' ||
  sheet.readUInt32BE(16) !== 1586 ||
  sheet.readUInt32BE(20) !== 992
)
  throw Error('Expected the supplied 1586 × 992 contact sheet')
const extra = {}
for (const name of 'House FolderOpen Layers Puzzle Search PanelRight PanelLeftClose PanelLeftOpen ChevronDown Grid2x2 List Gamepad2 Clapperboard ScanLine Check CircleHelp Contrast'.split(
  ' ',
)) {
  extra[name] = renderToStaticMarkup(createElement(icons[name]))
}
let html = read('../index.html')
function swap(first, next, body) {
  const i = html.indexOf(first),
    j = html.indexOf(next, i + first.length)
  if (i < 0 || j < 0) throw Error('Missing section ' + first)
  html = html.slice(0, i) + body + '\n' + html.slice(j)
}
swap('    function sidebar()', '    function context()', '')
swap('    function home()', '    function review()', '')
swap('    function chat(', '    const dialog =', read('studio.js'))
swap("      if (el.id === 'compare')", "    document.addEventListener('keydown'", '    })')
swap(
  '    const logo =',
  '    const images =',
  `const logo = '<svg class="logo" viewBox="0 0 42 42" fill="currentColor" aria-hidden="true"><path d="M1 37 17.5 5H27L12 37ZM17 37 29 13 41 37H27l-3-7-3.5 7Z"/></svg>'`,
)
html = html
  .replace('太初 · 对话工作台', '太初 · 暗色创作工作台')
  .replace('const icons = {', 'const icons = {' + JSON.stringify(extra).slice(1, -1) + ',')
  .replace(
    "const names = ['雾隐山居', '落日灯塔', '月下松林']",
    "const names = ['雾隐山居','落日灯塔','月下松林','断桥全景','岩背兽苏醒','信使特写','石灯亮起']",
  )
  .replace('target: 0,', 'target: 5,')
  .replace('levels: [1, 1, 1],', 'levels: [1,1,1,2,2,2,2],')
  .replace('opened: false,', 'opened: true,')
  .replace('baseline: 1,', 'baseline: 2,')

  .replace(
    /。将模拟回传红色读数 '[\s\S]*?'，不会写入原素材。/,
    '。可拖动画面分隔线检查细节，原素材保持不变。',
  )
  .replace(/'。红色通道 ' \+\s*50 \* t.to \+\s*' 已模拟回传。原素材未变。'/, "'。原素材保持不变。'")
  .replace('描述你的想法，例如「做一个农场小游戏」', '想怎样调整画面？')
  .replaceAll('s.pi ', 's.assist ')
  .replaceAll('!s.pi)', '!s.assist)')
  .replace("['pi', 'AI 提案'", "['assist', 'AI 提案'")
  .replace('pi: true,', 'assist: true,')
  .replace("btn('farmStart', '做一个农场游戏'", "btn('farmStart', '打开晴谷农场'")
  .replace(
    '本地演示工作区提供农场交互样例及三幅风景图。',
    '当前为离线交互原型。岩灯谷静帧来自界面参考图，缩略图放大后清晰度有限。',
  )
  .replaceAll("$('select').value", "$('dialog select').value")
  .replace("$('.tools input')?.focus()", "$('#level')?.focus()")
  .replace('    function handle(a) {', '    function handle(a) {if(studioAction(a))return;')

  .replace(
    '</style>',
    read('studio.css') +
      '\n.still.tile{background-image:url(data:image/png;base64,' +
      sheet.toString('base64') +
      ')}\n</style>',
  )
fs.writeFileSync(output, html, { flag: 'wx' })
