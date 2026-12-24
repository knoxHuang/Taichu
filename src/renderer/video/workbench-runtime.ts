// @ts-nocheck
// R3's imperative renderer owns its ShadowRoot. The typed mount and save port are its host boundary.
import { skin } from './workbench-skin.ts'
import { ICONS } from './workbench-icons.ts'
import type { WorkbenchLibrary } from '../../shared/video.ts'

type WorkbenchPort = {
  initial?: WorkbenchLibrary
  save: (data: WorkbenchLibrary) => Promise<void>
  dirty: (changed: boolean) => void
  mediaTools: () => void
}
const markup="<div id=\"app\"><header id=\"mast\"></header><div class=\"desk\"><nav id=\"rail\" aria-label=\"工作区\"></nav><main><div id=\"head\"></div><div id=\"work\"></div><section id=\"dock\" aria-label=\"时间线\"></section></main><aside id=\"aside\" aria-label=\"检查器与导演\"></aside></div><footer id=\"foot\"></footer></div>\n<dialog id=\"dialog\" aria-labelledby=\"dialog-title\"></dialog><div id=\"toast\" role=\"status\" aria-live=\"polite\"></div>"

let sheet: CSSStyleSheet | undefined
export function mountWorkbench(surface: ShadowRoot, port: WorkbenchPort): {
  dispose(): void
  pause(): void
} {
 const life=new AbortController(),signal=life.signal
 const listen=(type,fn,options)=>surface.addEventListener(type,fn,{...(typeof options==='boolean'?{capture:options}:options),signal})
 const scheduleFrame=fn=>requestAnimationFrame(time=>{if(!signal.aborted)fn(time)})
 const unscheduleFrame=cancelAnimationFrame
 if(!sheet){sheet=new CSSStyleSheet();sheet.replaceSync(skin)}
 surface.adoptedStyleSheets=[sheet]
 function fragment(markup){
  const template=document.createElement('template')
  // Chromium's host CSP rejects style attributes from HTML. Apply these
  // trusted layout declarations through CSSOM, without changing the CSP.
  template.innerHTML=markup.replace(/ style="/g,' data-r3-style="')
  for(const element of template.content.querySelectorAll('[data-r3-style]')){
   const declarations=element.getAttribute('data-r3-style')||''
   element.removeAttribute('data-r3-style')
   for(const declaration of declarations.split(';')){
    const colon=declaration.indexOf(':')
    if(colon>0)element.style.setProperty(declaration.slice(0,colon).trim(),declaration.slice(colon+1).trim())
   }
  }
  return template.content
 }
 const content=(target,markup)=>target.replaceChildren(fragment(markup))
 content(surface,markup)
// 项目与剪辑模型
const FPS=25
const uid=()=>crypto.randomUUID()
const clone=structuredClone
const token=()=>uid().slice(0,8)
const color=['#5c6d68','#596a7c','#716250','#646454','#64595c','#505a6e']
const blankUI=()=>({x:22,y:12,k:1,selected:null,frame:0,mode:'inspect',draft:'',proposal:null,chat:[],timeline:true})
const newEpisode=(name)=>({id:uid(),name,blocks:[],shots:[],nodes:[],edges:[],groups:[],notes:[],exports:[],snapshots:[],mix:{ambience:0,music:0,musicAt:0},order:[],ui:blankUI()})
const createProject=(name)=>({id:uid(),name,ratio:'9:16',episodes:[newEpisode('未命名分集')],assets:[]})
function seed(){
 const p=createProject('凌晨四点的回信')
 p.assets=[
  {id:'lin',name:'林声',kind:'role',rev:'R03',description:'夜班收发员，袖口沾雨。说话很轻。',tone:0},
  {id:'zh',name:'周芮',kind:'role',rev:'R02',description:'车站调度员。始终背向时钟。',tone:2},
  {id:'waiting',name:'旧候车厅',kind:'scene',rev:'R04',description:'凌晨，东窗发蓝，广播间透出暖光。',tone:1},
  {id:'letter',name:'未寄出的信',kind:'prop',rev:'R01',description:'米色信封，折角有一道蓝色墨痕。',tone:4},
  {id:'rain',name:'窗外雨声',kind:'audio',rev:'R01',description:'环境轨占位。',tone:3}
 ]
 const ep=p.episodes[0]
 ep.name='末班信'; ep.ui.mode='inspect'
 const second=newEpisode('无人接听'); p.episodes.push(second)
 for(const [e,rows] of [[ep,[['门缝里的光','林声推开候车厅的门。','林声','还有人吗？',100],['柜台上的信','周芮从柜台下取出信封。','周芮','这封信，没有地址。',125],['回头之前','林声停了一下，伸手去接。','林声','我知道该送给谁。',93]]],[second,[['空的广播间','周芮拨通旧分机。','周芮','还是无人接听。',110],['窗边回声','林声看向门外。','林声','我听见了。',90]]]]){
  for(const [name,text,who,line,frames] of rows){
   const j=e.shots.length,s=addShot(e,name,frames)
   const b=addBlock(e,name,text)
   b.lines=[{id:uid(),role:who==='林声'?'lin':'zh',text:line}]
   s.cues=b.lines.map(x=>({id:x.id,role:x.role,line:x.text,caption:x.text,start:20+j*4,length:Math.min(48,frames-24),take:'试音占位',gain:100,origin:b.id}))
   s.stamp=JSON.stringify({id:b.id,rev:b.rev})
   s.action=text;s.size=j===1?'近景':'中景';s.camera=j===1?'柜台正面':'门内侧';s.prompt=text+' 低反差，固定机位。'
   const ids=[b.id,who==='林声'?'lin':'zh','waiting',...(j===1?['letter']:[])]
   for(const from of ids)e.edges.push({from,to:s.id,kind:'ref'})
   e.edges.push({from:s.id,to:'gen:'+s.id,kind:'flow'})
   s.takes=[makeTake(p,e,s,0),...(j===0?[makeTake(p,e,s,1)]:[])]
   s.used=s.takes[0].id
  }
  e.ui.selected=e.shots[0].id
 }
 ep.ui.frame=26
 ep.notes=[{id:uid(),cut:cutToken(ep),shot:ep.shots[0].id,local:26,frame:26,text:'门推开时留半拍，先听见雨。',status:'待处理'}]
 return p
}
function addShot(e,name,frames=100){
 const s={id:uid(),name,action:'',frames,size:'中景',camera:'',actionNote:'',cues:[],prompt:'',takes:[],used:null,locked:false,job:null,blocking:{x:50,y:55,angle:0},stamp:null}
 e.shots.push(s);e.order.push(s.id);e.ui.selected=s.id;return s
}
function addBlock(e,name,text=''){const b={id:uid(),name,text,rev:'R01',lines:[]};e.blocks.push(b);return b}
function snapshotInputs(p,e,s){
 return e.edges.filter(x=>x.to===s.id&&x.kind==='ref').map(x=>{
  const b=e.blocks.find(b=>b.id===x.from)
  if(b)return {id:b.id,name:b.name,rev:b.rev,text:b.text,lines:b.lines,...(b.draft?{state:'待配置'}:{})}
  const a=p.assets.find(a=>a.id===x.from)||e.nodes.find(a=>a.id===x.from)
  return a?{id:a.id,name:a.name,rev:a.rev,text:a.description,...(a.draft?{state:'待配置'}:a.state&&a.state!=='可用'?{state:a.state}:{})}:null
 }).filter(Boolean)
}
function genStamp(p,e,s){return JSON.stringify({inputs:snapshotInputs(p,e,s),execute:e.edges.some(x=>x.from===s.id&&x.to==='gen:'+s.id),action:s.action,size:s.size,camera:s.camera,prompt:s.prompt,blocking:s.blocking})}
function makeTake(p,e,s,tone){return {id:uid(),name:'V'+String(s.takes.length+1+(tone===1&&s.takes.length===0?1:0)).padStart(2,'0'),tone,inputs:snapshotInputs(p,e,s),stamp:genStamp(p,e,s),prompt:s.prompt,date:Date.now()}}
const usedTake=s=>s?.takes.find(t=>t.id===s.used)
const adopted=e=>e.order.map(id=>e.shots.find(s=>s.id===id)).filter(s=>usedTake(s))
function cutRows(e){
 let start=0
 return adopted(e).map(s=>{const row={s,start,end:start+s.frames};start=row.end;return row})
}
const cutAt=(e,frame)=>cutRows(e).find(r=>r.end>frame)||cutRows(e).at(-1)
const total=e=>cutRows(e).at(-1)?.end||0
const changed=(p,e,s)=>!!usedTake(s)&&usedTake(s).stamp!==genStamp(p,e,s)
function cutManifest(e){return {mix:e.mix,picture:cutRows(e).map(({s,start})=>({id:s.id,title:s.name,frames:s.frames,at:start,take:usedTake(s),cues:s.cues}))}}
function cutToken(e){
 const text=JSON.stringify(cutManifest(e))
 let a=2166136261,b=5381
 for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i)}
 return 'C-'+(a>>>0).toString(36).toUpperCase()+'-'+(b>>>0).toString(36).toUpperCase()
}
function canTime(s,c,start,length=c.length){
 return Number.isInteger(start)&&Number.isInteger(length)&&start>=0&&length>0&&start+length<=s.frames&&
 !s.cues.some(o=>o.id!==c.id&&o.start<start+length&&start<o.start+o.length)
}
function syncBlock(e,b,s){
 // Older snapshots can identify their original script lines by ID, including lines changed since adoption.
 const sourceIds=new Set([
  ...b.lines.map(l=>l.id),
  ...(b.applied||[]),
  ...s.takes.flatMap(t=>t.inputs.filter(input=>input.id===b.id).flatMap(input=>(input.lines||[]).map(line=>line.id)))
 ])
 const isSource=c=>c.origin===b.id||!c.origin&&sourceIds.has(c.id)
 const previous=s.cues.filter(isSource),manual=s.cues.filter(c=>!isSource(c))
 const preserved=b.lines.flatMap(l=>{
  const cue=previous.find(c=>c.id===l.id)
  return cue?[cue]:[]
 })
 const reserved=[...manual,...preserved]
 const planned=[]
 for(const l of b.lines){
  const old=preserved.find(c=>c.id===l.id)
  const length=old?.length??Math.min(42,s.frames)
  let start=old?.start??(planned.length?planned.at(-1).start+planned.at(-1).length+2:0)
  if(!old)for(const cue of [...reserved,...planned].sort((a,b)=>a.start-b.start)){
   if(cue.start<start+length&&start<cue.start+cue.length)start=cue.start+cue.length+2
  }
  const unchanged=old?.role===l.role&&old.line===l.text
  planned.push({id:l.id,origin:b.id,role:l.role,line:l.text,caption:unchanged?old.caption:l.text,start,length,take:unchanged?old.take:'',gain:old?.gain??100})
 }
 const cues=[...manual,...planned].sort((a,b)=>a.start-b.start)
 if(cues.some(cue=>!canTime({...s,cues},cue,cue.start)))throw Error('本次同步会使对白重叠或超出镜尾。请调整已有对白或延长镜头，再重新同步。')
 s.action=b.text;s.cues=cues
 s.stamp=JSON.stringify({id:b.id,rev:b.rev})
}
const names={script:'剧本段落',role:'角色',scene:'场景',prop:'道具',image:'图片',audio:'声音',video:'视频',text:'文本',shot:'分镜',gen:'生成任务',take:'候选',use:'采用版',film:'交付',group:'分组'}
const ico={script:'FileText',role:'UserRound',scene:'Mountain',prop:'Package',image:'Image',audio:'AudioLines',video:'Film',text:'Type',shot:'Clapperboard',gen:'Workflow',take:'Images',use:'CircleCheck',film:'Archive',group:'Group'}
const revision=v=>'R'+String((Number(v?.slice(1))||0)+1).padStart(2,'0')

// 画布、表单和时间线视图
const ehtml=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const html=ehtml
const icon=(n)=>'<span class="glyph" aria-hidden="true">'+(ICONS[n]||'')+'</span>'
const B=(action,text,{i='',value='',cls='',disabled=false,title='',press}={})=>'<button type="button" data-a="'+html(action)+'"'+(value!==''?' data-v="'+html(value)+'"':'')+' class="'+cls+'"'+(disabled?' disabled':'')+(title?' title="'+html(title)+'" aria-label="'+html(title)+'"':'')+(press!=null?' aria-pressed="'+press+'"':'')+'>'+ (i?icon(i):'')+html(text)+'</button>'
const tag=(v,kind='')=>'<span class="tag '+kind+'">'+html(v)+'</span>'
const tc=f=>{f=Math.max(0,+f||0);return [Math.floor(f/1500),Math.floor(f/25)%60,f%25].map(v=>String(v).padStart(2,'0')).join(':')}
const num=(e,s)=>'镜 '+String(e.shots.indexOf(s)+1).padStart(2,'0')
const field=(label,name,value='',type='text',opts={})=>'<label class="field"><span>'+html(label)+'</span>'+(type==='area'?'<textarea name="'+name+'" rows="'+(opts.rows||3)+'" '+(opts.disabled?'disabled':'')+'>'+html(value)+'</textarea>':type==='select'?'<select name="'+name+'" '+(opts.disabled?'disabled':'')+'>'+opts.values.map(([id,v])=>'<option value="'+html(id)+'" '+(value===id?'selected':'')+'>'+html(v)+'</option>').join('')+'</select>':'<input name="'+name+'" type="'+type+'" '+(type!=='file'?'value="'+html(value)+'"':'')+(opts.min!=null?' min="'+opts.min+'"':'')+(opts.max!=null?' max="'+opts.max+'"':'')+(opts.accept?' accept="'+opts.accept+'"':'')+(opts.disabled?' disabled':'')+'>')+'</label>'
const empty=(title,text,action='')=>'<div class="empty"><b>'+html(title)+'</b><span>'+html(text)+'</span>'+action+'</div>'
const plate=(label,n=0)=>'<div class="plate" data-tone="'+(Number(n)||0)%color.length+'"><span aria-hidden="true">'+icon('Image')+'<span class="plate-label">画面占位</span></span><code>'+html(label)+'</code></div>'
const tabs=(arr,sel,action)=>'<div class="tabs">'+arr.map(([id,label])=>B(action,label,{value:id,cls:'ghost',press:sel===id})).join('')+'</div>'
const sec=(title,body,cmd='')=>'<section class="panel-section"><h3>'+html(title)+cmd+'</h3>'+body+'</section>'
const navs=[['board','画布','LayoutGrid'],['script','剧本','FileText'],['assets','资产','LibraryBig'],['shots','分镜','Clapperboard'],['edit','剪辑','Scissors'],['review','审片','ScanEye'],['delivery','交付','PackageCheck']]
let saved=read(),project=saved.projects[0],episodeId=saved.episodeId||project.episodes[0].id,view='board',inspectorOpen=false,dirty=false
let addingCue=false,inspectTrack=false,expandedCard=null,cardTab=null,cardCue=null,cardAddingCue=false,cardTakePreview=null
let search='',cursorCue=null,takePreview=null,reviewVersion=null,graphSearch=false,hideEdges=false,minimap=false,linkFrom=null,playing=null,trackZoom=1,dialogState=null
const undo=[],redo=[]
let noteDraft='',filters={kind:'all',status:'all'}
const $=id=>surface.getElementById(id)
const p=()=>project
const ep=()=>project.episodes.find(x=>x.id===episodeId)||project.episodes[0]
const u=()=>ep().ui
const selectedShot=(id=u().selected)=>ep().shots.find(s=>[s.id,'gen:'+s.id,'use:'+s.id,'take:'+s.id,'source:'+s.id].includes(id))
const currentCue=()=>{const cues=selectedShot()?.cues;return cues?.find(c=>c.id===cursorCue)||(cues?.length===1?cues[0]:null)}
const person=id=>project.assets.find(a=>a.id===id)?.name||'未指定'
const toastMsg=msg=>{
 clearTimeout(toastMsg.timer)
 const target=$('dialog').open?$('dialog-feedback'):$('toast')
 if(!target)return
 target.textContent=msg;toastMsg.timer=setTimeout(()=>target.textContent='',3800)
}
function read(){
 return port.initial||{projects:[seed()],episodeId:null}
}
let editVersion=0,saving=false
function markDirty(){
 editVersion++
 dirty=true
 port.dirty(true)
}
async function save(){
 if(saving)return
 saving=true
 const version=editVersion
 const current={...clone(project),lastEpisode:episodeId}
 const next={projects:[current,...saved.projects.filter(x=>x.id!==current.id)],episodeId}
 try{
  await port.save(next)
  if(signal.aborted)return
  saved=next
  if(editVersion===version){dirty=false;port.dirty(false)}
  updateHead();toastMsg(dirty?'已保存提交时的版本，后续改动还未保存':'已保存到太初工作区')
 }catch(error){if(!signal.aborted)toastMsg(error.message||'无法保存工程，可下载备份。')}
 finally{saving=false}
}
function change(fn,renderNow=true){
 const copy=clone(project)
 try{fn()}catch(error){project=copy;toastMsg(error.message);return false}
 undo.push(copy);if(undo.length>30)undo.shift();redo.length=0;markDirty()
 if(renderNow)render()
 return true
}
function history(source,dest){
 if(!source.length)return
 stop();dest.push(clone(project))
 const cut=source.pop(),scope=cut.episodes.find(x=>x.id===episodeId)
 if(scope){const now=u();Object.assign(scope.ui,{x:now.x,y:now.y,k:now.k,mode:now.mode,timeline:now.timeline,draft:now.draft,chat:now.chat})}
 project=cut;normalizeInterrupted();markDirty();render()
}
function normalizeInterrupted(){
 for(const e of p().episodes)for(const s of e.shots){
  if(s.job?.state==='running'&&!jobs.has(s.job.id)){
   s.job.state='cancelled';s.job.error='会话已中断，可重新运行。'
  }
 }
}
function setView(next){
 if(next==='review'&&playing)syncPlay()
 stop();view=next;search='';reviewVersion=null;render()
}
function switchEpisode(id){
 stop();expandedCard=null;episodeId=id;u().frame=Math.min(Math.max(0,total(ep())-1),u().frame);cursorCue=null;addingCue=false;inspectTrack=false;takePreview=null;reviewVersion=null;linkFrom=null;trackZoom=1;render()
}
function setSelection(id,shouldRender=true){u().selected=id;takePreview=null;cursorCue=null;addingCue=false;inspectTrack=false;if(shouldRender)render()}
function scopeString(){const shot=selectedShot();return shot?num(ep(),shot)+' · '+shot.name:(nodeAt(u().selected)?.label??'当前分集')}
function updateHead(){
 const e=ep(),name=navs.find(([id])=>id===view)?.[1]||''
 $('mast').innerHTML='<div class="brand">'+icon('Aperture')+'太初</div><span class="divider"></span>'+B('projects',p().name,{i:'FolderOpen',cls:'ghost projectName'})+'<label><select aria-label="切换分集" data-c="episode">'+p().episodes.map((x,i)=>'<option value="'+x.id+'" '+(x.id===e.id?'selected':'')+'>'+String(i+1).padStart(2,'0')+'　'+html(x.name)+'</option>').join('')+'</select></label>'+B('add-ep','',{i:'Plus',cls:'icon ghost',title:'新增分集'})+'<div class="row mast-tools"><span class="save-state">'+tag(dirty?'未保存':'工作区草稿',dirty?'gold':'green')+'</span>'+B('undo','',{i:'Undo2',cls:'icon ghost extra',title:'撤销',disabled:!undo.length})+B('redo','',{i:'Redo2',cls:'icon ghost extra',title:'重做',disabled:!redo.length})+B('save','',{i:'Save',cls:'icon ghost',title:'保存'})+B('command','',{i:'Search',cls:'icon ghost',title:'查找与命令'})+B('toggle-aside','',{i:'PanelRight',cls:'icon ghost',title:view==='board'?'打开导演台':'打开检查器'})+B('delivery','交付',{i:'PackageCheck',cls:'primary'})+'</div>'
 $('rail').innerHTML=navs.map(([id,label,i])=>'<button type="button" data-a="view" data-v="'+id+'" '+(view===id?'aria-current="page"':'')+'>'+icon(i)+html(label)+'</button>').join('')+'<div class="rail-end"></div>'+B('jobs','任务',{i:'Activity'})+B('keys','帮助',{i:'Keyboard'})
 const acts={board:[B('select-tool','',{i:'MousePointer2',cls:'icon',title:'选择与移动',press:!panMode}),B('pan-tool','',{i:'Hand',cls:'icon',title:'平移画布',press:panMode}),B('group-new','分组',{i:'Group'}),B('tidy','整理',{i:'LayoutGrid'}),B('find-node','查找节点',{i:'Search'}),B('edges',hideEdges?'显示连线':'隐藏连线',{i:'Waypoints'}),B('add-node','添加节点',{i:'Plus',cls:'primary'})],script:[B('import','导入剧本',{i:'Upload'}),B('block','添加段落',{i:'Plus',cls:'primary'})],assets:[B('asset','新建资产',{i:'Plus',cls:'primary'})],shots:[B('compare','候选对比',{i:'Images',disabled:!selectedShot()?.takes.length}),B('new-shot','添加分镜',{i:'Plus',cls:'primary'})],edit:[B('snapshot','保存剪辑版本',{i:'History'}),B('view','审片',{value:'review',i:'ScanEye',cls:'primary'})],review:[B('view','返回剪辑',{value:'edit',i:'Scissors'}),reviewVersion?B('export-version','交付此历史版',{value:reviewVersion.id,i:'PackageCheck',cls:'primary'}):B('delivery','交付当前稿',{i:'PackageCheck',cls:'primary'})],delivery:[B('export','配置交付',{i:'PackageCheck',cls:'primary',disabled:!total(e)})]}[view]||[]
 const sub={board:e.shots.length+' 镜 · '+e.edges.length+' 条连接',script:e.blocks.length+' 段 · '+e.blocks.reduce((sum,b)=>sum+b.lines.length,0)+' 句对白',assets:p().assets.length+' 项项目资产',shots:e.shots.length+' 镜 · '+adopted(e).length+' 镜已采用',edit:cutToken(e)+' · '+tc(total(e))+' · 25 fps',review:(reviewVersion?.label||cutToken(e))+' · '+e.notes.length+' 条批注',delivery:e.exports.length+' 件交付 · '+e.snapshots.length+' 个剪辑版本'}[view]
 $('head').innerHTML='<div class="row between"><div class="grow"><h1>'+html(name)+'</h1><div class="head-sub mono">'+html(sub)+'</div></div><div class="row head-actions">'+acts.join('')+'</div></div>'
 $('foot').innerHTML='<span>'+icon('CircleDot')+ ' 太初工作区</span><span>媒体占位</span><span class="grow"></span><span>'+html(e.name)+'</span><span class="divider"></span><span class="mono">'+html(p().ratio)+' · 25 fps</span><span class="divider"></span><span>⌘ / Ctrl K 搜索</span>'
 const desk=surface.querySelector('.desk')
 desk.classList.toggle('board-layout',view==='board')
 desk.classList.toggle('board-director',view==='board'&&u().mode==='director')
 desk.classList.toggle('show-inspector',inspectorOpen)
}
function status(s){
 if(s.job?.state==='running')return tag('模拟运行中','blue')
 if(s.job?.state==='failed')return tag('运行失败','rose')
 if(s.job?.state==='cancelled')return tag('已取消')
 if(changed(p(),ep(),s))return tag('参考已变','gold')
 if(s.used)return tag('已采用','green')
 return tag(s.takes.length?'待选版':'待制作',s.takes.length?'gold':'')
}
function dataNodes(){
 const e=ep(),nodes=[]
 const add=(id,kind,label,x,y,meta,opts={})=>nodes.push({id,kind,label,x,y,meta,...opts,...(e.positions?.[id]||{})})
 e.blocks.forEach((b,j)=>add(b.id,'script',b.name,23,70+j*215,b.draft?'待配置':b.rev+' · '+b.lines.length+' 句',{output:true}))
 p().assets.forEach((a,j)=>add(a.id,a.kind,a.name,205,69+j*78,a.draft?'待配置':a.rev,{output:true,tone:a.tone}))
 e.nodes.forEach((a,j)=>add(a.id,a.kind,a.name,a.x??23+(j%3)*175,a.y??615+Math.floor(j/3)*115,a.draft?'待配置':a.rev,{output:true,tone:a.tone}))
 e.shots.forEach((s,j)=>{
  const y=70+j*215
  add(s.id,'shot',s.name,393,y,s.draft?'待配置':num(e,s)+' · '+(s.frames/25).toFixed(2)+'s',{input:true,output:true,plate:true,tone:j})
  add('gen:'+s.id,'gen','画面生成',596,y+11,s.job?.state==='running'?'模拟运行中':changed(p(),e,s)?'输入已变 · 待重跑':s.takes.length?'占位候选 '+s.takes.length+' 版':'等待输入',{input:true,output:false})
  if(s.used&&s.takes.at(-1)?.id!==s.used)add('source:'+s.id,'take',usedTake(s).name+' · 已选来源',793,y+147,'当前采用版来源',{tone:usedTake(s).tone})
  if(s.takes.length)add('take:'+s.id,'take',s.takes.at(-1).name+' · 候选',596,y+86,'点击预览与选版',{plate:true,tone:s.takes.at(-1).tone})
  if(s.used)add('use:'+s.id,'use',usedTake(s).name+' · 采用版',793,y+12,'已链接画面轨',{plate:true,tone:usedTake(s).tone})
 })
 e.exports.filter(r=>r.canvas).forEach((r,j)=>add(r.id,'film',r.dest,793,99+Math.max(3,e.shots.length)*215+j*102,r.revision,{plate:false}))
 return nodes
}
function nodeAt(id){return dataNodes().find(n=>n.id===id)}
function edgeMarkup(nodes){
 const e=ep(),by=new Map(nodes.map(n=>[n.id,n])),out=[]
 const edge=(a,b,k)=>{
  const source=by.get(a),target=by.get(b);if(!source||!target)return
  const vertical=source.kind==='gen'&&target.kind==='take'
  return out.push('<path data-from="'+html(a)+'" data-to="'+html(b)+'" '+(vertical?'data-vertical ':'')+
   'stroke="'+(k==='ref'?'#91b79b':k==='use'?'#dabe84':'#83a7d0')+'" '+(k==='ref'?'stroke-dasharray="4 4"':'')+
   ' opacity="'+(u().selected===a||u().selected===b?'.95':'.57')+'"/>')
 }
 for(const x of e.edges)edge(x.from,x.to,x.kind)
 for(const s of e.shots){if(s.takes.length)edge('gen:'+s.id,'take:'+s.id,'flow');if(s.used)edge(s.takes.at(-1).id===s.used?'take:'+s.id:'source:'+s.id,'use:'+s.id,'use')}
 return out.join('')
}
function cameraStyle(){return 'translate('+u().x+'px,'+u().y+'px) scale('+u().k+')'}
const cardIsOpen=n=>n.id===expandedCard
const cardWidth=n=>cardIsOpen(n)?324:157
function canvasNode(n){
  const open=cardIsOpen(n)
  const header='<div class="node-body"><span class="node-type">'+icon(ico[n.kind])+html(names[n.kind])+'</span><b>'+html(n.label)+'</b><span class="node-meta">'+html(n.meta)+'</span></div>'
  const control=open?'<div class="row card-heading"><button type="button" class="node-hit grow" data-a="select" data-v="'+html(n.id)+'" aria-expanded="true" aria-pressed="'+(n.id===u().selected)+'">'+header+'</button>'+B('collapse-card','',{i:'ChevronUp',title:'收起卡片',cls:'icon ghost'})+'</div>':
   '<button type="button" class="node-hit" data-a="select" data-v="'+html(n.id)+'" aria-expanded="false" aria-pressed="'+(n.id===u().selected)+'">'+header+(n.plate?plate(n.label,n.tone):'')+'</button>'
  const port=(dir,label)=>'<button class="port '+dir+(dir==='output'&&linkFrom===n.id?' on':'')+'" type="button" data-port="'+(dir==='output'?'out':'in')+'" data-v="'+html(n.id)+'" aria-label="'+html(n.label+label)+'"></button>'
  return '<article class="node '+(n.id===u().selected?'selected ':'')+(open?'node-expanded':'')+'" data-node="'+html(n.id)+'" data-kind="'+n.kind+'" style="left:'+n.x+'px;top:'+n.y+'px;'+(open?'width:'+cardWidth(n)+'px':'')+'">'+control+
   (n.input?port('input','输入端口'):'')+(n.output?port('output','输出端口'):'')+
   (open?'<section class="card-editor" aria-label="卡片配置" data-anchor="'+html(n.id)+'">'+cardConfig(n)+'</section>':'')+'</article>'
 }
function canvas(){
 const e=ep(),nodes=dataNodes()

 return '<div class="canvas" tabindex="0" aria-label="制作画布" id="canvas"><div class="canvas-world" id="world" style="transform:'+cameraStyle()+'">'+e.groups.map(g=>'<div class="graph-group" style="left:'+g.x+'px;top:'+g.y+'px;width:'+g.w+'px;height:'+g.h+'px">'+B('group',g.name,{value:g.id,cls:'ghost'})+'</div>').join('')+'<svg class="edges" aria-hidden="true">'+(hideEdges?'':edgeMarkup(nodes))+'<path id="ghost-wire" stroke="#f0c679"/></svg>'+[['剧本',23],['素材引用',205],['分镜',393],['生成与候选',596],['剪辑采用',793]].map(([label,x])=>'<span class="canvas-label" style="left:'+x+'px;top:42px">'+label+'</span>').join('')+nodes.map(canvasNode).join('')+'</div>'+
 (graphSearch?'<div class="canvas-search surface">'+field('搜索节点','node-search',search)+'<div class="commands" id="node-results">'+nodeResults()+'</div></div>':'')+
 (minimap?'<button class="board-minimap" data-a="fit" aria-label="小地图，点击适合视图">'+nodes.map(n=>'<i style="left:'+Math.min(119,6+n.x/9)+'px;top:'+Math.min(63,4+n.y/10)+'px"></i>').join('')+'</button>':'')+
 '<div class="canvas-bottom">'+B('zoom-out','',{i:'Minus',cls:'icon ghost',title:'缩小画布'})+'<span class="mono fine" id="zoom-value">'+Math.round(u().k*100)+'%</span>'+B('zoom-in','',{i:'Plus',cls:'icon ghost',title:'放大画布'})+B('fit','',{i:'Maximize',cls:'icon ghost',title:'适合视图'})+B('minimap','',{i:'Map',cls:'icon ghost',title:'小地图',press:minimap})+'</div><div class="legend"><span><i></i>素材引用</span><span><i></i>执行关系</span>'+(linkFrom?'<strong>选择输入端口</strong>':'')+'</div></div>'
}
const nodeResults=()=>dataNodes().filter(n=>!search||n.label.includes(search)||n.meta.includes(search)).slice(0,8).map(n=>B('locate',n.label+' · '+names[n.kind],{value:n.id})).join('')||'<small>未找到节点</small>'
function scriptView(){
 const e=ep()
 return '<div class="sheet"><div class="row between"><small>分集正文 · 修改会标记引用的分镜</small>'+B('episode-settings','分集设置',{i:'Settings2'})+'</div><div class="list">'+(e.blocks.map((b,j)=>{
  const linked=e.edges.filter(x=>x.from===b.id).map(x=>e.shots.find(s=>s.id===x.to)).filter(Boolean)
  return '<article class="scriptrow '+(b.id===u().selected?'selected':'')+'"><code>'+String(j+1).padStart(2,'0')+' / '+b.rev+'</code><div class="stack"><div class="row wrap"><b>'+html(b.name)+'</b>'+linked.map(s=>tag(num(e,s),s.stamp===JSON.stringify({id:b.id,rev:b.rev})?'green':'gold')).join('')+'</div><p>'+html(b.text)+'</p>'+b.lines.map(l=>'<small>'+html(person(l.role)+'　'+l.text)+'</small>').join('')+'</div><div class="stack">'+B('select','选中段落',{value:b.id})+'</div></article>'
 }).join('')||empty('本集暂无剧本','导入现有文本或添加第一段。',B('block','添加段落',{i:'Plus'})))+'</div></div>'
}
function assetsView(){
 const e=ep(),items=p().assets.filter(a=>(filters.kind==='all'||a.kind===filters.kind)&&(!search||(a.name+' '+a.description).includes(search)))
 return '<div class="sheet"><div class="row wrap between">'+tabs([['all','全部'],['role','角色'],['scene','场景'],['prop','道具'],['image','图片'],['audio','声音'],['video','视频']],filters.kind,'asset-filter')+'<label><input aria-label="搜索资产" data-input="asset" value="'+html(search)+'" placeholder="搜索资产"></label></div><div class="assetgrid">'+(items.map(a=>'<button class="assetcard" aria-label="'+html(a.name+' '+names[a.kind])+'" data-a="select" data-v="'+html(a.id)+'" aria-pressed="'+(u().selected===a.id)+'">'+plate(a.rev,a.tone)+'<span class="row between"><b class="truncate">'+html(a.name)+'</b><small>'+names[a.kind]+'</small></span></button>').join('')||empty('未找到资产','可切换类型或新建资产。'))+'</div><div class="surface row between"><span>本集已引用 '+new Set(e.edges.filter(x=>p().assets.some(a=>a.id===x.from)).map(x=>x.from)).size+' 项资产</span>'+B('view','查看画布',{value:'board'})+'</div></div>'
}
function shotView(){
 const e=ep(),items=e.shots.filter(s=>filters.status==='all'||filters.status==='adopted'&&s.used||filters.status==='pending'&&!s.used||filters.status==='stale'&&changed(p(),e,s))
 return '<div class="sheet"><div class="row between">'+tabs([['all','全部镜头'],['pending','待采用'],['adopted','已采用'],['stale','输入有更新']],filters.status,'shot-filter')+B('view','查看画布',{value:'board',i:'LayoutGrid'})+'</div><div class="list"><div class="list-row column-head"><span>画面</span><span>镜头</span><span>景别 / 时长</span><span>状态</span><span>操作</span></div>'+
 (items.map((s,j)=>'<div class="list-row '+(selectedShot()===s?'selected':'')+'"><div class="preview thumb">'+plate('',j)+'</div><div><b>'+html(num(e,s)+' · '+s.name)+'</b><br><small>'+html(s.action||'暂无镜头描述')+'</small></div><span>'+html(s.size)+' · <code>'+s.frames+'f</code></span>'+status(s)+'<div class="row">'+B('select','选择',{value:s.id})+'</div></div>').join('')||empty('此筛选下没有镜头','添加镜头或调整筛选。'))+'</div></div>'
}
function mon(row,frame){
 if(!row)return empty('画面轨为空','采用候选后，镜头将出现在剪辑中。')
 const subtitle=row.s.cues.filter(c=>frame-row.start>=c.start&&frame-row.start<c.start+c.length).map(c=>c.caption).join('　')
 return plate(num(ep(),row.s)+' · '+(usedTake(row.s)?.name||''),usedTake(row.s)?.tone??0)+(subtitle?'<b class="sub">'+html(subtitle)+'</b>':'')
}
function editView(){
 const e=ep(),r=cutAt(e,u().frame),s=selectedShot(),index=adopted(e).indexOf(s)
 return '<div class="sheet"><div class="monitor-layout"><div class="stack"><div class="preview monitor" id="live-monitor">'+mon(r,u().frame)+'</div><div class="row wrap">'+B('seek-first','',{i:'SkipBack',title:'首帧'})+B('previous-frame','−1 帧')+B('play',playing?'暂停':'预演',{i:playing?'Pause':'Play'})+B('next-frame','+1 帧')+'<code class="play-time">'+tc(u().frame)+'</code></div></div><div class="stack"><div class="surface stack"><b>画面轨操作</b><small>画布布局独立保存。剪辑轨顺序只在此处编辑。</small><div class="row wrap">'+B('shift','前移',{value:'-1',disabled:index<1||s?.locked})+B('shift','后移',{value:'1',disabled:index<0||index>=adopted(e).length-1||s?.locked})+B('trim','修剪',{i:'Scissors',disabled:index<0||s?.locked})+'</div></div><div class="surface stack"><b>对白、字幕与声音</b><div class="row wrap">'+B('voice','逐句对白',{i:'Mic',disabled:!s})+B('mix','调整混音',{i:'SlidersHorizontal'})+'</div></div><div class="surface stack"><b>版本</b>'+e.snapshots.slice().reverse().map(v=>'<div class="row between"><span>'+html(v.label)+'</span>'+B('open-version','回看',{value:v.id})+'</div>').join('')+(e.snapshots.length?'':'<small>保存剪辑版本后，可以回看当时的画面与字幕。</small>')+'</div></div></div></div>'
}
function histRows(v){let start=0;return v.manifest.picture.map(s=>{const r={s,start,end:start+s.frames};start=r.end;return r})}
function reviewView(){
 const e=ep(),f=visibleFrame(),rows=reviewVersion?histRows(reviewVersion):cutRows(e),length=rows.at(-1)?.end||0,pos=Math.min(f,Math.max(0,length-1)),row=rows.find(r=>r.end>pos),rev=reviewVersion?.revision||cutToken(e),notes=e.notes.filter(n=>n.cut===rev)
 const shotLabel=row?(reviewVersion?row.s.title:row.s.name):'暂无可审画面'
 const visual=reviewVersion&&row?plate(row.s.title,row.s.take?.tone):mon(row,pos)
 const caption=reviewVersion&&row?row.s.cues.filter(c=>pos-row.start>=c.start&&pos-row.start<c.start+c.length).map(c=>c.caption).join('　'):''
 return '<div class="sheet"><div class="row between wrap"><div class="row wrap">'+B('current-version','当前剪辑',{press:!reviewVersion})+e.snapshots.concat(e.exports).map(v=>B('open-version',v.label,{value:v.id,press:reviewVersion?.id===v.id})).join('')+'</div><code>'+html(rev)+'</code></div><div class="monitor-layout"><div class="stack"><div class="preview monitor" id="live-monitor">'+visual+(caption?'<b class="sub">'+html(caption)+'</b>':'')+'</div><label class="field"><span id="review-position">'+html(shotLabel)+' · 镜内 '+Math.max(0,pos-(row?.start||0))+' 帧</span><input aria-label="审片播放头" data-input="review-seek" type="range" min="0" max="'+Math.max(0,length-1)+'" value="'+pos+'"></label><div class="row wrap">'+B('previous-frame','−1 帧')+B('next-frame','+1 帧')+B('note','添加帧批注',{i:'MessageSquare',disabled:!row,cls:'primary'})+'</div></div><div class="surface stack"><div class="row between"><b>本版本批注</b><small>'+notes.length+' 条</small></div>'+(notes.map(n=>'<article class="note"><div class="row between"><code>'+tc(n.frame)+'</code>'+tag(n.status,n.status==='已解决'?'green':'gold')+'</div><p>'+html(n.text)+'</p><div class="row">'+B('locate-note','定位',{value:n.id})+B('note-state',n.status==='已解决'?'重新打开':'解决',{value:n.id})+'</div></article>').join('')||'<small>暂无批注。</small>')+'</div></div></div>'
}
function deliveryView(){
 const e=ep(),rows=cutRows(e),pending=e.shots.filter(s=>!s.used)
 return '<div class="sheet"><div class="surface stack"><div class="row between"><h2>当前交付范围</h2>'+tag(rows.length?'可创建交付包':'无采用画面',rows.length?'green':'gold')+'</div><code>'+html(e.name)+'　'+cutToken(e)+'　'+tc(total(e))+'</code>'+(u().proposal?'<div class="callout">有一条导演提案待处理。交付读取当前已应用剪辑。</div>':'')+(pending.length?'<div class="callout">'+pending.length+' 镜尚未采用，将排除在交付范围外。</div>':'')+'<div class="row wrap">'+rows.map(({s})=>'<span class="target-pill">'+html(s.name)+' / '+usedTake(s).name+'</span>').join('')+'</div></div>'+
 '<div class="surface stack"><div class="row between"><h2>交付历史</h2><small>每次交付保存来源剪辑</small></div>'+(e.exports.map(r=>'<div class="note"><div class="row between wrap"><div><b>'+html(r.dest)+'</b> · <code>'+html(r.revision)+'</code></div><div class="row">'+B('open-version','审片',{value:r.id})+B('download-package','下载',{value:r.id})+(r.canvas?B('locate','画布定位',{value:r.id}):'')+'</div></div><small>'+html(r.name)+' · '+html(r.format)+' · '+new Date(r.date).toLocaleString()+'</small></div>').join('')||'<p class="muted">暂无交付包。可保存剪辑清单与 SRT 字幕。</p>')+'</div></div>'
}
function updateWork(){
 const previous=$('work').querySelector('.card-editor')
 const last=previous?.dataset.anchor,body=previous?.querySelector('.card-editor-body'),tab=body?.dataset.tab,scroll=body?.scrollTop||0
 closeCanvasMenu()
 content($('work'),({board:canvas,script:scriptView,assets:assetsView,shots:shotView,edit:editView,review:reviewView,delivery:deliveryView}[view])())
 if(view==='board'&&u().k===1&&u().x===22&&u().y===12)fit(false)
 if(view==='board'){
  paintLinkMode();positionCardEditor();layoutGraph(true)
  const editor=$('work').querySelector('.card-editor')
  if(editor){restoreInlineDrafts(editor);if(last===editor.dataset.anchor&&editor.querySelector('.card-editor-body').dataset.tab===tab)editor.querySelector('.card-editor-body').scrollTop=scroll}
 }
}
function updateDock(){
 const e=ep(),rows=cutRows(e),len=total(e),sel=selectedShot(),r=cutAt(e,u().frame),pane=$('dock'),priorScroll=pane.querySelector('.track-scroll')?.scrollLeft||0
 pane.hidden=!['board','edit'].includes(view)
 if(pane.hidden)return
 const button=(start,dur,name,action,id,kind,on)=>'<button type="button" draggable="'+(kind==='picture')+'" title="'+html(name)+'" aria-label="'+html(name)+'" class="track-'+kind+(on?' selected':'')+'" style="left:'+100*start/Math.max(1,len)+'%;width:'+Math.min(100,Math.max(3,100*dur/Math.max(1,len)))+'%" data-a="'+action+'" data-v="'+html(id)+'">'+html(name)+'</button>'
 const line='<i class="play-line" style="left:'+100*u().frame/Math.max(1,len)+'%"></i>'
 const track=(label,arr)=>'<div class="track"><span>'+label+'</span><div class="track-area">'+arr+line+'</div></div>'
 content(pane,'<div class="row dock-head">'+B('timeline',u().timeline?'时间线':'展开时间线',{i:u().timeline?'ChevronDown':'ChevronUp',cls:'ghost'})+(u().timeline?B('play','',{i:playing?'Pause':'Play',cls:'icon ghost',title:playing?'暂停':'播放时间线',disabled:!len})+'<code class="play-time">'+tc(u().frame)+'</code><code class="timeline-meta">/ '+tc(len)+'</code><span class="grow"></span>'+B('track-out','',{i:'Minus',cls:'icon ghost',title:'缩小时间线',disabled:trackZoom<=1})+B('track-in','',{i:'Plus',cls:'icon ghost',title:'放大时间线',disabled:trackZoom>=3})+B('mix','混音',{i:'SlidersHorizontal',cls:'ghost'})+B('view',view==='edit'?'回画布':'剪辑视图',{value:view==='edit'?'board':'edit',cls:'ghost'}):'')+'</div>'+
 (u().timeline?'<div class="dock-inner"><div class="preview dock-preview" id="dock-monitor">'+mon(r,u().frame)+'</div><div class="track-scroll"><div class="tracks" style="width:'+100*trackZoom+'%"><input type="range" id="playhead" data-input="seek" class="ruler" aria-label="播放头" min="0" max="'+Math.max(0,len-1)+'" value="'+u().frame+'" '+(len?'':'disabled')+'>'+
 track('画面',rows.map(({s,start})=>button(start,s.frames,num(e,s)+' '+s.name+' · '+usedTake(s).name,'timeline-shot',s.id,'picture',sel===s)).join(''))+
 ['dialogue','caption'].map((k,j)=>track(j?'字幕':'对白',rows.flatMap(({s,start})=>s.cues.map(c=>button(start+c.start,c.length,j?c.caption:person(c.role)+' · '+c.line,'timeline-cue',s.id+'/'+c.id,k,cursorCue===c.id))).join(''))).join('')+
 track('环境音',len?button(0,len,'环境音占位 · '+e.mix.ambience+'%','mix','ambience','ambience'):'')+
 track('配乐',len?button(e.mix.musicAt,len-e.mix.musicAt,'配乐占位 · '+e.mix.music+'%','mix','music','music'):'')+'</div></div></div>':''))
 const scroller=pane.querySelector('.track-scroll');if(scroller)scroller.scrollLeft=priorScroll
}
function inlineForm(kind,key,fields,label,footer=''){
 return '<form class="inline-editor stack" data-edit="'+kind+'" data-key="'+html(ep().id+'/'+key)+'">'+fields+
 '<p class="inline-error" role="alert" hidden></p><div class="row wrap">'+footer+(label?'<button type="submit">'+html(label)+'</button>':'')+'</div></form>'
}
function cardConfig(n){
 if(n.kind!=='shot')return '<div class="card-editor-body">'+inspector(null,n.id)+'</div>'
 const chosen=cardTab||'params'
 return '<div class="card-tabs">'+tabs([['params','参数'],['refs','引用'],['voice','对白'],['takes','版本']],chosen,'card-tab')+'</div>'+
  '<div class="card-editor-body" data-tab="'+chosen+'">'+inspector(chosen,n.id)+'</div>'
}
function inspector(section,cardId){
 const id=cardId??u().selected,e=ep(),s=selectedShot(id),n=nodeAt(id),asset=p().assets.find(a=>a.id===id)||e.nodes.find(a=>a.id===id),block=e.blocks.find(b=>b.id===id)
 if(!cardId&&inspectTrack)return sec('声音轨设置',inlineForm('mix',e.id,mixFields(e),'保存混音'),B('inspect-back','返回选区'))
 if(block){
  const linked=e.edges.filter(x=>x.from===block.id).map(x=>e.shots.find(s=>s.id===x.to)).filter(Boolean)
  return sec('段落正文',inlineForm('block',block.id,blockFields(block),'保存段落'))+
  sec('关联分镜',linked.map(x=>'<div class="row wrap">'+B('select',x.name,{value:x.id})+B('sync',x.stamp===JSON.stringify({id:block.id,rev:block.rev})?'重新同步':'同步剧本',{value:block.id+'/'+x.id,disabled:x.locked})+'</div>').join('')||'<small>从段落输出端连接分镜，或选择分镜建立引用。</small>'+B('link-dialog','连接到分镜',{value:block.id}))
 }
 if(asset)return sec(names[asset.kind]+'档案','<div class="preview">'+plate(asset.rev,asset.tone)+'</div>'+inlineForm('asset',asset.id,assetFields(asset),'保存资产版本'))+
 sec('本集引用',e.edges.filter(x=>x.from===asset.id).map(x=>B('select',e.shots.find(s=>s.id===x.to)?.name||'未知镜头',{value:x.to})).join('')||'<small>本集暂无引用。</small>',B('link-dialog','连接到分镜',{value:asset.id}))
 if(n?.kind==='film'){const r=e.exports.find(x=>x.id===n.id);return sec('已保存的交付','<code>'+html(r.revision)+'</code><small>'+r.manifest.picture.length+' 镜 · '+tc(r.frames)+'</small>'+B('download-package','下载交付单',{value:r.id})+B('open-version','审片此版本',{value:r.id}))}
 if(!s)return empty('未选择对象','选中节点、镜头或时间线片段，即可查看参数。')
 const adoptedTake=usedTake(s),candidate=s.takes.find(t=>t.id===(cardId?cardTakePreview:takePreview))||(['use','source'].includes(n?.kind)?adoptedTake:s.takes.at(-1))
 const head=sec('镜头参数',inlineForm('shot',s.id,shotFields(s),s.locked?'':'保存分镜')+
  '<div class="row wrap">'+B('blocking','走位构图',{i:'Scan',disabled:s.locked})+B('lock',s.locked?'解锁':'锁定',{i:s.locked?'Lock':'Unlock'})+'</div>')
 const refs=sec('输入引用',e.edges.filter(x=>x.to===s.id).map(x=>'<div class="row aside-ref">'+icon('Link2')+'<span class="grow truncate">'+html(nodeAt(x.from)?.label||'引用')+'</span>'+B('unlink','',{value:x.from+'/'+x.to,i:'Unlink',cls:'icon ghost',title:'解除引用',disabled:s.locked})+'</div>').join('')+'<div class="row wrap">'+B('link-dialog','添加引用',{value:s.id,disabled:s.locked})+B('generation','生成设置',{value:s.id,i:'Workflow'})+'</div>')
 const takes=sec('候选与采用版',(s.job?.state==='failed'?'<div class="callout error">'+html(s.job.error)+'</div>':'')+(changed(p(),e,s)?'<div class="callout">引用已更新。当前采用版仍锁定原输入。</div>':'')+
 (candidate?'<div class="preview">'+plate(candidate.name,candidate.tone)+'</div><div class="row wrap">'+s.takes.map(t=>B('take-preview',t.name+(t.id===s.used?' · 采用':''),{value:t.id,press:t.id===candidate.id})).join('')+'</div><div class="row wrap">'+B('compare','对比',{i:'Images'})+B('adopt','采用 '+candidate.name,{value:candidate.id,cls:'primary',disabled:s.locked||candidate.id===s.used})+(s.used?B('locate-cut','定位画面轨',{value:s.id}):'')+'</div>':'<small>运行后可查看输入快照并选择采用版本。</small>')+
 '<div class="row wrap">'+(s.job?.state==='running'?B('cancel-job','取消模拟任务',{value:s.id}):B('generation',s.job?.state==='failed'||s.job?.state==='cancelled'?'重试设置':'运行设置',{value:s.id,i:'Play'}))+'</div>',status(s))
 const adding=cardId?cardAddingCue:addingCue
 const cue=adding?null:s.cues.find(c=>c.id===(cardId?cardCue:cursorCue))||s.cues[0]
 const cueTabs='<div class="row wrap">'+s.cues.map((c,j)=>B('voice','第 '+(j+1)+' 句',{value:c.id,press:cue===c})).join('')+
  (!s.locked&&s.cues.length?B('voice-new','添加对白',{i:'Plus',press:adding}):'')+'</div>'
 const cues=sec('对白与字幕',cueTabs+
  (cue||!s.locked?inlineForm('voice',s.id+'/'+(cue?.id||'new'),voiceFields(s,cue),s.locked?'':'保存对白',
    cue&&!s.locked?B('remove-cue','移除本句',{value:cue.id,cls:'danger'}):''):'<small>暂无对白。</small>'))
 if(section)return {params:head,refs,voice:cues,takes}[section]
 return ['gen','take','use'].includes(n?.kind)?takes+refs+head+cues:head+refs+cues+takes
}
function director(){
 const e=ep(),pr=u().proposal,s=pr&&e.shots.find(s=>s.id===pr.shot),cue=s?.cues.find(c=>c.id===pr.cue),valid=!!cue&&cue.role===pr.role&&cue.line===pr.line&&cue.start===pr.before&&!s.locked&&canTime(s,cue,pr.after)
 return '<div class="stack"><small>本地模拟 · 可核对范围、提议移动对白入点。</small>'+u().chat.map(m=>'<div class="message '+(m.user?'user':'')+'">'+html(m.text)+'</div>').join('')+
 (pr?'<div class="surface stack"><div class="row between"><b>对白入点提案</b>'+tag(valid?'等待确认':'目标已变化','gold')+'</div><small>'+html(e.name+' · '+(s?num(e,s)+' '+s.name:'镜头已移除'))+'</small><p>'+html(person(pr.role)+' · '+pr.line)+'</p><code>'+tc(pr.before)+' → '+tc(pr.after)+'</code><small>对白与字幕一起移动。</small><div class="row wrap">'+B('proposal-preview','预览',{disabled:!valid})+B('proposal-edit','调整',{disabled:!valid})+B('proposal-apply','应用',{cls:'primary',disabled:!valid})+B('proposal-cancel','放弃')+'</div></div>':'')+
 (currentCue()&&!u().proposal?B('proposal-example','把当前对白延后 8 帧',{i:'Sparkles'}):'')+'</div>'
}
function updateAside(){
 if(view==='board'&&u().mode!=='director'){$('aside').replaceChildren();return}
 content($('aside'),'<div class="aside-tabs">'+(view==='board'?'<b class="grow">导演台</b>'+B('close-director','',{i:'X',title:'关闭导演台',cls:'icon ghost'}):B('aside','检查器',{i:'SlidersHorizontal',value:'inspect',press:u().mode==='inspect'})+B('aside','导演台',{i:'Sparkles',value:'director',press:u().mode==='director'}))+'</div><div class="aside-target"><small>'+html(ep().name+' / '+(u().selected?'当前选区':'当前分集'))+'</small><b class="truncate">'+html(scopeString())+'</b></div><div class="aside-scroll scroll">'+(u().mode==='director'?director():inspector())+'</div>'+
 (u().mode==='director'?'<form class="composer" id="composer"><textarea name="message" aria-label="给导演的指令" placeholder="例如：把当前对白延后 8 帧" rows="2">'+html(u().draft)+'</textarea><div class="row between"><small>⌘ / Ctrl Enter 提交</small><button class="primary" type="submit">'+icon('Send')+'发送</button></div></form>':''))
 restoreInlineDrafts($('aside'))
}
function restoreInlineDrafts(root){
 root.querySelectorAll('form[data-edit]').forEach(form=>{
  const draft=inlineDrafts.get(form.dataset.edit+'/'+form.dataset.key)
  if(!draft)return
  for(const [name,value] of Object.entries(draft)){
   const input=form.elements.namedItem(name)
   if(input&&!input.disabled)input.value=value
  }
 })
}

function render(){
 const oldFocus=surface.activeElement
 const focus=oldFocus?.dataset?.a?{a:oldFocus.dataset.a,v:oldFocus.dataset.v??''}:null
 const aside=$('aside'),scope=ep().id+'/'+(inspectTrack?'mix':u().selected)+'/'+u().mode
 const scroll=aside.dataset.scope===scope?aside.querySelector('.scroll')?.scrollTop||0:0
 aside.dataset.scope=scope
 updateHead();updateWork();updateDock();updateAside()
 if($('aside').querySelector('.scroll'))$('aside').querySelector('.scroll').scrollTop=scroll
 if(focus&&!surface.activeElement?.closest('dialog'))[...$('app').querySelectorAll('[data-a="'+CSS.escape(focus.a)+'"]')].find(b=>(b.dataset.v??'')===focus.v)?.focus({preventScroll:true})
}

// 编辑、任务和交付
function dialog(title,body,{label='',submit=null,wide=false,footer=''}={}){
 const d=$('dialog')
 const previous=d.open?dialogState?.previous:surface.activeElement
 dialogState={submit,previous}
 d.classList.toggle('wide',wide)
 content(d,'<form id="dialog-form"><header class="row between dialog-head"><h2 id="dialog-title">'+html(title)+'</h2>'+B('close','',{i:'X',title:'关闭',cls:'icon ghost'})+'</header><div class="dialog-body stack">'+body+'<p class="dialog-feedback" id="dialog-feedback" role="alert"></p></div><footer class="dialog-actions">'+footer+B('close',label?'取消':'关闭')+(label?'<button type="submit" class="primary">'+html(label)+'</button>':'')+'</footer></form>')
 if(!d.open)d.showModal()
 d.querySelector('input:not([type=file]),textarea,select,header button')?.focus()
}
function close(){if($('dialog').open)$('dialog').close()}
$('dialog').addEventListener('close',()=>{if($('dialog').open)return;dialogState?.previous?.focus({preventScroll:true});dialogState=null})
function submitChange(fn,then,refresh=render){return f=>{if(change(()=>fn(f),false)){close();then?.();refresh()}}}
const must=(v,label)=>{const text=String(v??'').trim();if(!text)throw Error('请填写'+label+'。');return text}
const typeChoices=Object.entries(names).filter(([id])=>['text','image','audio','video','role','scene','prop'].includes(id))
function projectMenu(){
 dialog('项目', '<div class="row wrap">'+B('media-tools','原有视频制作',{i:'Film'})+B('project-new','新建项目',{i:'Plus'})+B('project-config','项目设置',{i:'Settings2'})+B('backup','下载工程备份',{i:'Download'})+B('restore','导入工程备份',{i:'Upload'})+'</div><div class="list">'+saved.projects.map(x=>'<article class="scriptrow"><small>'+x.episodes.length+' 集</small><b>'+html(x.name)+'</b>'+B('project-open','打开',{value:x.id})+'</article>').join('')+'</div><small>本机快照保存在当前浏览器。工程备份可用于迁移。</small>')
}
function loadProject(next){
 close();stop();project=clone(next);normalizeInterrupted();episodeId=p().lastEpisode||p().episodes[0].id;view='board';undo.length=redo.length=0;dirty=false;port.dirty(false);resetUI();render()
}
function resetUI(){expandedCard=null;cardTab=null;cardCue=null;cardAddingCue=false;cardTakePreview=null;inlineDrafts.clear();addingCue=false;inspectTrack=false;cursorCue=null;linkFrom=null;reviewVersion=null;takePreview=null;graphSearch=false;search=''}
function assetFields(a){
 return field('名称','name',a?.name)+field('说明 / 素材标签','description',a?.description,'area')+field('引用状态','state',a?.state||'可用','select',{values:[['可用','可用'],['待核对','待核对'],['停用','停用']]})
}
function saveAsset(a,f){
 const name=must(f.name,'名称')
 Object.assign(a,{name,description:f.description,state:f.state,rev:a.draft?a.rev:revision(a.rev),draft:false})
}
function blockFields(b){
 return field('段落标题','name',b.name)+field('动作与叙事','text',b.text,'area',{rows:4})+
 field('对白','lines',b.lines.map(l=>person(l.role)+'：'+l.text).join('\n'),'area',{rows:3})+'<small>每行一条对白，格式为「说话人：台词」。</small>'
}
function saveBlock(b,f){
 const name=must(f.name,'段落标题'),used=new Set()
 const lines=String(f.lines).split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
  const m=l.match(/^([^：:]+)[：:](.+)$/)
  if(!m)throw Error('对白应写成「说话人：台词」。')
  const who=must(m[1],'说话人'),text=must(m[2],'台词')
  let role=p().assets.find(a=>a.name===who&&a.kind==='role')
  if(!role){role={id:uid(),kind:'role',name:who,description:'来自剧本对白',rev:'R01',tone:0};p().assets.push(role)}
  const old=b.lines.find(x=>!used.has(x.id)&&x.role===role.id&&x.text===text)
  if(old)used.add(old.id)
  return {id:old?.id,role:role.id,text}
 })
 for(const line of lines.filter(x=>!x.id)){
  const remaining=b.lines.filter(x=>!used.has(x.id)&&x.role===line.role)
  if(remaining.length===1&&lines.filter(x=>!x.id&&x.role===line.role).length===1){
   line.id=remaining[0].id;used.add(line.id)
  }
 }
 for(const line of lines)line.id??=uid()
 Object.assign(b,{name,text:f.text,lines,rev:b.draft?b.rev:revision(b.rev),draft:false})
}
function shotFields(s){
 const disabled=s.locked
 return field('镜头名称','name',s.name,'text',{disabled})+field('动作','action',s.action,'area',{disabled})+
 '<div class="two">'+field('镜长 / 帧','frames',s.frames,'number',{min:1,max:1500,disabled})+
 field('景别','size',s.size,'select',{values:['远景','全景','中景','近景','特写'].map(x=>[x,x]),disabled})+'</div>'+field('机位','camera',s.camera,'text',{disabled})
}
function saveShot(s,f){
 const name=must(f.name,'镜头名称'),frames=Number(f.frames)
 if(!Number.isInteger(frames)||frames<1||frames>1500)throw Error('镜长范围是 1–1500 帧。')
 if(s.locked)throw Error('镜头已锁定。')
 if(s.cues.some(c=>c.start+c.length>frames))throw Error('镜长会截断现有对白。')
 Object.assign(s,{name,frames,action:f.action,size:f.size,camera:f.camera,draft:false})
}
function link(a,b){
 if(a===b)return toastMsg('不能连接同一个节点。')
 const e=ep(),src=nodeAt(a),dst=nodeAt(b)
 if(!src?.output||!dst?.input)return toastMsg('请选择输出端口和可接受的输入端口。')
 const s=e.shots.find(s=>s.id===b||'gen:'+s.id===b)
 if(!s||s.locked)return toastMsg('镜头已锁定或目标不存在。')
 if(dst.kind==='gen'&&a!==s.id||dst.kind==='shot'&&src.kind==='shot')return toastMsg('端口不兼容。素材连到分镜，分镜连到自己的生成任务。')
 if(e.edges.some(l=>l.from===a&&l.to===b))return toastMsg('该连接已存在。')
 linkFrom=null
 changeContent(()=>{
  e.edges.push({from:a,to:b,kind:dst.kind==='gen'?'flow':'ref'})
  setSelection(b,false);if(view!=='board')u().mode='inspect'
 })
 if(view==='board')paintLinkMode()
 toastMsg('已连接 '+src.label+' → '+dst.label)
}
function connectionDialog(id){
 const n=nodeAt(id),e=ep(),isShot=n?.kind==='shot'
 const choices=isShot?dataNodes().filter(n=>n.output&&n.kind!=='shot').map(n=>[n.id,names[n.kind]+' · '+n.label]):e.shots.map(s=>[s.id,num(e,s)+' '+s.name])
 dialog('连接引用',choices.length?field(isShot?'素材来源':'目标分镜','id',choices[0][0],'select',{values:choices}):empty('没有可连接的对象','先创建素材节点或分镜。'),{label:choices.length?'连接':'',submit:f=>{close();isShot?link(f.id,id):link(id,f.id)}})
}
const jobs=new Map()
function generationBlocker(e,s){
 if(s.draft)return '请先配置分镜。'
 const refs=snapshotInputs(p(),e,s)
 const unfinished=refs.filter(r=>r.state==='待配置')
 if(unfinished.length)return '请先配置引用：'+unfinished.map(r=>r.name).join('、')+'。'
 const stopped=refs.filter(r=>r.state==='停用')
 if(stopped.length)return '请替换或解除停用引用：'+stopped.map(r=>r.name).join('、')+'。'
 if(!refs.length||!e.edges.some(x=>x.from===s.id&&x.to==='gen:'+s.id))return '请接入至少一项素材，并连接分镜与生成输入。'
 return ''
}
function runJob(s,fail){
 const e=ep(),active=p(),task=uid()
 if(s.locked||s.job?.state==='running')return toastMsg('镜头锁定或已有任务运行。')
 const blocker=generationBlocker(e,s)
 if(blocker)return toastMsg(blocker)
 changeContent(()=>s.job={id:task,state:'running',stamp:genStamp(p(),e,s),started:Date.now()})
 jobs.set(task,setTimeout(()=>{
  jobs.delete(task)
  if(p().id!==active.id)return
  const target=p().episodes.find(x=>x.id===e.id),h=target?.shots.find(x=>x.id===s.id)
  if(h?.job?.id!==task||h.job.state!=='running')return
  changeContent(()=>{
   if(fail||h.locked||h.job.stamp!==genStamp(p(),target,h)){
    h.job.state='failed';h.job.error=fail?'模拟服务返回失败，可重试。':'镜头输入或锁定状态已改变。请重新核对。';return
   }
   const take=makeTake(p(),target,h,(h.takes.length+2)%color.length)
   take.name='V'+String(h.takes.length+1).padStart(2,'0')
   h.takes.push(take);h.job.state='complete'
  })
  toastMsg(h.job.state==='complete'?'占位候选已就绪，等待采用':'任务未完成，请在镜头内重试')
  if(dialogState?.jobList)jobList()
 },1200))
}
function generationDialog(id){
 const s=ep().shots.find(s=>s.id===id)||selectedShot()
 if(!s)return
 const refs=snapshotInputs(p(),ep(),s),blocker=generationBlocker(ep(),s),connected=ep().edges.some(x=>x.from===s.id&&x.to==='gen:'+s.id)
 dialog('生成设置 · '+s.name,'<div class="surface stack"><b>当前输入</b>'+refs.map(r=>'<small>'+html(r.name+' · '+r.rev+(r.state?' · '+r.state:''))+'</small>').join('')+(refs.length?'':'<small>尚未连接引用素材。</small>')+(blocker?'<div class="callout">'+html(blocker)+'</div>':'')+'</div>'+field('生成要求','prompt',s.prompt,'area')+field('输出数量','count','1','select',{values:[['1','1 个占位候选']]})+'<label><input type="checkbox" name="fail"> 演练失败回执</label><small>只运行本地计时与候选状态；画面是占位符。</small>',{label:s.locked?'':'运行模拟任务',footer:!connected&&!s.locked?B('connect-gen','连接分镜输出',{value:s.id}):'',submit:f=>{
  if(s.locked)return toastMsg('镜头已锁定。')
  if(blocker)return toastMsg(blocker)
  close();if(s.prompt!==f.prompt)change(()=>s.prompt=f.prompt,false);runJob(s,!!f.fail)
 }})
}
function jobList(){
 const items=p().episodes.flatMap(e=>e.shots.filter(s=>s.job).map(s=>({e,s}))).sort((a,b)=>b.s.job.started-a.s.job.started)
 dialog('任务队列',items.map(({e,s})=>'<div class="surface row between wrap"><div><b>'+html(e.name+' · '+s.name)+'</b><br><small>'+html({running:'运行中',complete:'候选已就绪',failed:'失败',cancelled:'已取消'}[s.job.state])+'</small></div><div class="row">'+(s.job.state==='running'?B('cancel-job','取消',{value:s.id}):B('job-open','查看',{value:e.id+'/'+s.id}))+'</div></div>').join('')||empty('暂无任务','从分镜的「生成设置」运行模拟任务。'))
 dialogState.jobList=true
}
function compareDialog(s=selectedShot()){
 if(!s?.takes.length)return toastMsg('本镜还没有候选。')
 const candidates=s.takes.slice().reverse()
 dialog('候选对比 · '+s.name,'<div class="assetgrid">'+candidates.map(t=>'<div class="surface stack"><div class="row between"><b>'+html(t.name)+'</b>'+tag(s.used===t.id?'当前采用':'候选',s.used===t.id?'green':'blue')+'</div><div class="preview" style="height:115px">'+plate(t.name,t.tone)+'</div><small>'+html(t.prompt||'无生成说明')+'</small><details><summary>运行时输入快照</summary>'+t.inputs.map(a=>'<div class="note"><b>'+html(a.name)+' · '+html(a.rev)+'</b><small>'+html(a.text)+'</small></div>').join('')+'</details>'+B('adopt','采用此版',{value:t.id,cls:'primary',disabled:s.used===t.id||s.locked})+'</div>').join('')+'</div>',{wide:true})
}
function voiceFields(s,c){
 const roles=p().assets.filter(a=>a.kind==='role'),disabled=s.locked
 return field('说话人','role',c?.role||roles[0]?.id,'select',{values:roles.map(a=>[a.id,a.name]),disabled})+
 field('对白文本','line',c?.line,'text',{disabled})+field('字幕文本','caption',c?.caption,'text',{disabled})+
 '<div class="two">'+field('入点 / 帧','start',c?.start??(s.cues.at(-1)?s.cues.at(-1).start+s.cues.at(-1).length+2:0),'number',{min:0,max:s.frames-1,disabled})+
 field('长度 / 帧','length',c?.length??24,'number',{min:1,max:s.frames,disabled})+'</div>'+
 field('录音版本','take',c?.take||'','select',{values:[['','未采用录音'],['试音占位','试音占位'],['录音 B 占位','录音 B 占位']],disabled})+
 field('对白音量 %','gain',c?.gain??100,'number',{min:0,max:100,disabled})
}
function saveVoice(s,c,f){
 if(s.locked)throw Error('镜头已锁定。')
 const value={...c,id:c?.id||uid(),role:must(f.role,'说话人'),line:must(f.line,'对白文本'),caption:f.caption,start:+f.start,length:+f.length,take:f.take,gain:Math.min(100,Math.max(0,+f.gain))}
 if(!canTime(s,value,value.start))throw Error('对白重叠或超过镜尾，请调整入点和长度。')
 if(c)Object.assign(c,value);else s.cues.push(value)
 s.cues.sort((a,b)=>a.start-b.start);return value
}
function blocking(s=selectedShot()){
 if(!s||s.locked)return
 dialog('走位构图 · '+s.name,'<div class="stage-map" id="stage-map"><span id="stage-mark" style="left:'+s.blocking.x+'%;top:'+s.blocking.y+'%">▲</span><small>平面占位 · 点击设置角色站位</small></div><div class="two">'+field('水平 %','x',s.blocking.x,'number',{min:0,max:100})+field('垂直 %','y',s.blocking.y,'number',{min:0,max:100})+'</div>'+field('机位朝向 °','angle',s.blocking.angle,'number',{min:0,max:359}),{label:'保存走位',submit:submitChange(f=>s.blocking={x:+f.x,y:+f.y,angle:+f.angle},null,refreshBoardContent)})
 $('stage-map').addEventListener('pointerdown',ev=>{
  const r=ev.currentTarget.getBoundingClientRect(),x=Math.round(100*(ev.clientX-r.x)/r.width),y=Math.round(100*(ev.clientY-r.y)/r.height)
  $('dialog-form').elements.x.value=x;$('dialog-form').elements.y.value=y;$('stage-mark').style.left=x+'%';$('stage-mark').style.top=y+'%'
 })
}
function mixFields(e){
 return field('环境音量 %','ambience',e.mix.ambience,'number',{min:0,max:100})+
 field('配乐音量 %','music',e.mix.music,'number',{min:0,max:100})+
 field('配乐入点 / 帧','musicAt',e.mix.musicAt,'number',{min:0,max:Math.max(0,total(e)-1)})
}
function trim(){
 const s=selectedShot()
 if(!s)return
 const next=adopted(ep())[adopted(ep()).indexOf(s)+1]
 dialog('剪点 · '+s.name,field('裁剪方式','mode','ripple','select',{values:[['ripple','波纹 · 后续时间随之移动'],...(next?[['rolling','滚动 · 与后一镜分担时长']]:[])]})+field('新镜长 / 帧','length',s.frames,'number',{min:1,max:1500})+'<small>如果剪点会截断对白或涉及锁定镜头，操作会被拒绝。</small>',{label:'应用剪点',submit:submitChange(f=>{
  if(s.locked)throw Error('镜头已锁定。')
  const length=+f.length,delta=length-s.frames
  if(s.cues.some(c=>c.start+c.length>length))throw Error('剪点会截断本镜对白。')
  if(f.mode==='rolling'){
   if(!next||next.locked||next.frames-delta<1||next.cues.some(c=>c.start+c.length>next.frames-delta))throw Error('后一镜锁定、长度不足或对白跨过剪点。')
   next.frames-=delta
  }
  s.frames=length
 })})
}
function snapshot(){
 const e=ep()
 if(!total(e))return toastMsg('先采用至少一个镜头。')
 dialog('保存剪辑版本',field('版本备注','name','剪辑审阅稿'),{label:'保存版本',submit:submitChange(f=>e.snapshots.push({id:uid(),label:'剪辑 '+String(e.snapshots.length+1).padStart(2,'0'),name:must(f.name,'版本备注'),revision:cutToken(e),ratio:p().ratio,manifest:clone(cutManifest(e)),frames:total(e),date:Date.now()}))})
}
function download(name,data,kind='application/json'){
 const url=URL.createObjectURL(new Blob([data],{type:kind})),a=document.createElement('a')
 a.href=url;a.download=name;surface.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),6000)
}
function subs(manifest){
 const clock=frame=>{const ms=frame*40;return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(s=>String(s).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0')}
 return manifest.picture.flatMap(s=>s.cues.filter(c=>c.caption).map(c=>({start:s.at+c.start,end:s.at+c.start+c.length,text:c.caption}))).sort((a,b)=>a.start-b.start).map((c,i)=>(i+1)+'\n'+clock(c.start)+' --> '+clock(c.end)+'\n'+c.text+'\n').join('\n')
}
function exportDialog(source){
 const e=ep(),count=source?.frames??total(e),manifest=clone(source?.manifest||cutManifest(e))
 const revision=source?.revision||cutToken(e),ratio=source?.ratio||p().ratio
 if(!count)return toastMsg('本集暂无采用镜头。')
 dialog('配置交付 · '+e.name,'<div class="surface stack"><b>'+html(e.name+' · '+(source?source.label+' · ':'')+revision)+'</b><small>'+manifest.picture.length+' 镜 · '+tc(count)+' · '+html(ratio)+'</small>'+(!source&&u().proposal?'<div class="callout">有待应用提案。交付使用当前已应用的数据。</div>':'')+'</div>'+field('交付名称','name',e.name+' · 审片交付')+field('包含内容','format','both','select',{values:[['both','剪辑清单与 SRT 字幕'],['json','剪辑清单'],['srt','SRT 字幕']]})+'<label><input type="checkbox" name="canvas" checked> 在画布添加交付节点</label><small>交付包记录占位镜头、采用版本、字幕和混音参数。</small>',{label:'创建交付包',submit:submitChange(f=>{
  const label='交付 '+String(e.exports.length+1).padStart(2,'0')
  const r={id:uid(),label,name:must(f.name,'交付名称'),dest:label,revision,sourceVersion:source?.id??null,sourceLabel:source?.label??'当前剪辑',ratio,format:f.format,manifest,frames:count,date:Date.now(),canvas:!!f.canvas}
  e.exports.push(r);if(r.canvas)setSelection(r.id,false)
 },()=>toastMsg('交付包已就绪。可在历史列表下载。'))})
}
function exportPackage(id){
 const r=ep().exports.find(x=>x.id===id)
 if(!r)return
 if(r.format!=='srt')download(r.name+'.json',JSON.stringify(r,null,2))
 if(r.format!=='json')download(r.name+'.srt',subs(r.manifest),'application/x-subrip')
 toastMsg('已发送到浏览器下载')
}
function noteDialog(){
 const e=ep(),manifest=reviewVersion?.manifest||cutManifest(e),rev=reviewVersion?.revision||cutToken(e)
 const frame=visibleFrame()
 const row=manifest.picture.find(s=>s.at+s.frames>frame)
 if(!row)return toastMsg('当前帧没有可批注画面。')
 dialog('添加审片批注', '<code>'+html(rev+' · '+row.title+' · '+tc(frame))+'</code>'+field('意见','text',noteDraft,'area')+field('分类','kind','画面','select',{values:['画面','对白','字幕','剪辑','连续性'].map(x=>[x,x])}),{label:'记录到此版本',submit:submitChange(f=>e.notes.push({id:uid(),cut:rev,shot:row.id,local:frame-row.at,frame,text:must(f.text,'意见'),kind:f.kind,status:'待处理'}),()=>noteDraft='')})
}
function importScript(){
 const example='## 末班信\n【门缝里的光】\n林声推开候车厅的门。\n林声：还有人吗？\n【柜台上的信】\n周芮取出信封。\n周芮：这封信，没有地址。\n## 无人接听\n【空的广播间】\n周芮拨通旧分机。\n周芮：还是无人接听。'
 let parsed=null
 const initial=p().episodes.length===1&&p().episodes[0].name==='未命名分集'&&['blocks','shots','nodes','edges','groups','notes','exports','snapshots'].every(k=>!p().episodes[0][k].length)?p().episodes[0]:null
 dialog('导入剧本','<small>用「## 分集名」分集，「【镜头名】」分段。「角色：台词」将解析为逐句对白。</small><div class="row wrap">'+B('import-sample','填入示例')+field('读取 TXT / Markdown','file','','file',{accept:'.txt,.md,text/plain'})+'</div>'+field('剧本文本','source','','area',{rows:8})+'<div id="import-preview"></div>',{label:'检查分集',submit:f=>{
  if(parsed?.text===f.source){
   if(change(()=>{
    let first=null
    for(const [index,g] of parsed.groups.entries()){
     const reused=index===0&&initial&&f.reuse
     const episode=reused?initial:newEpisode(g.name)
     episode.name=g.name;first??=episode
     for(const row of g.blocks){
      const b=addBlock(episode,row.name,row.text),s=addShot(episode,row.name)
      for(const [name,text] of row.lines){let a=p().assets.find(a=>a.kind==='role'&&a.name===name);if(!a){a={id:uid(),kind:'role',name,rev:'R01',description:'从剧本导入',tone:0};p().assets.push(a)}b.lines.push({id:uid(),role:a.id,text})}
      s.frames=Math.max(100,b.lines.length*44+15)
      syncBlock(episode,b,s)
      episode.edges.push({from:b.id,to:s.id,kind:'ref'})
     }
     if(!reused)p().episodes.push(episode)
    }
    episodeId=first.id
   },false)){close();view='script';resetUI();render()}
   return
  }
  const text=String(f.source).trim()
  if(!text)return toastMsg('请先输入剧本。')
  const groups=[]
  const newGroup=name=>{const g={name,blocks:[]};groups.push(g);return g}
  let g=null,b=null
  for(const raw of text.split(/\r?\n/)){
   const line=raw.trim()
   if(!line)continue
   if(/^##\s+/.test(line)){g=newGroup(line.replace(/^##\s+/,''));b=null;continue}
   g??=newGroup('导入分集')
   const m=line.match(/^【(?:镜头】\s*(.+)|(.+)】)$/)
   if(m){b={name:m[1]||m[2],text:'',lines:[]};g.blocks.push(b);continue}
   if(!b){b={name:'段落 '+(g.blocks.length+1),text:'',lines:[]};g.blocks.push(b)}
   const cue=line.match(/^([^：:\s]{1,16})[：:]\s*(.+)$/)
   if(cue)b.lines.push([cue[1],cue[2]]);else b.text+=(b.text?'\n':'')+line
  }
  if(!groups.some(g=>g.blocks.length))return toastMsg('没有可导入的段落。')
  parsed={text:f.source,groups}
  $('import-preview').innerHTML='<div class="surface stack">'+groups.map(g=>'<span>'+html(g.name)+' · '+g.blocks.length+' 镜 · '+g.blocks.reduce((n,b)=>n+b.lines.length,0)+' 句</span>').join('')+(initial?'<label><input type="checkbox" name="reuse" checked> 用首个导入分集替换初始空集</label>':'')+'</div>'
  $('dialog-form').querySelector('button[type=submit]').textContent=initial?'导入分集':'追加到项目'
 }})
 $('dialog-form').elements.file.addEventListener('change',async ev=>{const f=ev.currentTarget.files[0];if(!f)return;if(f.size>1000000)return toastMsg('请选择 1 MB 以内的剧本。');$('dialog-form').elements.source.value=await f.text()})
 $('dialog-form').querySelector('[data-a=import-sample]').addEventListener('click',()=>{$('dialog-form').elements.source.value=example})
}
function ordinal(raw){
 if(/^\d+$/.test(raw))return Number(raw)
 const digits='零一二三四五六七八九'
 if(raw.includes('十')){
  const [tens,units]=raw.split('十')
  return (tens?digits.indexOf(tens):1)*10+(units?digits.indexOf(units):0)
 }
 return raw==='两'?2:digits.indexOf(raw)
}
function propose(text,quick=false){
 const e=ep(),s=selectedShot()
 const reply=m=>u().chat.push({text:m})
 u().chat.push({user:true,text});u().draft=''
 const ids='([0-9]+|[一二三四五六七八九十两]+)'
 const mention=(pattern)=>[...text.matchAll(new RegExp(pattern,'g'))].map(m=>ordinal(m[1]))
 const episodes=mention('第\\s*'+ids+'\\s*集')
 const shots=mention('(?:第\\s*'+ids+'\\s*镜)')
 const shortShots=mention('(?:^|[\\s，、])镜\\s*'+ids)
 const lines=mention('第\\s*'+ids+'\\s*句')
 const episodeIndex=p().episodes.indexOf(e)+1
 if(!quick&&(episodes.some(n=>n!==episodeIndex)||/上一集|下一集/.test(text)))reply('请先切到指定集，再选择目标对白。')
 else if(/检查|状态|哪些/.test(text))reply(e.name+' 有 '+e.shots.length+' 镜，'+adopted(e).length+' 镜已采用。当前选区：'+scopeString()+'。')
 else{
  const delay=text.match(/(延后|后移|提前)\s*(\d+(?:\.\d+)?)\s*(帧|秒)/)
  const named=p().assets.filter(a=>a.kind==='role'&&text.includes(a.name))
  const explicitlySelected=s?.cues.find(c=>c.id===cursorCue)
  const cue=lines.length?s?.cues[lines[0]-1]:explicitlySelected||(s?.cues.length===1?s.cues[0]:null)
  if(!s||[...shots,...shortShots].some(n=>n!==e.shots.indexOf(s)+1))reply('指令里的镜头和当前选区不同。请先选中目标镜头。')
  else if(!cue||lines.some(n=>n!==lines[0])||named.length>1||named.some(a=>a.id!==cue.role))reply('请选择具体一句对白，或用「第 2 句」指定唯一的句子。请核对句序和说话人。')
  else if(!quick&&!delay)reply('可以提议移动当前对白入点。例如「延后 8 帧」或「提前 0.2 秒」。')
  else{
   const delta=quick?8:Math.round(+delay[2]*(delay[3]==='秒'?25:1))*(delay[1]==='提前'?-1:1)
   const after=cue.start+delta
   if(s.locked||!delta||!canTime(s,cue,after))reply('镜头已锁定，或目标入点会重叠或超出镜尾。')
   else if(u().proposal&&(u().proposal.shot!==s.id||u().proposal.cue!==cue.id))reply('本集已有另一条待应用提案。先处理这条提案。')
   else{cursorCue=cue.id;u().proposal={id:uid(),shot:s.id,cue:cue.id,role:cue.role,line:cue.line,before:cue.start,after};reply('已准备第 '+(s.cues.indexOf(cue)+1)+' 句的提案。预览和调整不会写入剪辑。')}
  }
 }
 u().chat=u().chat.slice(-18);render()
}
function currentProposal(){
 const e=ep(),q=u().proposal,s=q&&e.shots.find(s=>s.id===q.shot),c=s?.cues.find(c=>c.id===q.cue)
 if(!c||c.role!==q.role||c.line!==q.line||c.start!==q.before||s.locked||!canTime(s,c,q.after))return null
 return {q,s,c}
}
function previewProposal(){
 const item=currentProposal();if(!item)return toastMsg('提案依据已变化，请重新提议。')
 const {q,s,c}=item
 const start=cutRows(ep()).find(r=>r.s===s)?.start
 dialog('预览对白调整','<div class="preview" style="height:190px">'+plate(s.name,usedTake(s)?.tone??0)+'<b class="sub" style="position:absolute;z-index:3;bottom:14px">'+html(c.caption)+'</b></div><div class="two"><div class="surface">当前　<code>'+tc((start??0)+q.before)+'</code></div><div class="surface">提案　<code>'+tc((start??0)+q.after)+'</code></div></div><small>'+html(person(c.role))+' · 字幕持续 '+c.length+' 帧 · 声音占位</small>',{footer:B('proposal-edit','调整入点')+B('proposal-apply','应用修改',{cls:'primary'})})
}

// 画布节点与菜单
const nodeChoices=[['script','剧本段落','FileText'],['shot','分镜','Clapperboard'],...typeChoices.map(([id,n])=>[id,n,ico[id]])]
let canvasMenu=null

function closeCanvasMenu(restore=false){
 if(!canvasMenu)return
 const previous=canvasMenu.previous
 canvasMenu.element.remove()
 canvasMenu=null
 if(restore&&previous?.isConnected)previous.focus({preventScroll:true})
}
function openCanvasMenu(canvas,x,y,keyboard=false){
 closeCanvasMenu()
 const rect=canvas.getBoundingClientRect()
 const anchor={x:Math.round((x-rect.left-u().x)/u().k),y:Math.round((y-rect.top-u().y)/u().k)}
 const menu=document.createElement('div')
 menu.className='canvas-context'
 menu.setAttribute('role','menu')
 menu.setAttribute('aria-label','在此处添加节点')
 menu.innerHTML='<b>在此处添加节点</b><div class="context-choices">'+nodeChoices.map(([id,label,i])=>B('add-context',label,{value:id,i})).join('')+'</div>'
 menu.querySelectorAll('button').forEach((button,index)=>{
  button.setAttribute('role','menuitem')
  button.tabIndex=index===0?0:-1
 })
 canvas.append(menu)
 menu.style.left=clamp(x-rect.left,4,Math.max(4,rect.width-menu.offsetWidth-4))+'px'
 menu.style.top=clamp(y-rect.top,4,Math.max(4,rect.height-menu.offsetHeight-4))+'px'
 canvasMenu={element:menu,anchor,previous:keyboard?surface.activeElement:canvas}
 menu.querySelector('button')?.focus({preventScroll:true})
}
function beginNode(kind,point=null,projectAsset=false){
 const e=ep(),canvas=$('canvas')
 if(!point&&canvas){
  const left=(canvas.clientWidth*.42-u().x)/u().k
  const top=(canvas.clientHeight*.30-u().y)/u().k
  point={x:Math.round(left),y:Math.round(top)}
  const existing=dataNodes()
  while(existing.some(n=>Math.abs(n.x-point.x)<170&&Math.abs(n.y-point.y)<135))point.y+=150
 }
 close();if(view!=='board')openInspector()
 change(()=>{
  const name='未命名'+names[kind]
  let node
  if(kind==='script')node=addBlock(e,name)
  else if(kind==='shot')node=addShot(e,name)
  else{
   node={id:uid(),name,kind,description:'',rev:'R01',tone:0,state:'可用'}
   const collection=projectAsset||['role','scene','prop'].includes(kind)?p().assets:e.nodes
   collection.push(node)
  }
  node.draft=true
  if(view!=='board')u().mode='inspect'
  setSelection(node.id,false)
  placeNewNode(node.id,point)
 })
}
function placeNewNode(id,point=null){
 if(point){
  ep().positions??={}
  ep().positions[id]=point
 }
 if(view==='board')scheduleFrame(()=>{
  const node=$('canvas')?.querySelector('[data-node="'+CSS.escape(id)+'"]')
  if(!node)return
  node.querySelector('.node-hit')?.focus({preventScroll:true})
  const box=node.getBoundingClientRect(),canvas=$('canvas').getBoundingClientRect()
  if(box.right>canvas.right-8||box.bottom>canvas.bottom-8||box.left<canvas.left||box.top<canvas.top){
   u().x+=clamp(box.left,canvas.left+8,Math.max(canvas.left+8,canvas.right-box.width-8))-box.left
   u().y+=clamp(box.top,canvas.top+8,Math.max(canvas.top+8,canvas.bottom-box.height-8))-box.top
   paintCamera()
  }
  positionCardEditor(true)
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)node.animate([
   {transform:'translateY(7px) scale(.96)',opacity:.3},
   {transform:'translateY(0) scale(1)',opacity:1}
  ],{duration:230,easing:'cubic-bezier(.2,.7,.3,1)'})
 })
}

listen('contextmenu',event=>{
 const canvas=event.target.closest('.canvas')
 if(!canvas||event.target.closest('[data-node],button,input,.canvas-context,.canvas-search,.card-editor'))return
 event.preventDefault();openCanvasMenu(canvas,event.clientX,event.clientY)
})
listen('pointerdown',event=>{
 if(canvasMenu&&!canvasMenu.element.contains(event.target))closeCanvasMenu()
},true)
listen('keydown',event=>{
 if(canvasMenu){
  if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeCanvasMenu(true);return}
  if(event.key==='Tab'){closeCanvasMenu(true);return}
  const buttons=[...canvasMenu.element.querySelectorAll('button')],current=buttons.indexOf(surface.activeElement)
  if(current<0)return
  const shift={ArrowDown:2,ArrowUp:-2,ArrowLeft:-1,ArrowRight:1}[event.key]
  if(shift){event.preventDefault();buttons[(current+shift+buttons.length)%buttons.length].focus({preventScroll:true})}
 }else if(event.target.id==='canvas'&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){
  event.preventDefault()
  const r=event.target.getBoundingClientRect()
  openCanvasMenu(event.target,r.left+r.width/2,r.top+r.height/2,true)
 }
},true)

// 画布避让和连线
// Presentation coordinates live here only. dataNodes() remains the source for saved positions.
let graphFrame=0,graphScope='',graphPaint=new Map(),graphKey='',graphExpanded=null,graphAnimating=false
const gap=15
function intersects(a,b,space=0){
 return a.x<b.x+b.w+space&&a.x+a.w+space>b.x&&a.y<b.y+b.h+space&&a.y+a.h+space>b.y
}
function avoidCards(rect,obstacles,viewport){
 const shift=(axis,size,direction)=>{
  let next={...rect}
  const collisions=[...obstacles].sort((a,b)=>direction*(a[axis]-b[axis]))
  for(const block of collisions){
   if(intersects(next,block,gap))next[axis]=direction>0?block[axis]+block[size]+gap:block[axis]-next[size]-gap
  }
  return next
 }
 const spill=r=>Math.max(0,viewport.x-r.x)+Math.max(0,r.x+r.w-viewport.right)+
   Math.max(0,viewport.y-r.y)+Math.max(0,r.y+r.h-viewport.bottom)
 const originalSpill=spill(rect)
 const score=r=>Math.hypot(r.x-rect.x,r.y-rect.y)+Math.max(0,spill(r)-originalSpill)*10
 const options=[shift('x','w',1),shift('y','h',1),shift('x','w',-1),shift('y','h',-1)]
 if(options.every(r=>spill(r)>originalSpill)){
  const coordinates=(axis,size,end)=>[...new Set([
   rect[axis],viewport[axis]+gap,viewport[end]-rect[size]-gap,
   ...obstacles.flatMap(r=>[r[axis]-rect[size]-gap,r[axis]+r[size]+gap])
  ])].sort((a,b)=>Math.abs(a-rect[axis])-Math.abs(b-rect[axis])).slice(0,18)
  for(const x of coordinates('x','w','right'))for(const y of coordinates('y','h','bottom')){
   const candidate={...rect,x,y}
   if(spill(candidate)<=originalSpill&&!obstacles.some(r=>intersects(candidate,r,gap)))options.push(candidate)
  }
 }
 return options.sort((a,b)=>score(a)-score(b))[0]
}
function edgePath(a,b,vertical){
 if(vertical){
  const x=a.x+a.w/2,y=a.y+a.h,tx=b.x+b.w/2,ty=b.y
  const bend=Math.max(12,Math.abs(ty-y)*.45)
  return 'M '+x+' '+y+' C '+x+' '+(y+bend)+' '+tx+' '+(ty-bend)+' '+tx+' '+ty
 }
 const x=a.x+a.w,y=a.y+a.port,tx=b.x,ty=b.y+b.port,bend=Math.max(24,Math.abs(tx-x)*.48)
 return 'M '+x+' '+y+' C '+(x+bend)+' '+y+' '+(tx-bend)+' '+ty+' '+tx+' '+ty
}
function paintGraph(canvas,positions){
 for(const card of canvas.querySelectorAll('[data-node]')){
  const r=positions.get(card.dataset.node)
  if(!r)continue
  card.style.left=r.x+'px';card.style.top=r.y+'px';card.style.width=r.w+'px'
  card.style.height=r.h+'px'
  card.style.setProperty('--graph-port-top',r.port+'px')
  const editor=card.querySelector('.card-editor')
  if(editor){
   const header=card.querySelector('.card-heading').offsetHeight
   const clipped=Math.max(0,editor.offsetHeight-(r.h-header-2))
   editor.style.clipPath=clipped?'inset(0 0 '+clipped+'px 0)':''
  }
 }
 for(const path of canvas.querySelectorAll('path[data-from]')){
  const from=positions.get(path.dataset.from),to=positions.get(path.dataset.to)
  if(from&&to)path.setAttribute('d',edgePath(from,to,path.hasAttribute('data-vertical')))
 }
}
function layoutGraph(force=false){
 const canvas=$('canvas')
 if(!canvas)return
 const scope=p().id+'/'+ep().id
 if(scope!==graphScope){unscheduleFrame(graphFrame);graphScope=scope;graphPaint=new Map();graphKey='';graphExpanded=null;graphAnimating=false}
 const nodes=new Map(dataNodes().map(n=>[n.id,n]))
 const rects=[...canvas.querySelectorAll('[data-node]')].flatMap(card=>{
  const n=nodes.get(card.dataset.node)
  if(!n)return []
  const editor=card.querySelector('.card-editor')
  const header=card.querySelector(editor?'.card-heading':'.node-hit')
  const h=2+header.offsetHeight+(editor?.offsetHeight??0)
  return [{id:n.id,x:n.x,y:n.y,w:cardWidth(n),h,port:editor?34:h/2}]
 })
 const hero=rects.find(r=>r.id===expandedCard)
 const next=new Map(rects.map(r=>[r.id,r]))
 if(hero){
  const nearby=rects.filter(r=>r!==hero&&intersects(r,hero,gap))
  const obstacles=rects.filter(r=>!nearby.includes(r))
  const viewport={x:-u().x/u().k,y:-u().y/u().k,right:(canvas.clientWidth-u().x)/u().k,bottom:(canvas.clientHeight-u().y)/u().k}
  nearby.sort((a,b)=>Math.hypot(a.x-hero.x,a.y-hero.y)-Math.hypot(b.x-hero.x,b.y-hero.y))
  for(const rect of nearby){
   const position=avoidCards(rect,obstacles,viewport)
   next.set(rect.id,position);obstacles.push(position)
  }
 }
 const key=JSON.stringify([...next])
 if(!force&&key===graphKey)return
 graphKey=key
 const from=graphPaint,animate=graphExpanded!==expandedCard||graphAnimating
 graphExpanded=expandedCard
 unscheduleFrame(graphFrame)
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
 if(reduced||!animate||!from.size||[...next].every(([id,r])=>JSON.stringify(from.get(id))===JSON.stringify(r))){
  graphAnimating=false;graphPaint=next;paintGraph(canvas,next);return
 }
 graphAnimating=true
 const start=performance.now()
 function tick(now){
  if(!canvas.isConnected)return
  const t=clamp((now-start)/230,0,1),step=1-(1-t)**3
  graphPaint=new Map([...next].map(([id,r])=>{
   const before=from.get(id)||r
   const at={...r}
   for(const prop of ['x','y','w','h','port'])at[prop]=before[prop]+(r[prop]-before[prop])*step
   return [id,at]
  }))
  paintGraph(canvas,graphPaint)
  if(t<1)graphFrame=scheduleFrame(tick);else graphAnimating=false
 }
 tick(start)
}
function displayNode(id){
 return graphPaint.get(id)||nodeAt(id)
}
function dragGraphNode(id,base,dx,dy){
 const canvas=$('canvas')
 if(!canvas||!base)return
 unscheduleFrame(graphFrame);graphAnimating=false
 graphPaint=new Map(graphPaint)
 graphPaint.set(id,{...base,x:base.x+dx,y:base.y+dy})
 paintGraph(canvas,graphPaint)
}

function refreshCanvasData(){
 const canvas=$('canvas'),world=$('world')
 if(!canvas||!world)return
 const nodes=dataNodes(),models=new Map(nodes.map(n=>[n.id,n]))
 const viewport={x:-u().x/u().k,y:-u().y/u().k,right:(canvas.clientWidth-u().x)/u().k,bottom:(canvas.clientHeight-u().y)/u().k}
 const visible=new Set()
 const text=(element,value)=>{if(element&&element.textContent!==value)element.textContent=value}
 const attr=(element,name,value)=>{if(element&&element.getAttribute(name)!==value)element.setAttribute(name,value)}
 for(const card of world.querySelectorAll('[data-node]')){
  const n=models.get(card.dataset.node)
  if(!n){card.remove();graphPaint.delete(card.dataset.node);continue}
  visible.add(n.id)
  const hit=card.querySelector('.node-hit')
  text(hit.querySelector('b'),n.label)
  text(hit.querySelector('.node-meta'),n.meta)
  const plate=hit.querySelector('.plate')
  if(plate){
   attr(plate,'data-tone',String((Number(n.tone)||0)%color.length))
   text(plate.querySelector('code'),n.label)
  }
  attr(card.querySelector('[data-port=in]'),'aria-label',n.label+'输入端口')
  attr(card.querySelector('[data-port=out]'),'aria-label',n.label+'输出端口')
  const selected=n.id===u().selected
  if(card.classList.contains('selected')!==selected)card.classList.toggle('selected',selected)
  attr(hit,'aria-pressed',String(selected))
 }
 for(const n of nodes){
  if(visible.has(n.id))continue
  world.append(fragment(canvasNode(n)))
  const card=world.lastElementChild,h=card.offsetHeight
  const bounds={id:n.id,x:n.x,y:n.y,w:cardWidth(n),h,port:h/2}
  const obstacles=[...graphPaint.values()]
  const at=obstacles.some(r=>intersects(bounds,r,gap))?avoidCards(bounds,obstacles,viewport):bounds
  graphPaint.set(n.id,at)
  card.style.left=at.x+'px';card.style.top=at.y+'px'
 }
 const svg=world.querySelector('.edges'),template=document.createElement('template')
 // Parse SVG in its own namespace, then reconcile paths by endpoint.
 template.innerHTML='<svg>'+(hideEdges?'':edgeMarkup(nodes))+'</svg>'
 const edgeId=path=>path.dataset.from+'>'+path.dataset.to
 const edges=new Map([...svg.querySelectorAll('[data-from]')].map(path=>[edgeId(path),path]))
 for(const path of [...template.content.firstElementChild.children]){
  const current=edges.get(edgeId(path))
  if(current){
   attr(current,'opacity',path.getAttribute('opacity'))
   attr(current,'stroke',path.getAttribute('stroke'))
   edges.delete(edgeId(path))
  }else{
   const from=graphPaint.get(path.dataset.from),to=graphPaint.get(path.dataset.to)
   if(from&&to)path.setAttribute('d',edgePath(from,to,path.hasAttribute('data-vertical')))
   svg.insertBefore(path,$('ghost-wire'))
  }
 }
 for(const extra of edges.values())extra.remove()
}

// 工作台交互
let panMode=false,pointer=null,skipClick=false,wireTap=false,canvasDrag=false
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
function paintCamera(){
 if(!$('world'))return
 $('world').style.transform=cameraStyle();$('zoom-value').textContent=Math.round(u().k*100)+'%';positionCardEditor()
}
function positionCardEditor(reveal=false){
 const canvas=$('canvas'),editor=canvas?.querySelector('.card-editor')
 if(!editor)return
 const node=editor.closest('.node'),viewport=canvas.getBoundingClientRect()
 const header=node.querySelector('.card-heading')
 const box=header.getBoundingClientRect()
 const height=clamp(Math.floor(viewport.height/u().k)-104,155,348)
 if(reveal){
  const left=clamp(box.left,viewport.left+8,Math.max(viewport.left+8,viewport.right-324*u().k-8))
  const room=viewport.height-box.height-height*u().k-9
  const top=clamp(box.top,viewport.top+8,viewport.top+Math.max(8,room))
  u().x+=left-box.left;u().y+=top-box.top
  $('world').style.transform=cameraStyle()
 }
 // Use the viewport budget, independent of tab content and pan position.
 editor.style.setProperty('--card-editor-height',height+'px')
 layoutGraph()
}
function revealSelectedNode(){
 const canvas=$('canvas'),node=nodeAt(u().selected)
 if(!canvas||!node)return
 const rect=canvas.getBoundingClientRect(),card=canvas.querySelector('[data-node="'+CSS.escape(node.id)+'"]')?.getBoundingClientRect()
 if(!card||card.left>=rect.left+6&&card.right<=rect.right-6&&card.top>=rect.top+6&&card.bottom<=rect.bottom-6)return
 u().x=rect.width/2-(node.x+78)*u().k;u().y=rect.height/3-(node.y+30)*u().k
 paintCamera()
}
function openCard(id){
 if(u().k<.66)u().k=.76
 if(u().selected!==id)setSelection(id,false)
 if(expandedCard!==id){
  cardTab=cursorCue?'voice':null;cardCue=cursorCue;cardAddingCue=false;cardTakePreview=null
 }
 expandedCard=id;render();positionCardEditor(true)
}
function fit(explicit=true){
 const canvas=$('canvas');if(!canvas)return
 const w=canvas.clientWidth
 const k=clamp((w-33)/965,.34,1.13)
 if(!explicit){u().y=6;u().x=15;u().k=k}
 else Object.assign(u(),{x:15,y:6,k})
 paintCamera()
}
function zoom(factor,x,y){
 const box=$('canvas')?.getBoundingClientRect();if(!box)return
 const k=clamp(u().k*factor,.27,2.3),px=x??box.width/2,py=y??box.height/2
 u().x=px-(px-u().x)*k/u().k;u().y=py-(py-u().y)*k/u().k;u().k=k;paintCamera()
}
function locate(id){
 if(!nodeAt(id))return toastMsg('该节点尚未加入当前画布。')
 stop();reviewVersion=null;view='board';graphSearch=false;setSelection(id,false);render()
 const n=nodeAt(id),c=$('canvas')
 if(n&&c){u().x=c.clientWidth/2-(n.x+78)*u().k;u().y=c.clientHeight/2-(n.y+35)*u().k;paintCamera()}
}
function visibleFrame(){return reviewVersion?(u().reviewFrames?.[reviewVersion.id]??0):u().frame}
function setFrame(f,paint=true){
 const length=reviewVersion?.frames??total(ep())
 const frame=clamp(Math.round(f),0,Math.max(0,length-1))
 if(reviewVersion){u().reviewFrames??={};u().reviewFrames[reviewVersion.id]=frame}
 else u().frame=frame
 if(paint&&!reviewVersion)paintFrame()
}
function paintFrame(){
 surface.querySelectorAll('.play-time').forEach(el=>el.textContent=tc(u().frame))
 const range=$('playhead');if(range)range.value=u().frame
 surface.querySelectorAll('.play-line').forEach(el=>el.style.left=100*u().frame/Math.max(1,total(ep()))+'%')
 const row=cutAt(ep(),u().frame),visual=mon(row,u().frame)
 if($('dock-monitor'))content($('dock-monitor'),visual)
 if(view==='edit'&&$('live-monitor'))content($('live-monitor'),visual)
}
function syncPlay(){if(playing)setFrame(playing.from+Math.floor((performance.now()-playing.start)*FPS/1000))}
function stop(){
 if(!playing)return
 unscheduleFrame(playing.frame);playing=null
 const dock=$('dock').querySelector('[data-a=play]')
 if(dock){dock.innerHTML=icon('Play');dock.setAttribute('aria-label','播放时间线');dock.title='播放时间线'}
 const editor=$('work').querySelector('[data-a=play]')
 if(editor)editor.innerHTML=icon('Play')+'预演'
}
function play(){
 if(playing){syncPlay();stop();render();return}
 const length=total(ep());if(!length)return
 if(u().frame>=length-1)setFrame(0,false)
 const run={from:u().frame,start:performance.now(),paint:-1};playing=run;render()
 const tick=()=>{if(playing!==run)return;const frame=Math.min(length-1,run.from+Math.floor((performance.now()-run.start)*FPS/1000))
 if(run.paint!==frame){run.paint=frame;setFrame(frame)}
 if(frame>=length-1){stop();render();return}
 run.frame=scheduleFrame(tick)}
 run.frame=scheduleFrame(tick)
}
function reorder(left,right){
 const e=ep(),from=e.order.indexOf(left),to=e.order.indexOf(right)
 if(from<0||to<0||from===to)return
 if(e.order.slice(Math.min(from,to),Math.max(from,to)+1).some(id=>e.shots.find(s=>s.id===id)?.locked))return toastMsg('顺序调整涉及锁定镜头。')
 change(()=>{e.order.splice(to,0,e.order.splice(from,1)[0])})
}
function command(){
 dialog('查找与命令',field('关键词','lookup')+'<div class="commands" id="commands"></div>')
 const show=value=>{
  const needle=value.trim()
  $('commands').innerHTML=navs.filter(x=>!needle||x[1].includes(needle)).map(([id,name,i])=>B('cmd-view','打开'+name,{value:id,i})).join('')+dataNodes().filter(n=>needle&&n.label.includes(needle)).slice(0,8).map(n=>B('cmd-node',n.label,{value:n.id,i:ico[n.kind]})).join('')
 }
 show('');$('dialog-form').elements.lookup.addEventListener('input',e=>show(e.target.value))
}
function onAction(a,v,cardId){
 const e=ep(),s=selectedShot(cardId),bshot=e.shots.find(x=>x.id===v)||s
 switch(a){
 case 'view':return setView(v)
 case 'cmd-view':close();return setView(v)
 case 'cmd-node':close();return locate(v)
 case 'command':return command()
 case 'keys':return dialog('操作与快捷键','<div class="stack"><b>画布</b><p>拖动空白处平移。滚轮缩放。拖动端口连线，也可依次点击输出和输入。</p><p>方向键平移，+ / − 缩放，Home 适合视图。</p><b>剪辑</b><p>空格预演或暂停。拖动时间线画面片段改变顺序。</p><b>项目</b><p>⌘ / Ctrl S 保存；⌘ / Ctrl Z 撤销，按住 Shift 重做。⌘ / Ctrl K 打开查找。</p></div>')
 case 'toggle-aside':
  inspectorOpen=true;u().mode=view==='board'?'director':'inspect';render()
  $('aside').querySelector('textarea,[data-v=inspect]')?.focus({preventScroll:true});return
 case 'close-director':u().mode='inspect';render();$('mast').querySelector('[data-a=toggle-aside]')?.focus();return
 case 'card-tab':return switchCardTab(v,cardId)
 case 'collapse-card':{
  const id=expandedCard;expandedCard=null;cardTab=null;updateWork()
  $('canvas')?.querySelector('[data-node="'+CSS.escape(id||'')+'"] .node-hit')?.focus({preventScroll:true});return
 }
 case 'aside':u().mode=v;inspectorOpen=true;return render()
 case 'select':if(view==='board'){if(u().selected!==v){setSelection(v,false);refreshBoardContent({editor:false})}return}u().mode='inspect';openInspector();setSelection(v);return
 case 'locate':return locate(v)
 case 'projects':return projectMenu()
 case 'media-tools':if(dirty&&!confirm('原有视频制作使用独立界面。退出前请确认是否放弃当前未保存的工作台草稿。'))return;close();return port.mediaTools()
 case 'project-new':return dialog('新建空工程',field('项目名称','name')+(dirty?'<small>当前项目有未保存修改。新建前可回到项目并保存。</small>':''),{label:'创建',submit:f=>{const name=String(f.name).trim();if(!name)return toastMsg('请填写项目名。');if(dirty&&!confirm('保留之前已保存的快照，并切换到新工程？'))return;loadProject(createProject(name));markDirty();render()}})
 case 'project-open':{const r=saved.projects.find(x=>x.id===v);if(r&&(!dirty||confirm('打开快照会关闭当前未保存的修改。继续？')))loadProject(r);return}
 case 'project-config':return dialog('项目设置',field('项目名称','name',p().name)+field('默认画幅','ratio',p().ratio,'select',{values:['9:16','16:9','1:1'].map(x=>[x,x])}),{label:'保存设置',submit:submitChange(f=>{p().name=must(f.name,'项目名称');p().ratio=f.ratio})})
 case 'episode-settings':
 case 'add-ep':return dialog(a==='add-ep'?'新增分集':'分集设置',field('分集名称','name',a==='add-ep'?'':e.name),{label:'保存',submit:submitChange(f=>{const name=must(f.name,'分集名称');if(a==='add-ep'){const next=newEpisode(name);p().episodes.push(next);episodeId=next.id;resetUI()}else e.name=name})})
 case 'save':return save()
 case 'backup':return download(p().name+'.taichu.json',JSON.stringify(p(),null,2))
 case 'restore':return dialog('读取工程备份',field('选择项目 JSON','restore','','file',{accept:'.json'})+'<small>打开备份会切换当前工作项目。</small>',{label:'打开备份',submit:async(_,form)=>{
  const f=form.elements.restore.files[0]
  if(!f||f.size>8_000_000)return toastMsg('请选择 8 MB 以内的备份。')
  try{
   const r=JSON.parse(await f.text())
   if(typeof r.name!=='string'||!r.id||!Array.isArray(r.episodes)||!r.episodes.length||!Array.isArray(r.assets)||!r.episodes.every(e=>e.ui&&e.mix&&['shots','nodes','blocks','notes','exports','snapshots','edges','groups','order'].every(k=>Array.isArray(e[k]))))throw Error()
   if(dirty&&!confirm('切换到备份项目？当前未保存修改将关闭。'))return
   loadProject(r);markDirty();render()
  }catch{toastMsg('无法读取这份工程备份。')}
 }})
 case 'undo':return history(undo,redo)
 case 'redo':return history(redo,undo)
 case 'import':return importScript()
 case 'block':return beginNode('script')
 case 'asset':return dialog('新建项目资产','<div class="assetgrid">'+typeChoices.map(([kind,label])=>B('add-asset-kind',label,{value:kind,i:ico[kind]})).join('')+'</div>')
 case 'add-asset-kind':filters.kind='all';search='';return beginNode(v,null,true)
 case 'asset-filter':filters.kind=v;updateWork();return
 case 'shot-filter':filters.status=v;updateWork();return
 case 'new-shot':return beginNode('shot')
 case 'blocking':return blocking(s)
 case 'lock':if(s){changeContent(()=>{s.locked=!s.locked;if(s.locked&&s.job?.state==='running')s.job.state='cancelled'})}return
 case 'add-node':return dialog('添加节点','<div class="assetgrid">'+nodeChoices.map(([id,label,i])=>B('add-kind',label,{value:id,i})).join('')+'</div>')
 case 'add-kind':return beginNode(v)
 case 'add-context':{const point=canvasMenu?.anchor;closeCanvasMenu(true);return beginNode(v,point)}

 case 'edges':hideEdges=!hideEdges;render();return
 case 'minimap':minimap=!minimap;updateWork();return
 case 'select-tool':panMode=false;updateHead();$('head').querySelector('[data-a=select-tool]').focus();return
 case 'pan-tool':panMode=true;updateHead();$('head').querySelector('[data-a=pan-tool]').focus();return
 case 'zoom-in':return zoom(1.2)
 case 'zoom-out':return zoom(1/1.2)
 case 'fit':return fit()
 case 'tidy':return change(()=>e.positions={})
 case 'find-node':graphSearch=!graphSearch;search='';updateWork();$('canvas')?.querySelector('[name=node-search]')?.focus();return
 case 'group-new':
 case 'group':{
  const g=e.groups.find(x=>x.id===v)
  const nodes=dataNodes()
  dialog(g?'编辑分组':'分组节点',field('分组名称','name',g?.name||'')+'<div class="assetgrid">'+nodes.filter(n=>['script','shot','role','scene','prop','text','image','video','audio'].includes(n.kind)).map(x=>'<label><input type="checkbox" name="member" value="'+html(x.id)+'" '+((g?.members||[u().selected]).includes(x.id)?'checked':'')+'> '+html(x.label)+'</label>').join('')+'</div>',{label:'保存分组',footer:g?B('remove-group','解除分组',{value:g.id,cls:'danger'}):'',submit:(_,form)=>{
   const f=new FormData(form),members=f.getAll('member'),chosen=nodes.filter(n=>members.includes(n.id))
   if(!f.get('name').trim()||!chosen.length)return toastMsg('请输入分组名称并至少选择一个节点。')
   const x=Math.min(...chosen.map(n=>n.x))-9,y=Math.min(...chosen.map(n=>n.y))-27,w=Math.max(...chosen.map(n=>n.x+cardWidth(n)))-x+9,h=Math.max(...chosen.map(n=>n.y+(n.plate?118:58)))-y+8
   change(()=>{const r={id:g?.id||uid(),name:f.get('name'),members,x,y,w,h};if(g)Object.assign(g,r);else e.groups.push(r)},false);close();render()
  }})
  return
 }
 case 'remove-group':close();return change(()=>e.groups=e.groups.filter(x=>x.id!==v))
 case 'link-dialog':return connectionDialog(v)
 case 'unlink':{const [from,to]=v.split('/');if(e.shots.find(x=>x.id===to)?.locked)return;return changeContent(()=>e.edges=e.edges.filter(x=>x.from!==from||x.to!==to))}
 case 'sync':{const [a,b]=v.split('/'),block=e.blocks.find(x=>x.id===a),shot=e.shots.find(x=>x.id===b);if(shot&&!shot.locked&&block&&changeContent(()=>syncBlock(e,block,shot)))toastMsg('剧本段落已同步到 '+shot.name);return}
 case 'generation':return generationDialog(v)
 case 'connect-gen':link(v,'gen:'+v);return generationDialog(v)
 case 'jobs':return jobList()
 case 'job-open':{const [epid,id]=v.split('/');close();switchEpisode(epid);setView('board');locate('gen:'+id);return}
 case 'cancel-job':{const target=p().episodes.flatMap(e=>e.shots).find(x=>x.id===v);if(target?.job?.state==='running'){clearTimeout(jobs.get(target.job.id));jobs.delete(target.job.id);changeContent(()=>target.job.state='cancelled');if(dialogState?.jobList)jobList()}return}
 case 'take-preview':
  if(cardId){cardTakePreview=v;refreshCardBody({action:a,value:v})}
  else{takePreview=v;updateAside()}
  return
 case 'compare':return compareDialog(s)
 case 'adopt':{
  const shot=e.shots.find(h=>h.takes.some(t=>t.id===v))
  if(shot&&!shot.locked){close();changeContent(()=>{shot.used=v;u().timeline=true;u().frame=cutRows(e).find(r=>r.s===shot)?.start??0});toastMsg('采用版已更新到画面轨')}
  return
 }
 case 'locate-cut':{setView('edit');setSelection(v,false);u().timeline=true;setFrame(cutRows(e).find(row=>row.s.id===v)?.start??0,false);render();return}
 case 'timeline':u().timeline=!u().timeline;updateDock();return
 case 'track-out':trackZoom=Math.max(1,trackZoom/1.4);updateDock();return
 case 'track-in':trackZoom=Math.min(3,trackZoom*1.4);updateDock();return
 case 'play':return play()
 case 'seek-first':setFrame(0);return
 case 'previous-frame':
 case 'next-frame':stop();setFrame(visibleFrame()+(a==='next-frame'?1:-1));view==='review'?updateWork():updateDock();return
 case 'timeline-shot':stop();setSelection(v,false);setFrame(cutRows(e).find(r=>r.s.id===v)?.start||0,false);render();revealSelectedNode();return
 case 'timeline-cue':{
  const [id,c]=v.split('/'),r=cutRows(e).find(r=>r.s.id===id);if(!r)return
  stop();setSelection(id,false);cursorCue=c;setFrame(r.start+r.s.cues.find(x=>x.id===c).start,false);return showInline('voice')
 }
 case 'shift':{const list=adopted(e),other=list[list.indexOf(s)+Number(v)];if(s&&other)reorder(s.id,other.id);return}
 case 'trim':return trim()
 case 'voice':if(cardId){cardCue=v;cardAddingCue=false;return refreshCardBody({action:a,value:v})}if(v)cursorCue=v;addingCue=false;return showInline('voice')
 case 'voice-new':if(cardId){cardAddingCue=true;return refreshCardBody({action:a,value:v})}addingCue=true;return showInline('voice')
 case 'remove-cue':if(s&&!s.locked){close();changeContent(()=>s.cues=s.cues.filter(c=>c.id!==v))}return
 case 'mix':if(view==='board')setView('edit');inspectTrack=true;return showInline('mix')
 case 'inspect-back':inspectTrack=false;return showInline()
 case 'snapshot':return snapshot()
 case 'current-version':reviewVersion=null;render();return
 case 'open-version':syncPlay();stop();reviewVersion=e.snapshots.concat(e.exports).find(x=>x.id===v)||null;view='review';render();return
 case 'note':return noteDialog()
 case 'locate-note':{const n=e.notes.find(n=>n.id===v);if(n){setFrame(n.frame,false);updateWork()}return}
 case 'note-state':{const n=e.notes.find(n=>n.id===v);if(n)change(()=>n.status=n.status==='已解决'?'待处理':'已解决');return}
 case 'delivery':return setView('delivery')
 case 'export':return exportDialog()
 case 'export-version':if(reviewVersion?.id===v)return exportDialog(reviewVersion);return
 case 'download-package':return exportPackage(v)
 case 'proposal-example':return propose('把当前对白延后 8 帧',true)
 case 'proposal-preview':return previewProposal()
 case 'proposal-edit':{
  const item=currentProposal();if(!item)return toastMsg('请重新提议。')
  dialog('调整提案入点',field('对白入点 / 帧','at',item.q.after,'number',{min:0,max:item.s.frames-1}),{label:'保留为提案',submit:f=>{if(!canTime(item.s,item.c,+f.at))return toastMsg('入点超出镜尾或与另一句重叠。');item.q.after=+f.at;close();render()}})
  return
 }
 case 'proposal-apply':{
  const item=currentProposal();if(!item)return toastMsg('提案依据有变，请重新提议。')
  close();change(()=>{item.c.start=item.q.after;u().proposal=null;u().chat.push({text:'已应用 '+person(item.c.role)+' 的对白入点，可撤销。'})})
  return
 }
 case 'proposal-cancel':u().proposal=null;render();return
 case 'close':return close()
 }
}
function compatiblePorts(){
 const source=nodeAt(linkFrom)
 return [...surface.querySelectorAll('#canvas [data-port=in]')].filter(port=>{
  const target=nodeAt(port.dataset.v),s=ep().shots.find(s=>s.id===target?.id||'gen:'+s.id===target?.id)
  return s&&!s.locked&&!ep().edges.some(edge=>edge.from===linkFrom&&edge.to===target.id)&&
   (target.kind==='gen'?source?.id===s.id:source?.kind!=='shot')
 })
}
function paintLinkMode(){
 const canvas=$('canvas');if(!canvas)return
 canvas.querySelectorAll('[data-port=out]').forEach(port=>port.classList.toggle('on',port.dataset.v===linkFrom))
 canvas.querySelectorAll('[data-port=in]').forEach(port=>port.classList.remove('compatible'))
 if(linkFrom)compatiblePorts().forEach(port=>port.classList.add('compatible'))
 const msg=canvas.querySelector('.legend strong')
 if(linkFrom&&!msg)canvas.querySelector('.legend').insertAdjacentHTML('beforeend','<strong>选择输入端口 · 方向键切换</strong>')
 else if(!linkFrom)msg?.remove()
}
function focusLinkTarget(from,offset=1){
 const ports=compatiblePorts()
 if(!ports.length){toastMsg('没有兼容的未连接输入。');return}
 const index=ports.indexOf(from)
 ports[index<0?0:(index+offset+ports.length)%ports.length]?.focus({preventScroll:true})
}
listen('click',ev=>{
 const stage=ev.target.closest('[data-port]')
 if(stage){
  if(wireTap){wireTap=false;return}
  const id=stage.dataset.v
  if(stage.dataset.port==='out'){
   linkFrom=linkFrom===id?null:id;paintLinkMode()
   if(linkFrom&&ev.detail===0)focusLinkTarget()
  }
  else if(linkFrom){link(linkFrom,id);if(ev.detail===0&&!linkFrom)$('canvas')?.querySelector('[data-node="'+CSS.escape(id)+'"] .node-hit')?.focus({preventScroll:true})}else toastMsg('先选择输出端口。')
  return
 }
 const b=ev.target.closest('[data-a]')
 if(!b)return
 if(skipClick&&b.closest('.canvas')){skipClick=false;return}
 if(b.matches('.canvas .node-hit')&&ev.detail===0){openCard(b.dataset.v);return}
 onAction(b.dataset.a,b.dataset.v??'',b.closest('.card-editor')?.dataset.anchor)
})
listen('dblclick',event=>{
 const header=event.target.closest('.canvas .card-heading,.canvas .node-hit')
 if(!header||canvasDrag||pointer?.started)return
 const card=header.closest('[data-node]')
 if(!card)return
 event.preventDefault()
 if(card.classList.contains('node-expanded'))onAction('collapse-card','')
 else openCard(card.dataset.node)
})
const inlineDrafts=new Map()
function openInspector(){
 inspectorOpen=true
 surface.querySelector('.desk').classList.add('show-inspector')
}
function showInline(kind,cardId){
 if(view==='board'){if(kind==='voice'&&(cardId||selectedShot(expandedCard)?.id===selectedShot()?.id)){cardTab='voice';if(!cardId){cardCue=cursorCue;cardAddingCue=false}}}
 else{openInspector();u().mode='inspect'}
 render();if(view==='board'&&!cardId)revealSelectedNode()
 if(kind)(view==='board'?$('work'):$('aside')).querySelector('[data-edit="'+kind+'"]')?.scrollIntoView({block:'nearest'})
}
function refreshCardBody({resetScroll=false,action,value}={}){
 const editor=$('canvas')?.querySelector('.card-editor'),body=editor?.querySelector('.card-editor-body')
 if(!body)return
 const scroll=resetScroll?0:body.scrollTop
 content(body,inspector(body.dataset.tab||null,editor.dataset.anchor))
 restoreInlineDrafts(body)
 body.scrollTop=scroll
 if(action){
  const target=[...body.querySelectorAll('[data-a="'+CSS.escape(action)+'"]')].find(b=>(b.dataset.v??'')===value)
  target?.focus({preventScroll:true})
 }
}
function refreshBoardContent({editor=true}={}){
 if(view!=='board'||!$('canvas')){render();return}
 updateHead();refreshCanvasData();updateDock();updateAside()
 if(editor)refreshCardBody()
}
function changeContent(update){
 if(!change(update,false))return false
 refreshBoardContent()
 return true
}
function switchCardTab(tab,id){
 const editor=$('canvas')?.querySelector('.card-editor')
 if(!id||id!==editor?.dataset.anchor||id!==expandedCard)return
 const button=[...editor.querySelectorAll('[data-a=card-tab]')].find(item=>item.dataset.v===tab)
 if(!button)return
 const body=editor.querySelector('.card-editor-body')
 if(body.dataset.tab===tab)return
 cardTab=tab
 body.dataset.tab=tab
 refreshCardBody({resetScroll:true})
 for(const item of editor.querySelectorAll('[data-a=card-tab]'))item.setAttribute('aria-pressed',String(item===button))
 // Dimensions belong to the expanded card, not to the active tab.
}
function saveInline(form){
 const e=ep(),[episode,id,cueId]=form.dataset.key.split('/')
 if(episode!==e.id)return
 const kind=form.dataset.edit,f=Object.fromEntries(new FormData(form))
 const s=e.shots.find(x=>x.id===id)
 const a=p().assets.find(x=>x.id===id)||e.nodes.find(x=>x.id===id)
 const block=e.blocks.find(x=>x.id===id)
 const cue=s?.cues.find(x=>x.id===cueId)
 const update={
  block:()=>{if(block)saveBlock(block,f)},
  asset:()=>{if(a)saveAsset(a,f)},
  shot:()=>{if(s)saveShot(s,f)},
  voice:()=>{if(s&&(cue||cueId==='new')){const stored=saveVoice(s,cue,f);if(form.closest('.card-editor')){cardCue=stored.id;cardAddingCue=false}else{cursorCue=stored.id;addingCue=false}}},
  mix:()=>{e.mix={ambience:+f.ambience,music:+f.music,musicAt:+f.musicAt}}
 }[kind]
 if(!update)return
 if(change(update,false)){
  inlineDrafts.delete(kind+'/'+form.dataset.key)
  refreshBoardContent()
  const scope=view==='board'?$('work'):$('aside')
  scope.querySelector('[data-edit="'+kind+'"] button[type=submit]')?.focus({preventScroll:true})
 }else{
  const error=form.querySelector('.inline-error');error.hidden=false;error.textContent=$('toast').textContent
 }
}
listen('submit',ev=>{
 if(ev.target.dataset.edit){ev.preventDefault();saveInline(ev.target);return}
 if(ev.target.id==='dialog-form'){ev.preventDefault();dialogState?.submit?.(Object.fromEntries(new FormData(ev.target)),ev.target)}
 if(ev.target.id==='composer'){ev.preventDefault();const text=ev.target.elements.message.value.trim();if(text)propose(text)}
})
listen('change',ev=>{if(ev.target.dataset.c==='episode')switchEpisode(ev.target.value)})
listen('input',ev=>{
 const t=ev.target
 const form=t.closest('form[data-edit]')
 if(form)inlineDrafts.set(form.dataset.edit+'/'+form.dataset.key,Object.fromEntries(new FormData(form)))
 if(t.name==='message')u().draft=t.value
 if(t.name==='node-search'){search=t.value;$('node-results').innerHTML=nodeResults()}
 if(t.dataset.input==='seek'){stop();setFrame(+t.value)}
 if(t.dataset.input==='review-seek'){
  setFrame(+t.value,false)
  const row=reviewVersion?histRows(reviewVersion).find(r=>r.end>visibleFrame()):cutAt(ep(),u().frame)
  if(row){
   const {s,start}=row
   $('review-position').textContent=(s.title||s.name)+' · 镜内 '+(visibleFrame()-start)+' 帧'
   if(reviewVersion){
    const sub=s.cues.filter(c=>visibleFrame()-start>=c.start&&visibleFrame()-start<c.start+c.length).map(c=>c.caption).join('　')
    content($('live-monitor'),plate(s.title,s.take?.tone)+(sub?'<b class="sub">'+html(sub)+'</b>':''))
   }else content($('live-monitor'),mon(row,u().frame))
  }
 }
 if(t.dataset.input==='asset'){search=t.value;const at=t.selectionStart;updateWork();const next=$('work').querySelector('[data-input=asset]');next.focus();next.setSelectionRange(at,at)}
})
listen('keydown',ev=>{
 const text=/INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)
 if((ev.metaKey||ev.ctrlKey)&&ev.key==='Enter'&&ev.target.name==='message'){ev.preventDefault();$('composer').requestSubmit();return}
 if($('dialog').open)return
 if(ev.metaKey||ev.ctrlKey){
  const k=ev.key.toLowerCase()
  if(k==='s'){ev.preventDefault();save()}
  if(k==='k'){ev.preventDefault();command()}
  if(k==='z'&&!text){ev.preventDefault();ev.shiftKey?history(redo,undo):history(undo,redo)}
 }
 if(ev.key==='Escape'&&!linkFrom&&view==='board'&&expandedCard&&ev.target.closest('.canvas')){ev.preventDefault();onAction('collapse-card','');return}
 if(ev.key==='Escape'&&linkFrom){const origin=linkFrom;linkFrom=null;paintLinkMode();$('canvas')?.querySelector('[data-port=out][data-v="'+CSS.escape(origin)+'"]')?.focus({preventScroll:true})}
 if(linkFrom&&ev.target.matches('[data-port]')&&['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(ev.key)){
  ev.preventDefault();focusLinkTarget(ev.target,ev.key==='ArrowLeft'||ev.key==='ArrowUp'?-1:1);return
 }
 if(text)return
 if(ev.code==='Space'&&!ev.target.closest('button')&&['board','edit'].includes(view)){ev.preventDefault();play()}
 if(ev.target.id==='canvas'){
  const dx={ArrowLeft:45,ArrowRight:-45}[ev.key]||0,dy={ArrowUp:45,ArrowDown:-45}[ev.key]||0
  if(dx||dy){ev.preventDefault();u().x+=dx;u().y+=dy;paintCamera()}
  if(ev.key==='Home'){ev.preventDefault();fit()}
  if(ev.key==='+'||ev.key==='=')zoom(1.2);if(ev.key==='-')zoom(1/1.2)
 }
})
listen('wheel',ev=>{
 const canvas=ev.target.closest('.canvas')
 if(!canvas||ev.target.closest('.canvas-search,.card-editor'))return
 ev.preventDefault()
 const rect=canvas.getBoundingClientRect()
 if(ev.ctrlKey||ev.metaKey||Math.abs(ev.deltaX)<1&&!ev.shiftKey)zoom(Math.exp(-ev.deltaY*.0025),ev.clientX-rect.left,ev.clientY-rect.top)
 else{u().x-=ev.deltaX||(ev.shiftKey?ev.deltaY:0);u().y-=ev.shiftKey?0:ev.deltaY;paintCamera()}
},{passive:false})
listen('pointerdown',ev=>{
 const c=ev.target.closest('.canvas')
 if(!c||ev.button>1)return
 skipClick=false;wireTap=false
 if(ev.target.closest('.canvas-context,.canvas-bottom,.canvas-search,.board-minimap,.graph-group button,.card-editor'))return
 const src=ev.target.closest('[data-port=out]'),port=ev.target.closest('[data-port]'),node=ev.target.closest('[data-node]')
 if(ev.button===0&&ev.target.closest('.node-hit,.card-heading'))canvasDrag=false
 if(port&&!src)return
 pointer={canvas:c,x:ev.clientX,y:ev.clientY,id:ev.pointerId,cx:u().x,cy:u().y,from:src?.dataset.v,node:!panMode&&!src&&ev.button===0?node?.dataset.node:null,started:false}
})
listen('pointermove',ev=>{
 const t=pointer;if(!t||ev.pointerId!==t.id)return
 const dx=ev.clientX-t.x,dy=ev.clientY-t.y
 if(!t.started&&Math.hypot(dx,dy)<5)return
 if(!t.started){t.started=true;t.canvas.classList.add('dragging');t.canvas.setPointerCapture(ev.pointerId)}
 if(t.from){
  const n=displayNode(t.from),r=t.canvas.getBoundingClientRect()
  if(n)$('ghost-wire')?.setAttribute('d','M '+(n.x+n.w)+' '+(n.y+n.port)+' L '+((ev.clientX-r.x-u().x)/u().k)+' '+((ev.clientY-r.y-u().y)/u().k))
 }else if(t.node){
  t.base??=displayNode(t.node)
  dragGraphNode(t.node,t.base,dx/u().k,dy/u().k)
 }else {u().x=t.cx+dx;u().y=t.cy+dy;paintCamera()}
})
function endPointer(ev){
 const t=pointer;if(!t||t.id!==ev.pointerId)return
 pointer=null;t.canvas.classList.remove('dragging')
 if(!t.started)return
 canvasDrag=true;skipClick=true
 if(t.from){
  wireTap=true;$('ghost-wire')?.removeAttribute('d')
  const port=surface.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-port=in]')
  if(port&&ev.type!=='pointercancel')link(t.from,port.dataset.v);else toastMsg('连线已取消')
 }else if(t.node){
  const n=nodeAt(t.node)
  if(n&&ev.type!=='pointercancel'){
   change(()=>{ep().positions??={};ep().positions[n.id]={x:clamp(n.x+(ev.clientX-t.x)/u().k,-3000,3000),y:clamp(n.y+(ev.clientY-t.y)/u().k,-3000,3000)}})
  }else updateWork()
 }
}
listen('pointerup',endPointer)
listen('pointercancel',endPointer)
let dragClip=null
listen('dragstart',e=>{const b=e.target.closest('.track-picture');if(b){dragClip=b.dataset.v;e.dataTransfer.setData('text/plain',dragClip)}})
listen('dragover',e=>{if(dragClip&&e.target.closest('.track-picture'))e.preventDefault()})
listen('drop',e=>{const b=e.target.closest('.track-picture');if(b&&dragClip){e.preventDefault();reorder(dragClip,b.dataset.v)}dragClip=null})
listen('dragend',()=>{dragClip=null})
listen('focusin',e=>{
 if(!e.target.closest('.canvas'))return
 const card=e.target.closest('[data-node]')
 if(!card)return
 const canvas=$('canvas'),r=canvas.getBoundingClientRect(),b=card.getBoundingClientRect()
 if(b.right<r.left+15||b.left>r.right-15||b.bottom<r.top+12||b.top>r.bottom-12){const n=nodeAt(card.dataset.node);u().x=r.width/2-(n.x+78)*u().k;u().y=r.height/2-(n.y+28)*u().k;paintCamera()}
})
const observer=new ResizeObserver(()=>{if(view==='board'&&!pointer&&surface.host.clientWidth)fit()});observer.observe(surface.host)

normalizeInterrupted()
render()

 return {
  pause(){if(playing){syncPlay();stop();updateDock()}},
  dispose(){
   life.abort();observer.disconnect();stop();unscheduleFrame(graphFrame)
   clearTimeout(toastMsg.timer)
   for(const timer of jobs.values())clearTimeout(timer)
   surface.replaceChildren()
  }
 }
}
