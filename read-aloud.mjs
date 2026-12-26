// Channel text reader
import {setTimeout as wait} from 'node:timers/promises'

const voices=['stella','tide']
const length=s=>Array.from(s).length
export function readable(raw,limit=150){
 const text=String(raw??'').replace(/\p{Cf}/gu,'').replace(/\s+/g,' ').trim()
 const check=text.normalize('NFKC')
 if(!text||length(text)>limit||/^[!/.#]|[@\p{Cc}]|\[(?:\/?(?:url|img|attach|client|mention|user)\b)|(?:https?|ftp|client|ts3server):|www\.|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/iu.test(check))return
 return text.replace(/\[\/?(?:b|i|u|s|color|size)(?:=[^\]]*)?\]/gi,'').trim()
}

// A channel-local FIFO. Keep text only in memory, separate from the AI history.
export function createReader({settings,defaultVoice,ready,busy,synthesize,play,preview,save,log,mergeMs=800}){
 let cfg=settings||{},pending=[],timer,current,blockedUntil=0,trial
 const entry=uid=>cfg.items?.find(x=>x.uid===uid)
 const voice=x=>typeof x?.voice==='string'&&x.voice!=='default'&&x.voice?x.voice:defaultVoice
 const allowed=uid=>cfg.enabled===true&&entry(uid)?.enabled===true&&ready(uid)
 const max=()=>Math.min(150,Math.max(1,Number(cfg.limit)||150))
 const volume=()=>Math.min(100,Math.max(1,Number(cfg.volume)||100))/100
 function schedule(){
  clearTimeout(timer)
  if(!pending.length||current)return
  timer=setTimeout(pump,Math.max(0,pending[0].due-Date.now(),blockedUntil-Date.now()))
 }
 function drop(uid){
  pending=uid?pending.filter(x=>x.uid!==uid):[]
  if(current&&(!uid||current.uid===uid))current.controller.abort()
  schedule()
 }
 function update(value){
  cfg=value||{}
  pending=pending.filter(x=>allowed(x.uid)&&length(x.text)<=max())
  if(current&&!allowed(current.uid))drop(current.uid)
  schedule()
 }
 function hold(ms=0){
  blockedUntil=Math.max(blockedUntil,Date.now()+ms)
  if(current?.playing)current.controller.abort()
 }
 async function pump(){
  if(current||!pending.length)return
  if(busy()||Date.now()<blockedUntil){timer=setTimeout(pump,100);return}
  const item=pending.shift(),{uid,text}=item
  if(!allowed(uid)||Date.now()-item.created>90000){schedule();return}
  const controller=new AbortController(),signal=controller.signal
  current={uid,controller,playing:false}
  const valid=()=>!signal.aborted&&allowed(uid)
  try{
   const pcm=await synthesize(voice(entry(uid)),text,signal)
   while(valid()&&(busy()||Date.now()<blockedUntil)){
    if(Date.now()-item.created>90000)return
    await wait(100,undefined,{signal})
   }
   if(valid()){
    current.playing=true
    await play(speechRate(pcm,cfg.rate),signal,valid,volume())
   }
  }catch{if(!signal.aborted)log('代读失败，已跳过本条，请检查 TTS 和频道发言权限','注意')}
  finally{current=null;schedule()}
 }
 function receive(uid,raw){
  if(!allowed(uid))return
  const cmd=String(raw).trim().match(/^!voice\s+([12])$/i)
  if(cmd){
   const next={...cfg,items:cfg.items.map(x=>x.uid===uid?{...x,voice:voices[cmd[1]-1]}:x)}
   update(next);save(uid,entry(uid).voice);return true
  }
  const text=readable(raw,max())
  if(!text)return
  const last=pending.at(-1),now=Date.now()
  if(last?.uid===uid&&now<last.due&&length(last.text)+1+length(text)<=max()){
   last.text+='，'+text
  }else{
   if(pending.length>=20||pending.filter(x=>x.uid===uid).length>=6)return
   pending.push({uid,text,created:now,due:now+mergeMs})
  }
  schedule()
  return true
 }
 async function manage(data){
  if(data.action==='clear'){drop();trial?.abort()}
  if(data.action==='update')update(data.settings)
  if(data.action==='preview'&&!trial){
   trial=new AbortController()
   try{
    const pcm=await synthesize(voice(data),'你好，我是 DeepSpeak。这是语音代读试听。',trial.signal)
    if(!trial.signal.aborted)preview(speechRate(pcm,cfg.rate),volume())
   }catch{if(!trial.signal.aborted)log('代读试听失败，请检查 TTS 服务','注意')}
   finally{trial=null}
  }
 }
 return {receive,drop,hold,manage,reset(){drop();trial?.abort();blockedUntil=0}}
}

export function channelSender(event,peers,self,excluded){
 const p=peers.get(event.invokerID)
 if(event.targetMode!==2||event.invokerID===self||!p?.uid||p.uid!==String(event.invokerUID)||excluded.includes(p.uid)||['大肥鱼','大肥鱼·音乐','大肥鱼-音乐','DeepSpeak','DeepSpeak·音乐','超级歌姬'].includes(p.name))return
 return p.uid
}

// Time-scale existing 24 kHz mono speech with overlapping 40 ms windows.
// Match the leading waveform to the previous tail instead of changing pitch.
export function speechRate(pcm,rate){
 if(![50,75,125,150,175,200].includes(rate)||pcm.length<3840)return pcm
 const src=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2)
 const hop=480,output=new Int16Array(Math.round(src.length*100/rate))
 output.set(src.subarray(0,Math.min(output.length,2*hop)))
 for(let i=hop;i<output.length;i+=hop){
  const size=Math.min(hop*2,output.length-i)
  const target=Math.min(src.length-size,Math.round(i*rate/100))
  let start=target,best=Infinity
  for(let shift=-144;shift<=144;shift+=4){
   const pos=target+shift
   if(pos<0||pos+size>src.length)continue
   let error=shift*shift
   for(let j=0;j<Math.min(hop,size);j+=8){
    const d=output[i+j]-src[pos+j]
    error+=d*d
    if(error>=best)break
   }
   if(error<best){best=error;start=pos}
  }
  for(let j=0;j<Math.min(hop,size);j++){
   output[i+j]=Math.round(((hop-j)*output[i+j]+j*src[start+j])/hop)
  }
  if(size>hop)output.set(src.subarray(start+hop,start+size),i+hop)
 }
 return Buffer.from(output.buffer)
}
