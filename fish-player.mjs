import {createReadStream} from 'node:fs'
import {trackRef,localAudio} from './music-sources.mjs'
import {preset,gain} from './fish-quality.mjs'
import {spawn} from 'node:child_process'
import {pipeline} from 'node:stream/promises'
import {Readable} from 'node:stream'
import {Worker,parentPort,workerData} from 'node:worker_threads'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import Opus from './vendor/opusscript/index.js'
import {name} from './tsbot-install.mjs'

const MUSIC_CODEC=5 // TeamSpeak OpusMusic. Speech keeps its own codec.
const SAMPLES=960, CHANNELS=2, FRAME_BYTES=SAMPLES*CHANNELS*2
export function musicEncoder(kbps){
 const encoder=new Opus(48000,CHANNELS,Opus.Application.AUDIO)
 try{
   encoder.setBitrate(preset(kbps).kbps*1000)
   encoder.encoderCTL(4006,0) // OPUS_SET_VBR off: 160–480 bytes per 20 ms
   encoder.encoderCTL(4024,3002) // OPUS_SET_SIGNAL music
   return encoder
 }catch(e){encoder.delete();throw e}
}

export function musicUrl(value){
 const u=new URL(value)
 if(u.protocol!=='https:'||u.username||u.password||u.port||!/(^|\.)music\.126\.net$/i.test(u.hostname))throw Error()
 return u
}
export function* drainChunks(chunks){
 for(let i=0;i<chunks.length;i++){
  const chunk=chunks[i]
  chunks[i]=null
  if(chunk)yield chunk
 }
 chunks.length=0
}
export function applyVolume(frame,level,target){
 if(level===target){
  if(level===1)return
  if((frame.byteOffset&1)===0){
   const pcm=new Int16Array(frame.buffer,frame.byteOffset,SAMPLES*CHANNELS)
   for(let i=0;i<pcm.length;i++)pcm[i]=Math.round(pcm[i]*level)
   return
  }
  for(let i=0;i<FRAME_BYTES;i+=2)frame.writeInt16LE(Math.round(frame.readInt16LE(i)*level),i)
  return
 }
 const increment=(target-level)/SAMPLES
 for(let n=0;n<SAMPLES;n++){
  const scale=level+increment*(n+1)
  const i=n*4
  frame.writeInt16LE(Math.round(frame.readInt16LE(i)*scale),i)
  frame.writeInt16LE(Math.round(frame.readInt16LE(i+2)*scale),i+2)
 }
}
export async function* decode(input,exe,signal){
 const proc=spawn(exe,['-nostdin','-v','error','-protocol_whitelist','pipe','-i','pipe:0','-vn','-ac',String(CHANNELS),'-ar','48000','-f','s16le','pipe:1'],{windowsHide:true,stdio:['pipe','pipe','ignore'],signal})
 const done=new Promise(resolve=>{proc.on('error',()=>resolve(-1));proc.on('close',resolve)})
 const feed=pipeline(input,proc.stdin,{signal}).then(()=>true,()=>false)
 try{
   let last=Buffer.alloc(0)
   for await(const chunk of proc.stdout){
     const data=last.length?Buffer.concat([last,chunk]):chunk
     let n=0
     for(;n+FRAME_BYTES<=data.length;n+=FRAME_BYTES)yield data.subarray(n,n+FRAME_BYTES)
     last=data.subarray(n)
   }
   if(await done!==0||!await feed)throw Error('FFmpeg 解码失败')
   if(last.length)yield Buffer.concat([last],FRAME_BYTES)
 }finally{if(proc.exitCode===null)proc.kill()}
}
// Cache complete compressed audio before decode: no open CDN connection during playback.
export async function cacheAudio(url,signal,{request=fetch,attempts=3,limit=96*1024*1024,timeout=15000}={}){
 const safe=musicUrl(url)
 const failure=(reason,permanent=false)=>Object.assign(Error(reason),{safeReason:reason,permanent})
 for(let attempt=1;attempt<=attempts;attempt++){
  signal.throwIfAborted()
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),timeout)
  const abort=()=>ctrl.abort();signal.addEventListener('abort',abort,{once:true})
  try{
   const res=await request(safe,{redirect:'error',signal:ctrl.signal})
   if(!res.ok||!res.body)throw failure('HTTP '+res.status,res.status>=400&&res.status<500&&![408,429].includes(res.status))
   const encoding=res.headers.get('content-encoding')
   const declared=!encoding||encoding==='identity'?Number(res.headers.get('content-length'))||0:0
   if(declared>limit)throw failure('音源超过缓存上限',true)
   let size=0;const chunks=[]
   for await(const chunk of res.body){
    ctrl.signal.throwIfAborted();size+=chunk.length
    if(size>limit)throw failure('音源超过缓存上限',true)
    chunks.push(Buffer.from(chunk))
   }
   ctrl.signal.throwIfAborted();signal.throwIfAborted()
   if(!size||(declared&&size!==declared))throw failure('音源下载不完整')
   return chunks
  }catch(e){
   signal.throwIfAborted()
   if(e.permanent||attempt===attempts)throw Error('音源完整下载失败（'+attempt+' 次尝试 · '+(e.safeReason||(ctrl.signal.aborted?'请求超时':'网络读取中断'))+'）')
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);ctrl.abort()}
 }
}
async function* frames(url,signal,options={}){
 if(new URL(url).protocol==='file:'){
  const file=await localAudio(url,options.root)
  yield* decode(createReadStream(file),join(process.env.LOCALAPPDATA,'BigFatFish','player',name,'bin','ffmpeg.exe'),signal)
  return
 }
 const chunks=await cacheAudio(url,signal)
 yield* decode(Readable.from(drainChunks(chunks)),join(process.env.LOCALAPPDATA,'BigFatFish','player',name,'bin','ffmpeg.exe'),signal)
}
const CAPACITY=150, PREFILL=60
// Credits bound queued + in-flight packets on the independent music connection.
function producer(source,url,post,options={}){
 let level=gain(options.volume),target=level
 const ctrl=new AbortController()
 let credits=CAPACITY,wake
 function resume(){wake?.();wake=null}
 ;(async()=>{
  let encoder
  try{
   encoder=musicEncoder(options.kbps)
   for await(const frame of source(url,ctrl.signal,options)){
    if(credits===0)await new Promise(r=>{wake=r})
    ctrl.signal.throwIfAborted()
    if(frame.length!==FRAME_BYTES)throw Error()
    applyVolume(frame,level,target)
    level=target
    const packet=encoder.encode(frame,SAMPLES)
    if(!packet.length||packet.length>484)throw Error()
    credits--
    post(packet)
   }
   post('done')
  }catch(e){if(!ctrl.signal.aborted)post({type:'error',reason:e.message==='FFmpeg 解码失败'||/^音源完整下载失败/.test(e.message)?e.message:'音源解码或编码失败'})}
  finally{encoder?.delete()}
 })()
 return msg=>{
  if(msg==='stop')ctrl.abort()
  else if(msg==='credit')credits++
  else if(msg?.type==='volume'){target=gain(msg.volume);return}
  else return
  resume()
 }
}

if(parentPort&&workerData?.type==='fish-audio'){
 const command=producer(frames,workerData.url,data=>{
  parentPort.postMessage(data)
  if(typeof data==='string'||data?.type==='error')parentPort.close()
 },workerData.options)
 parentPort.on('message',msg=>{
  command(msg)
  if(msg==='stop')parentPort.close()
 })
}

function background(url,deliver,options){
 const w=new Worker(new URL(import.meta.url),{workerData:{type:'fish-audio',url,options},execArgv:[]})
 let ended=false,exited=false
 w.on('message',data=>{if(typeof data==='string'||data?.type==='error')ended=true;deliver(data)})
 w.on('error',()=>deliver('error'))
 w.on('exit',()=>{exited=true;if(!ended)deliver('error')})
 return msg=>{
  if(ended||exited)return
  w.postMessage(msg)
  if(msg==='stop'){
   ended=true
   const fallback=setTimeout(()=>w.terminate(),2500)
   fallback.unref()
   w.once('exit',()=>clearTimeout(fallback))
  }
 }
}

// Merged pipe reads represent missed deadlines, never burst-send a backlog.
function clock(tick,fail){
 if(process.platform!=='win32'){
  let stopped=false,timer,next=performance.now()+20
  const step=()=>{
   if(stopped)return
   tick()
   if(stopped)return
   const now=performance.now()
   next+=20
   if(next-now<10)next=now+20
   timer=setTimeout(step,Math.max(1,Math.round(next-now)))
  }
  timer=setTimeout(step,20)
  return ()=>{stopped=true;clearTimeout(timer)}
 }
 const child=spawn(fileURLToPath(new URL('./FishClock.exe',import.meta.url)),[],{
  windowsHide:true,stdio:['pipe','pipe','ignore']
 })
 let stopped=false
 const failed=()=>{if(!stopped)fail()}
 child.once('error',failed)
 child.once('exit',failed)
 child.stdin.on('error',failed)
 child.stdout.on('error',failed)
 child.stdout.on('data',()=>{if(!stopped)tick()})
 return ()=>{
  stopped=true
  child.stdin.end()
  const killer=setTimeout(()=>{if(child.exitCode===null)child.kill()},200)
  killer.unref()
  child.once('exit',()=>clearTimeout(killer))
 }
}

export function localPlayer(send,active,notice,source,report=()=>{}){
 let current
 function end(job){
  if(job?.sending){
   job.sending=false
   try{send(new Uint8Array(0),MUSIC_CODEC)}catch{}
  }
 }
 function stop(){current?.finish()}
 async function play(id,url,quality,options={}){
  const {kbps}=preset(options.kbps)
  if(!active()||!trackRef(id))return notice('仅可在正式运行并进入目标频道后播放。')
  try{if(trackRef(id).provider==='netease')musicUrl(url);else await localAudio(url,options.root)}catch{return notice('音源域名不受支持。')}
  stop()
  return new Promise(resolve=>{
   const queue=[]
   let head=0
   const queued=()=>queue.length-head
   let done=false,buffering=true,command,stopClock,watchdog
   let count=0,underruns=0,maxGap=0,late=0,last=0,lastData=performance.now()
   let gapSum=0,gaps=0,windowMax=0
   const job=current={sending:false,finish,paused:false,pause:value=>{job.paused=value;if(value)end(job);sample()},volume:value=>command?.({type:'volume',volume:value})}
   function sample(state){
    const phase=state||(job.paused?'已暂停':buffering?'缓冲中':'播放中')
    const rate=gaps?Math.round(10000*gaps/gapSum)/10:0
    report({state:phase,key:String(id),quality:quality||'音质未知',kbps,
      buffered:queued()*20,count,late,underruns,maxGap:Math.round(maxGap),
      recentGap:Math.round(windowMax),fps:rate,meanGap:gaps?Math.round(gapSum*10/gaps)/10:0})
    gaps=0;gapSum=0;windowMax=0
   }
   function stats(){
    return '缓冲 '+(queued()*20)+' ms · 断流 '+underruns+' 次 · 超过 35 ms '+late+' 次 · 最长间隔 '+Math.round(maxGap)+' ms'
   }
   function finish(message,state){
    if(current!==job)return
    current=null
    clearInterval(watchdog)
    stopClock?.()
    command?.('stop')
    end(job)
    queue.length=0;head=0
    sample(state||(message?'播放失败':'已停止'))
    options.ended?.(state||(message?'播放失败':'已停止'))
    if(message)notice(message)
    resolve()
   }
   function receive(data){
    if(current!==job)return
    lastData=performance.now()
    if(data==='error'||data?.type==='error')return finish('播放失败 · '+(data?.reason||'音乐工作线程异常')+' · 已发送 '+Math.round(count/50)+' 秒')
    if(data==='done')done=true
    else queue.push(data)
    if(buffering&&(queued()>=PREFILL||done)){
     buffering=false
     if(!queued())return finish('没有收到可播放音频。')
    }
   }
   function tick(){
    if(current!==job)return
    try{
     if(!active())return finish('音乐频道连接中断 · 已发送 '+Math.round(count/50)+' 秒','连接中断')
     if(!count&&options.available&&!options.available())return finish()
     const now=performance.now()
     if(job.paused||buffering)return
     if(!queued()){
      if(done)return finish('歌曲音频发送完毕 · #'+id+' · '+stats(),'已结束')
      end(job);buffering=true;underruns++;sample()
      notice('音源缓冲不足，正在重新缓冲 · '+stats())
      return
     }
     if(job.sending){
      const gap=now-last
      if(gap<9)return
      if(gap>35)late++
      maxGap=Math.max(maxGap,gap)
      gaps++;gapSum+=gap;windowMax=Math.max(windowMax,gap)
     }
     const pkt=queue[head];queue[head++]=undefined
     if(head>=64&&head*2>=queue.length){queue.splice(0,head);head=0}
     send(pkt,MUSIC_CODEC)
     job.sending=true;last=now;count++
     if(!done)command('credit')
     if(count===1){options.first?.();sample();notice('内置播放 · #'+id+' · 音源 '+(quality||'音质未知')+' → Opus Music 立体声 '+kbps+' kbps')}
     else if(count===500||count%3000===0)notice('内置播放 · #'+id+' · '+stats())
    }catch{if(!active())finish('音乐频道连接中断 · 已发送 '+Math.round(count/50)+' 秒','连接中断');else finish('音频发送失败，请检查频道连接与发言权限。')}
   }
   try{
    const settings={kbps,volume:options.volume,root:options.root}
    command=source?producer(source,url,receive,settings):background(url,receive,settings)
    sample()
    stopClock=clock(tick,()=>finish('高精度时钟启动失败或已退出，请检查 FishClock.exe。'))
    watchdog=setInterval(()=>{
     sample()
     if(buffering&&performance.now()-lastData>(count?20000:48000))finish('音源缓冲超时，请检查网络或重新点播。')
    },1000)
   }catch{finish('无法启动音乐工作线程，请检查播放器组件。')}
  })
 }
 return {play,stop,pause:value=>current?.pause(value),volume:value=>current?.volume(value)}
}
