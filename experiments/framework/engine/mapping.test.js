const {Node}=require(process.env.ENG+'/cocos/scene-graph/node')
const {instantiate}=require(process.env.ENG+'/cocos/serialization')
test('clone',()=>{
 const s=new Node('sprinkler')
 const a=instantiate(s), b=instantiate(s)
 const list=[s,a,b]
 console.log(list.map(n=>[n.name,n.uuid]))
 expect(new Set(list.map(n=>n.uuid)).size).toBe(3)
 expect(new Set(list.map(n=>n.name)).size).toBe(1)
})
test('editor serialization callback on minimal prefab shape',()=>{
 const {serializeTag}=require(process.env.ENG+'/cocos/core/data')
 const a=new Node('sprinkler'), b=new Node('head')
 a._prefab={root:a,instance:{}};b._prefab={root:a}
 require("internal:constants").EDITOR=true
 for(const node of [a,b]) for (const keepNodeUuid of [false,true]){
   const keys=[]
   node[serializeTag]({writeThis:()=>keys.push('*'),writeProperty:(k)=>keys.push(String(k))},{customArguments:{keepNodeUuid},root:{}})
   console.log(node.name,keepNodeUuid,keys)
   expect(keys.includes('_id')).toBe(node===a&&keepNodeUuid)
   expect(keys.includes('*')).toBe(false)
 }
})
test('source versus exported',()=>{
 require('internal:constants').EDITOR=false
 const {serialize}=require(process.env.ENG+'/../../../app/builtin/engine/dist/editor-extends/utils/serialize/index.js')
 const {Scene,deserialize}=require("cc")
 let s=new Scene('farm'),a=new Node('top'),b=new Node('child')
 s.addChild(a);a.addChild(b)
 for(let opts of [{},{_exporting:true,keepNodeUuid:false},{_exporting:true,keepNodeUuid:true}]){
 let json=serialize(s,{...opts,stringify:false})
 console.log('ids',opts,json.filter(x=>x.__type__==='cc.Node').map(x=>[x._name,x._id]))
 const r=deserialize(json)
 console.log('read',opts,a.uuid,b.uuid,r.children[0].uuid,r.children[0].children[0].uuid)
 expect(r.children[0].uuid).toBe(a.uuid)
 expect(r.children[0].children[0].uuid===b.uuid).toBe(opts.keepNodeUuid!==false)
 }
})
test('same-name siblings single-file save undo',()=>{
 const {serialize}=require(process.env.ENG+'/../../../app/builtin/engine/dist/editor-extends/utils/serialize/index.js')
 const {Scene,deserialize}=require("cc"),fs=require('fs')
 const save=s=>fs.writeFileSync(__dirname+'/temp.scene',serialize(s))
 const load=()=>deserialize(JSON.parse(fs.readFileSync(__dirname+'/temp.scene','utf8')))
 let s=new Scene('farm'),a=new Node('sprinkler'),b=new Node('sprinkler')
 s.addChild(a);s.addChild(b); save(s)
 let r=load();let get=(root,n)=>root.children.find(x=>x.uuid===n.uuid)
 get(r,a).active=false;save(r)
 r=load();expect(get(r,a).active).toBe(false);expect(get(r,b).active).toBe(true)
 get(r,b).name='hand-edit';save(r)
 r=load();if(get(r,a).active===false)get(r,a).active=true;save(r)
 r=load();console.log('undo',r.children.map(x=>[x.name,x.active]));expect(get(r,a).active).toBe(true);expect(get(r,b).name).toBe('hand-edit')
})
test('same setup with nested siblings',()=>{
 const {Scene,deserialize}=require('cc'),{serialize}=require(process.env.ENG+'/../../../app/builtin/engine/dist/editor-extends/utils/serialize/index.js')
 const create=()=>{let s=new Scene(),top=new Node('top'); s.addChild(top);for(let i=0;i<2;i++)top.addChild(new Node('same'));return s}
 const s=create(),get=x=>x.children[0].children
 const [a,b]=get(s);a.active=false
 for(const [mode,r] of [['source',deserialize(serialize(s))],['export',deserialize(serialize(s,{_exporting:true,keepNodeUuid:false}))],['fresh',create()]]){
 let [x,y]=get(r);console.log('Cocos',mode,'idEq',a.uuid===x.uuid,'flags',x.active,y.active)
 expect(x.active).toBe(mode==='fresh');expect(y.active).toBe(true)
 }
})
