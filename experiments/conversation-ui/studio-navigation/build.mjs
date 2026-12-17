// Patch the renderer only in Vite's in-memory module graph. Never write to src or dist.
import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('.', import.meta.url))
const out = fs.mkdtempSync('/tmp/taichu-editor-lab-')
console.log(out)
// This comparison predates the production sidebar. Keep all variants on the same baseline.
const source = join(out, 'baseline')
fs.mkdirSync(source)
const tar = execFileSync(
  'git',
  [
    'archive',
    '7772a36ee7b43bdd70d93e083834b8c2ed66923c',
    'src/renderer',
    'src/shared',
    'tsconfig.json',
    'package.json',
  ],
  { maxBuffer: 16 * 1024 * 1024 },
)
execFileSync('tar', ['-xf', '-', '-C', source], { input: tar })
fs.symlinkSync(join(process.cwd(), 'node_modules'), join(source, 'node_modules'))

function edit(code, id) {
  function patch(a, b) {
    if (!code.includes(a)) throw Error(id + ' missing ' + a)
    code = code.replace(a, () => b)
  }
  if (id.endsWith('/renderer/main.tsx')) {
    code = "import '" + dir + "mock.mjs'\nimport {Rail,useLab} from '" + dir + "Lab.jsx'\n" + code
    patch(
      "const [tab, go] = useState<Page>('home')",
      "const [tab, go] = useState<Page>('home')\n const lab=useLab(tab)",
    )
    patch(
      '    setOpened(false)',
      `    if(s?.workspaceId==='s0'&&!window.demoVisited&&!location.search.includes('start=home')){window.demoVisited=true;setOpened(true);go('video')}else setOpened(false)`,
    )
    patch(
      "const hidden = !inSettings && (collapsed || tab === 'video' || (editor && focused))",
      'const hidden = !inSettings && (lab.editing ? lab.slim || lab.full : collapsed || (editor && focused))',
    )
    patch(
      "(hidden ? ' collapsed' : '')",
      "(hidden ? ' collapsed' : '')+' choice-'+lab.v+(lab.editing?' inStudio':'')+(lab.slim?' slim':'')+(lab.full?' focusMode':'')",
    )
    patch(
      '      <header className="top">',
      '      <header className="top"><div className="lights" aria-hidden="true"/>',
    )
    patch(") : tab === 'video' ? (", ") : tab === 'video' && hidden ? (")
    patch('        {editor ? (', '        {lab.focusButton}{editor ? (')
    patch(
      '        {inSettings ? (\n          <aside',
      "        {lab.editing && hidden ? (lab.slim&&!lab.full?<Rail expand={lab.toggle} choose={picker('switch')} home={()=>openChat()} search={searchButton()} threads={chat.threads} chat={openChat} asset={()=>go('assets')} project={()=>openCapability(video)} manage={manage} settings={()=>settings('general')} />:null) : inSettings ? (\n          <aside",
    )
    patch('key={key + position}', 'key={key + position} rail={lab.slim}')
    patch('onClick={() => collapse(true)}', 'onClick={()=>lab.editing?lab.toggle():collapse(true)}')
    patch('{collapseButton}', "{(!lab.editing||lab.v!=='a')&&collapseButton}")
    patch(
      'className="workspaceItem"\n                  title={videoTitle}',
      'className="workspaceItem" aria-pressed={lab.editing} title={videoTitle}',
    )
    patch(
      "tab === 'video',\n                  video.title",
      'false,\n                  video.title',
    )
    patch('      </dialog>', '      </dialog>{lab.strip}')
  }
  if (id.endsWith('/renderer/WorkspacePicker.tsx')) {
    patch('function WorkspacePicker({ state,', 'function WorkspacePicker({ rail,state,')
    patch("          '切换'", "          rail?<Folder/>:'切换'")
  }
  if (id.endsWith('/renderer/video/VideoStudio.tsx')) {
    patch('  if (!props.visible) return null', '')
    patch('className="vp" aria-label', 'className="vp" hidden={!props.visible} aria-label')
    patch('          工作台', '          <span>工作台</span>')
    patch('onClick={props.home} title=', 'onClick={props.home} aria-label="返回工作台" title=')
  }
  if (id.endsWith('/renderer/video/Monitor.tsx')) {
    patch('      media?.pause()', '      if (!studio.visible) play(false)\n      media?.pause()')
  }
  if (id.endsWith('/renderer/video/useStudio.ts')) {
    code = "import {picture,startPosition} from '" + dir + "mock.mjs'\n" + code

    patch(
      "const [episodeId, episodeSelect] = useState('')",
      "const [initial] = useState(startPosition); const [episodeId, episodeSelect] = useState(initial.episode??'')",
    )
    patch(
      "const [shotId, shotSelect] = useState('')",
      "const [shotId, shotSelect] = useState(initial.shot??'')",
    )
    patch('assetUrl(scope(0), key)', 'picture(key)')
  }
  return code
}
const result = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'local-nav',
      enforce: 'pre',
      transform(src, id) {
        if (id.includes('/src/renderer/') && /\.tsx?$/.test(id)) return edit(src, id)
      },
    },
  ],
  define: { 'process.env.NODE_ENV': '"production"' },
  esbuild: { jsx: 'automatic' },
  build: {
    write: false,
    target: 'es2022',
    cssCodeSplit: false,
    lib: { entry: join(source, 'src/renderer/main.tsx'), formats: ['iife'], name: 'Lab' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})
const assets = result[0].output
const js = assets.find((x) => x.type === 'chunk').code
const css = assets.find((x) => x.fileName.endsWith('.css')).source
const custom = fs.readFileSync(join(dir, 'lab.css'), 'utf8')
fs.writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data:;media-src data:"><title>太初 · 短剧导航对照</title><style>${css}</style><style id="experiment">${custom}</style><div id="root"></div><script>${js.replaceAll('</script', '<\\/script')}</script></html>`,
)
