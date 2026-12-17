const T=require(process.env.THREE_ENTRY || 'three'),assert=require('node:assert/strict')
function build(){
 const s=new T.Scene(),top=new T.Group(),m=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial({color:0x11aaff}))
 m.name='same';m.userData={key:'a'};s.add(top);top.add(m,m.clone());top.children[1].position.x=3;return s
}
const s=build(),get=x=>x.children[0].children,[a,b]=get(s)
s.updateMatrixWorld(true)
let hits=new T.Raycaster(new T.Vector3(0,0,4),new T.Vector3(0,0,-1)).intersectObject(s,true)
assert.equal(hits[0].object,a);a.visible=false
console.log('revision',T.REVISION,'sameName',a.name===b.name,'sameKey',a.userData.key===b.userData.key,'uuidSame',a.uuid===b.uuid)
for(const [type,r] of [['json',new T.ObjectLoader().parse(JSON.parse(JSON.stringify(s.toJSON())))],['fresh',build()]]){
 const [x,y]=get(r);console.log(type,'sameUUID',a.uuid===x.uuid,'flags',x.visible,y.visible);assert.equal(x.visible,type==='fresh');assert(y.visible)
}
for(let split of [false,true]){
 let [x,y]=get(build());if(split)x.material=x.material.clone();x.material.color.setHex(0xff0000);console.log({split,changedB:y.material.color.getHex()!==0x11aaff})
}
