import { _electron } from 'playwright-core'
import { workspace } from '../../../src/core/store.ts'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const home=fs.mkdtempSync('/tmp/access-tiny-')
const dir=home+'/样本'
fs.mkdirSync(dir)
workspace(dir,true)
const app=await _electron.launch({args:['dist/desktop/main.js',dir,'--user-data-dir='+home+'/profile'],env:{HOME:home,PATH:process.env.PATH,TAICHU_NODE:process.execPath}})
try{
  const p=await app.firstWindow()
  p.setDefaultTimeout(5000)
  await app.evaluate(({dialog})=>{dialog.showMessageBoxSync=()=>1})
  const b=name=>p.getByRole('button',{name,exact:true})
  await p.locator('.online').waitFor()
  const box=p.getByLabel('对话消息')
  await box.fill('未发送')
  await b('添加').click()
  const item=p.getByRole('group',{name:'添加菜单'}).getByText('管理模型')
  const n=await item.count()
  console.log('items',n)
  assert.equal(n,Number(process.argv[2]))
  if(n){
    await item.click()
    await b('添加模型').waitFor()
    await b('返回工作台').click()
  }else await p.keyboard.press('Escape')
  assert.equal(await box.inputValue(),'未发送')
  console.log('focus',await p.evaluate(()=>document.activeElement.ariaLabel||document.activeElement.tagName))
  await p.keyboard.press('Meta+k')
  await p.getByRole('dialog',{name:'搜索'}).waitFor()
  console.log('draft and keyboard OK')
}finally{await app.close()}
