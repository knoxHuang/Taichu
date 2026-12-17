// Patch the renderer only in Vite's in-memory module graph. Never write to src or dist.
import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = fileURLToPath(new URL('.', import.meta.url))
const out = fs.mkdtempSync('/tmp/taichu-return-lab-')
console.log(out)
// Keep all variants on the released global sidebar implementation.
const source = join(out, 'baseline')
fs.mkdirSync(source)
const tar = execFileSync(
  'git',
  [
    'archive',
    'afaf7982a1783d88a39d864f575e753af98b785e',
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
  if (id === dir + 'mock.mjs') {
    patch(
      'const doc = data(i)',
      `const doc=data(i)
      const blank=i===0&&q.get('scene')==='empty'
      if(!i&&q.get('scene')==='long'){
        doc.name='末班车驶过的最后一个雨夜 · 第二季特别篇'
        doc.episodes[1].name='第 02 集 · 留在站台上的那盏灯'
      }`,
    )
    patch('saved: true', 'saved: !blank')
    patch('turns: turns(i)', 'turns: blank?[]:turns(i)')
    patch(
      'project: doc, assets, jobs: []',
      'project: blank?undefined:doc, assets:blank?[]:assets, jobs: []',
    )
    patch('w.past.push(st.project)', 'p.saved=true; w.past.push(st.project)')
    patch(
      "if (!first || q.get('start') === 'home')",
      "if (!first || !active.studio.project || q.get('start') === 'home')",
    )
  }
  if (id.endsWith('/renderer/main.tsx')) {
    code =
      "import '" +
      dir +
      "mock.mjs'\nimport {useReturnStudy,scene} from '" +
      dir +
      "ReturnBar.jsx'\n" +
      code
    patch(
      '  const hasMessages =',
      '  const study=useReturnStudy({tab,compact,focused,thread:chat.thread})\n  const hasMessages =',
    )
    patch(
      '    setOpened(false)',
      `    if (s?.workspaceId==='s0'&&!window.studyVisited) {
      window.studyVisited=true
      if(scene==='chat'||scene==='long')chat.select('thread-0')
      if(scene==='draft')chat.edit('等列车停稳，再切到站台。')
      if(new URLSearchParams(location.search).get('start')!=='home'){setOpened(true);go('video')}
    }else setOpened(false)`,
    )
    patch(
      '                visible={inStudio}',
      '                visible={inStudio} returnAction={study.action}',
    )
    patch('      </dialog>', '      </dialog>{study.strip}')
  }
  if (id.endsWith('/renderer/video/VideoStudio.tsx')) {
    const start = code.indexOf('<button onClick={props.home}')
    const end = code.indexOf('{p && e && state &&', start)
    if (start === -1 || end <= start) throw Error('Return action not found')
    const original = code.slice(start, end)
    patch(
      original,
      `{props.returnAction==='full'?<>${original}</>:props.returnAction==='icon'?
     <button className="returnIcon" title="返回工作台" aria-label="返回工作台" onClick={props.home}><ArrowLeft/></button>:null}
    `,
    )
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
      name: 'return-study',
      enforce: 'pre',
      transform(src, id) {
        if (id === dir + 'mock.mjs' || (id.includes('/src/renderer/') && /\.tsx?$/.test(id)))
          return edit(src, id)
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
const custom = fs.readFileSync(join(dir, 'return.css'), 'utf8')
fs.writeFileSync(
  join(out, 'index.html'),
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';img-src data:;media-src data:"><title>太初 · 返回入口对照</title><style>${css}</style><style id="experiment">${custom}</style><div id="root"></div><script>${js.replaceAll('</script', '<\\/script')}</script></html>`,
)
