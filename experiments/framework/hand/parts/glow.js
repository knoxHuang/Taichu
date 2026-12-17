const c=document.querySelector('canvas').getContext('2d')
let ticks=0,n=1
const draw=()=>{c.fillStyle='rgb('+n*50+',0,0)';c.fillRect(0,0,16,16);ticks++}
setInterval(draw,35)
onmessage=e=>{
 const p=e.ports[0]
 p.onmessage=({data})=>{n=data.value;draw();const payload={key:data.key,value:n,ticks,red:c.getImageData(5,5,1,1).data[0]};setTimeout(()=>{console.log("sent "+payload.value);p.postMessage(payload)},n===1?120:0)}
 p.postMessage({ready:true,node:typeof require,ticks})
}
