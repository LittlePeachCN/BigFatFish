import fs from 'node:fs'
import {performance} from 'node:perf_hooks'

// One pre-encoded, mono Opus cue. No microphone or encoder is needed at runtime.
export function loadCue(){
 const packets=JSON.parse(fs.readFileSync(new URL('./wake.json',import.meta.url),'utf8')).map(s=>Buffer.from(s,'base64'))
 if(packets.length!==19||packets.some(p=>!p.length||p.length>484))throw Error('提示音资源无效')
 return packets
}
export function createChime(mode,enabled,log){
 if(!enabled||!['live','dry','probe'].includes(mode))return ()=>{}
 let packets
 if(mode==='live'){
  try{packets=loadCue()}catch{log('提示音资源加载失败，仍可点歌');return ()=>{}}
 }
 let busy=false,until=0
 const segments=new Set()
 return function play(segment,valid,send){
  if(segments.has(segment)||!valid())return
  segments.add(segment)
  if(segments.size>64)segments.delete(segments.values().next().value)
  const start=performance.now()
  if(busy||start<until)return
  until=start+900
  if(mode!=='live'){log.packet?log.packet('cue',{},'LOCAL_WAKE_CHIME'):log('LOCAL_WAKE_CHIME');return}
  busy=true
  let i=0
  function tick(){
   try{
    if(!valid()){busy=false;return}
    if(i===packets.length||performance.now()-start>650){
     send(new Uint8Array(0),4)
     busy=false
     return
    }
    send(packets[i++],4)
    setTimeout(tick,Math.max(10,start+20*i-performance.now()))
   }catch{
    busy=false
    log('频道提示音发送失败，请检查发言权限 · 点歌仍可用')
   }
  }
  tick()
 }
}
