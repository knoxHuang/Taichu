import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'

// Instrument a fresh compiled copy. Never patch the checkout or a supplied workspace.
export function assemble(home) {
  fs.cpSync('pilot/app/dist', join(home, 'dist'), { recursive: true, errorOnExist: true, force: false })
  fs.copyFileSync('pilot/app/package.json', join(home, 'package.json'))
  fs.symlinkSync(fs.realpathSync('node_modules'), join(home, 'node_modules'))
  for (const name of ['pilot.mjs', 'offers.mjs'])
    fs.copyFileSync(new URL(name, import.meta.url), join(home, 'dist/core/agent', name))
  fs.cpSync(new URL('./adapters/', import.meta.url), join(home, 'dist/core/agent/adapters'), {
    recursive: true,
  })
  function inject(file, match, addition) {
    const path = join(home, 'dist', file)
    const source = fs.readFileSync(path, 'utf8')
    assert.equal(source.split(match).length, 2, match)
    fs.writeFileSync(
      path,
      source.replace(match, () => addition + '\n' + match),
    )
  }
  inject('core/chat.js', 'export function conversations(', "import {discover} from './agent/pilot.mjs'")
  inject(
    'core/chat.js',
    'if (context.native) {',
    `
    if(!context.native){
      const result=await discover(operations,s,x,view,attempt)
      if (result) {
        if(attempt.aborted)fail('CANCELLED')
        run.first.save(result)
        return {modelResponded:true}
      }
    }`,
  )
  inject(
    'desktop/chatEditorBridge.js',
    "if (!live() || x.op !== 'chat'",
    `
    if(edit.discovery && edit.phase==='review'){
      if(!live() || x.op!=='chat' || x.approval==='chat' || edit.target!==x.workspaceId) return {error:'CHANGED'}
      const choice=await dialog.showMessageBox(win,{
        type:'question',title:'新建工程确认',message:'在当前工作区新建并保存？',
        detail:edit.summary+'\\n仅新建，不覆盖、不发布。',buttons:['取消','确认创建'],defaultId:0,cancelId:0,signal:finished.signal
      })
      return live() && choice.response===1?{approved:true}:{error:'DENIED'}
    }`,
  )
}
