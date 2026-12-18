import fs from 'node:fs'
import { join } from 'node:path'
import { fail } from '../shared/protocol.ts'
import type { Composition } from '../shared/composition.ts'

// Projects are editable copies. Never import a file from this directory into the host.
export function createProject(root: string, pack: Composition) {
  for (const path of [join(root, '..'), root]) {
    if (!fs.existsSync(path)) fs.mkdirSync(path, { mode: 0o700 })
    if (!fs.lstatSync(path).isDirectory() || fs.realpathSync(path) !== join(path))
      fail('PACK_STORAGE')
  }
  const dir = join(root, pack.id)
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const source = fs.readFileSync(new URL('../shared/composition.' + ext, import.meta.url), 'utf8')
  const files: Record<string, string> = {
    'pack.json': JSON.stringify(pack, null, 2),
    'package.json': JSON.stringify(
      {
        name: pack.id,
        version: '0.0.0',
        private: true,
        type: 'module',
        engines: { node: '>=24.15' },
        scripts: { test: 'node test.mjs', start: 'node index.mjs' },
      },
      null,
      2,
    ),
    ['composition.' + ext]: source,
    'index.mjs': `import {readFileSync} from 'node:fs'
import {validComposition, textAction, templates} from './composition.${ext}'
export const pack=JSON.parse(readFileSync(new URL('./pack.json',import.meta.url)))
if(!validComposition(pack))throw Error('能力包配置无效')
export function describe(){return {name:pack.name,view:templates[pack.kind][0],parts:pack.parts}}
export function run(input){
  if(pack.kind!=='tool')throw Error('当前模板没有文本动作')
  return textAction(pack.parts[0],input)
}
if(import.meta.main) console.log(process.argv[2]===undefined?describe():run(process.argv[2]))`,
    'test.mjs': `import assert from 'node:assert/strict'
import {describe,pack,run} from './index.mjs'
assert.equal(pack.id,${JSON.stringify(pack.id)})
assert(describe().name.trim())
if(pack.kind==='tool'){
 const [input,expected]={dedupe:['甲\\n甲\\n乙','甲\\n乙'],count:['甲 乙','2'],json:['[1]','[\\n  1\\n]']}[pack.parts[0]]
 assert.equal(run(input),expected)
}`,
    'README.md': `# 太初组合能力项目

使用 Node.js 24.15+，无需安装依赖。运行 npm test 校验声明，npm start 查看组合。文本工具支持 npm start -- "待处理文本"。

pack.json 定义名称、组件和用途。index.mjs 是本地开发入口，composition.${ext} 提供本版声明校验和纯文本动作。界面由太初内置组件渲染。

太初保留创建时确认的配置，不会自动加载此目录。修改后的代码、权限或依赖需要另行审核和构建。移出能力包管理器会保留此目录。此格式不替代受信 Studio SDK。
`,
  }
  if (ext === 'js') {
    for (const file of ['view.js', 'view.css'])
      files[file] = fs.readFileSync(join(import.meta.dirname, 'project-view', file), 'utf8')
    files['index.html'] = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'self' 'unsafe-inline';script-src 'self'">
<title>太初 · 独立预览</title><link rel="stylesheet" href="view.css">
<body style="height:100dvh;display:flex;flex-direction:column">
<label style="padding:12px">载入编辑后的 pack.json　<input type="file" accept=".json"></label>
<div id="project" style="display:flex;flex:1;min-height:0"></div>
<script type="application/json" id="initial">${JSON.stringify(pack).replaceAll('<', '\\u003c')}</script>
<script src="view.js"></script></body></html>`
    files['README.md'] +=
      '\n打开 index.html 可独立试用组件。修改 pack.json 后，使用页面顶部的文件选择框重新载入。离线预览不连接模型或工作区，不保存编辑内容。\n'
  }
  try {
    fs.mkdirSync(dir, { mode: 0o700 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') fail('PACK_EXISTS')
    throw e
  }
  // Leave any incomplete directory for inspection; never recursively clean a user-editable path.
  for (const [name, contents] of Object.entries(files)) {
    const path = join(dir, name)
    fs.writeFileSync(path, contents + '\n', { mode: 0o600, flag: 'wx', flush: true })
    if (fs.readFileSync(path, 'utf8') !== contents + '\n') fail('PACK_STORAGE')
  }
}
