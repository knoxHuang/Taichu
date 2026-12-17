// Only the developer's private build can change. No HTTP server or privileged remote URL.
import fs from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { resolveConfig, transformWithEsbuild } from 'vite'

export async function styles(page, folder, done = console.log) {
  const { build } = await resolveConfig({ root: 'src/renderer', configFile: false }, 'build', 'production')
  const chunks = fs.readdirSync(folder).filter(file => file.endsWith('.css'))
  const watchers = []
  for (const entry of fs.globSync('src/renderer/**/*.tsx')) {
    const imports = [...fs.readFileSync(entry,'utf8').matchAll(/^import ['"](.+\.css)['"]/gm)]
    if(!imports.length)continue
    const paths=imports.map(m=>join(dirname(entry),m[1]))
    async function compile(){
      const input = paths.map(path=>fs.readFileSync(path,'utf8')).join('\n')
      if(/@import\b|url\s*\(/i.test(input))throw Error('新增样式资源后，请重新完整构建。')
      const {code,warnings}=await transformWithEsbuild(input,entry+'.css',{
        target:build.cssTarget, charset:'utf8', minify:true, loader:'css', sourcemap:false
      })
      if(warnings.length)throw Error(warnings.map(w=>w.text).join('\n'))
      return code
    }
    let last=await compile()
    const chunk=chunks.find(file=>fs.readFileSync(join(folder,file),'utf8')===last)
    if(!chunk)throw Error('样式与正式构建不同，请先重新构建 '+entry)
    const file=join(folder,chunk)
    let version=0
    async function refresh(){
      const request=++version
      const code=await compile()
      if(request!==version||code===last)return
      fs.writeFileSync(file+'.tmp',code)
      fs.renameSync(file+'.tmp',file)
      last=code
      await page.evaluate(async ({chunk,request})=>{
        const item=[...document.querySelectorAll('link[rel="stylesheet"]')].find(link=>new URL(link.href).pathname.endsWith('/'+chunk))
        if(!item)return
        const next=item.cloneNode()
        next.href=item.href.split('?')[0]+'?'+request
        const ready=new Promise((resolve,reject)=>{next.onload=resolve;next.onerror=reject})
        item.after(next)
        await ready
        item.remove()
      },{chunk,request})
      done(entry)
    }
    for (const dir of new Set(paths.map(dirname))) {
      watchers.push(fs.watch(dir,(_event,file)=>{
        if(!file||paths.includes(join(dir,file)))refresh().catch(e=>console.error(e.message))
      }))
    }
  }
  return ()=>watchers.forEach(w=>w.close())
}

if(import.meta.main){
  const home=fs.mkdtempSync('/tmp/taichu-styles-')
  const dir=join(home,'workspace')
  fs.cpSync('dist',join(home,'dist'),{recursive:true})
  fs.symlinkSync(resolve('node_modules'),join(home,'node_modules'),'dir')
  fs.copyFileSync('package.json',join(home,'package.json'))
  if(process.argv[2]) {
    const source=resolve(process.argv[2])
    if(!fs.statSync(join(source,'workspace.taichu.json')).isFile())throw Error('请指定已关闭的样例工作区。')
    fs.cpSync(source,dir,{recursive:true,filter:f=>!f.endsWith('.taichu.lock')})
  } else {
    fs.mkdirSync(dir)
    const { workspace }=await import('../../dist/core/store.js')
    workspace(dir,true)
  }
  console.log('开发副本',home)
  const app = await _electron.launch({
    args:[join(home,'dist/desktop/main.js'),dir,'--user-data-dir='+join(home,'profile')],
    env:{HOME:home,PATH:process.env.PATH,LANG:process.env.LANG,TAICHU_NODE:process.execPath,TAICHU_PI_DIR:'disabled'}
  })
  try{
    const page=await app.firstWindow()
    const stop=await styles(page,join(home,'dist/ui/assets'))
    console.log('已监听当前 CSS。修改其他文件后请重启。')
    app.on('close',stop)
  } catch(e) {
    await app.close()
    throw e
  }
}
