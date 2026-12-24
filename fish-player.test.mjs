import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {existsSync,createReadStream} from 'node:fs'
import {name} from './tsbot-install.mjs'
import {account,session,loadApi} from './fish-account.mjs'
import {musicUrl,decode,localPlayer,musicEncoder,cacheAudio} from './fish-player.mjs'
import Opus from './vendor/opusscript/index.js'
const url='https://m801.music.126.net/song.mp3'
const api={
 login_qr_key:async()=>({body:{data:{unikey:'key'}}}),
 login_qr_create:async()=>({body:{data:{qrimg:'data:image/png;base64,AAAA'}}}),
 login_status:async()=>({body:{data:{profile:{userId:1,nickname:'测试',vipType:11}}}})
}
async function run(codes){
 const messages=[]
 await account({...api,login_qr_check:async()=>({body:{code:codes.shift()},cookie:['MUSIC_U=test; Path=/']})},
   {action:'login'},e=>messages.push(e),async()=>{})
 return messages
}
test('QR waits for confirmation and filters session fields',async()=>{
 const out=await run([801,802,802,803])
 assert.equal(out.length,4)
 assert.equal(out[2].cookie,'MUSIC_U=test')
 assert.match(out[3].message,/黑胶/)
 assert.ok(out.every(e=>!e.message.includes('MUSIC_U')))
 assert.equal(session(['__csrf=abc','Path=/']),'')
})
test('expired QR does not save credentials',async()=>{
 const out=await run([800])
 assert.equal(out.some(e=>e.cookie),false)
 assert.match(out.at(-1).message,/过期/)
})
test('signed links must be on expected HTTPS media domain',()=>{
 assert.equal(musicUrl(url).href,url)
 for(const bad of ['http://music.126.net/a','https://notmusic.126.net/a','https://music.126.net.bad','https://127.0.0.1/a'])assert.throws(()=>musicUrl(bad))
})
test('trial, unavailable and mismatched songs cannot enter the channel',async()=>{
 for(const row of [{freeTrialInfo:{start:0}},{code:403},{id:234}]){
  await account({song_url_v1:async()=>({body:{data:[{id:123,code:200,url,...row}]}})},{action:'play',cookie:'test',id:'123'},result=>assert.ok(!result.url))
 }
})
test('explicit ID resolves exact stream',async()=>{
 await account({song_url_v1:async q=>({body:{data:[{id:q.id,code:200,url}]}})},{action:'play',cookie:'test',id:'123'},result=>assert.equal(result.url,url))
})
async function firstPacket(packets){
 const deadline=performance.now()+5000
 while(!packets.length&&performance.now()<deadline)await new Promise(r=>setImmediate(r))
 assert.ok(packets.length>0)
}
async function* audio(){for(let i=0;i<4;i++)yield Buffer.alloc(3840,5)}
test('live guard blocks audio before connection',async()=>{
 const frames=[]
 await localPlayer(p=>frames.push(p),()=>false,()=>{},audio).play('123',url)
 assert.equal(frames.length,0)
})
test('independent speech does not interrupt the music output or insert music tails',async()=>{
 const frames=[],speech=[]
 const player=localPlayer(p=>frames.push(p.length),()=>true,()=>{},audio)
 const task=player.play('123',url)
 await firstPacket(frames)
 speech.push([1,4],[0,4])
 assert.equal(player.speech,undefined)
 await task
 assert.equal(frames.filter(n=>n>1).length,4)
 assert.equal(frames.filter(n=>n===0).length,1)
 assert.deepEqual(speech,[[1,4],[0,4]])
 assert.equal(frames.at(-1),0)
})
test('stop cancels pending frames',async()=>{
 const frames=[]
 const player=localPlayer(p=>frames.push(p.length),()=>true,()=>{},audio)
 const task=player.play('123',url)
 await firstPacket(frames)
 player.stop();await task
 assert.equal(frames.filter(n=>n>0).length,1)
})
if(process.env.FISH_TEST_PLAYER){
 const root=join(process.env.FISH_TEST_PLAYER,name)
 test('standalone NCM module generates PNG without TSBot server',async()=>{
  const data=await loadApi(root).login_qr_create({key:'demo',qrimg:true})
  assert.match(data.body.data.qrimg,/^data:image\/png;base64,iVBOR/)
  assert.equal(existsSync(join(root,'bin','voice-service.exe')),false)
 })
 test('FFmpeg WAV to Opus round trip via real channel sender',async()=>{
  const decoder=new Opus(48000,2,Opus.Application.AUDIO)
  let count=0,peak=0
  const player=localPlayer(p=>{
   if(!p.length)return
   const raw=decoder.decode(p);count++
   for(let i=0;i<raw.length;i+=2)peak=Math.max(peak,Math.abs(raw.readInt16LE(i)))
  },()=>true,()=>{},(_,signal)=>decode(createReadStream('wake.wav'),join(root,'bin','ffmpeg.exe'),signal))
  await player.play('123',url);decoder.delete()
  assert.ok(count>2&&peak>50)
 })
}

import {OpusDecoder} from 'opus-decoder'
import {Readable} from 'node:stream'

function stereo(samples){
 const data=Buffer.alloc(samples*4)
 for(let n=0;n<samples;n++){
  data.writeInt16LE(Math.round(16000*Math.sin(2*Math.PI*500*n/48000)),4*n)
  data.writeInt16LE(Math.round(16000*Math.sin(2*Math.PI*1000*n/48000)),4*n+2)
 }
 return data
}
function energy(buffer,freq){
 const sums=[0,Math.PI/2].map(ph=>buffer.reduce((s,x,i)=>s+x*Math.cos(2*Math.PI*freq*i/48000+ph),0))
 return Math.hypot(...sums)/480
}
test('fixed rate holds across 3000 frames with silence, stereo tones and transients',()=>{
 const e=musicEncoder(),tone=stereo(960),silence=Buffer.alloc(3840),noise=Buffer.alloc(3840)
 let seed=7
 try{
  for(let i=0;i<3000;i++){
   if(i%5===0)for(let j=0;j<3840;j++)noise[j]=(seed=Math.imul(seed,1664525)+1013904223>>>0)>>>24
   const p=e.encode(i%5===0?noise:i%5===1?silence:tone,960)
   assert.equal(p.length,320)
  }
 }finally{e.delete()}
})
test('music packets and tail exclusively use codec 5',async()=>{
 const sent=[],events=[]
 const player=localPlayer((p,c)=>sent.push([p.length,c]),()=>true,m=>events.push(m),audio)
 const playing=player.play('123',url,'极高 320 kbps')
 await firstPacket(sent)
 await playing
 assert.deepEqual(sent,[[320,5],[320,5],[320,5],[320,5],[0,5]])
 assert.match(events[0],/极高 320 kbps.*Opus Music.*128 kbps/)
})
test('incomplete CDN download is retried before any audio is released',async()=>{
 let attempts=0
 const chunks=await cacheAudio(url,new AbortController().signal,{request:async()=>{
  attempts++
  return new Response(attempts===1?Buffer.from('abc'):Buffer.from('abcdef'),{headers:{'content-length':'6'}})
 }})
 assert.equal(attempts,2)
 assert.equal(Buffer.concat(chunks).toString(),'abcdef')
})
test('cache limits, persistent incomplete data and cancellation reject',async()=>{
 const opts={attempts:2,limit:4,request:async()=>new Response(Buffer.from('abcde'))}
 await assert.rejects(cacheAudio(url,new AbortController().signal,opts),/完整下载失败/)
 const c=new AbortController();c.abort()
 await assert.rejects(cacheAudio(url,c.signal,opts),{name:'AbortError'})
})
test('permission rejection is not retried, temporary HTTP errors are retried with safe diagnostics',async()=>{
 let calls=0
 await assert.rejects(cacheAudio(url,new AbortController().signal,{request:async()=>{calls++;return new Response('',{status:403})}}),/1 次尝试 · HTTP 403/)
 assert.equal(calls,1);calls=0
 await assert.rejects(cacheAudio(url,new AbortController().signal,{request:async()=>{calls++;return new Response('',{status:503})}}),/3 次尝试 · HTTP 503/)
 assert.equal(calls,3)
})
if(process.env.FISH_TEST_PLAYER)test('FFmpeg preserves both channels through independent Opus decode and pads final partial frame',async()=>{
 const pcm=stereo(960*12+177)
 const header=wavHeader(pcm)
 const exe=join(process.env.FISH_TEST_PLAYER,name,'bin','ffmpeg.exe')
 const d=new OpusDecoder({channels:2}),received=[]
 await d.ready
 try{
  const player=localPlayer(p=>{if(p.length)received.push(d.decodeFrame(p))},()=>true,()=>{},
    (_,signal)=>decode(Readable.from([header,pcm.subarray(0,4095),pcm.subarray(4095)]),exe,signal))
  await player.play('123',url)
  assert.equal(received.length,13)
  for(const frame of received.slice(3,11)){
   assert.equal(frame.samplesDecoded,960)
   const [l,r]=frame.channelData
   assert.ok(energy(l,500)>.15&&energy(l,1000)<.01)
   assert.ok(energy(r,1000)>.15&&energy(r,500)<.01)
  }
 }finally{d.free()}
})

function wavHeader(pcm){
 const header=Buffer.alloc(44)
 header.write('RIFF');header.writeUInt32LE(pcm.length+36,4);header.write('WAVEfmt ',8)
 header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22)
 header.writeUInt32LE(48000,24);header.writeUInt32LE(192000,28);header.writeUInt16LE(4,32)
 header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40)
 return header
}

import {Worker} from 'node:worker_threads'
import {dirname} from 'node:path'

test('high resolution pacing absorbs a 360ms supply gap', {timeout:10000},async()=>{
 const times=[],messages=[]
 async function* burst(){
  for(let i=0;i<110;i++){
   if(i===80)await new Promise(resolve=>setTimeout(resolve,360))
   yield Buffer.alloc(3840)
  }
 }
 const player=localPlayer(p=>{if(p.length)times.push(performance.now())},()=>true,s=>messages.push(s),burst)
 await player.play('123',url)
 assert.equal(times.length,110)
 assert.ok(Math.abs(times.at(-1)-times[0]-2180)<180)
 assert.match(messages.at(-1),/断流 0 次/)
})
test('cancel while buffering never sends late frames',async()=>{
 let release
 async function* paused(){
  yield Buffer.alloc(3840)
  await new Promise(r=>{release=r})
  yield Buffer.alloc(3840)
 }
 const sent=[]
 const player=localPlayer(p=>sent.push(p),()=>true,()=>{},paused)
 const playing=player.play('123',url)
 await new Promise(r=>setImmediate(r))
 player.stop();release()
 await playing
 await new Promise(r=>setTimeout(r,70))
 assert.equal(sent.length,0)
})
test('empty queue re-buffers before resuming, with one tail per stream',{timeout:10000},async()=>{
 const packets=[],messages=[]
 let release
 async function* delayed(){
  for(let i=0;i<60;i++)yield Buffer.alloc(3840)
  await new Promise(resolve=>{release=resolve})
  for(let i=0;i<3;i++)yield Buffer.alloc(3840)
 }
 const player=localPlayer(p=>packets.push(p.length),()=>true,s=>{
  messages.push(s)
  if(s.includes('重新缓冲'))release()
 },delayed)
 await player.play('123',url)
 assert.equal(packets.filter(n=>n>0).length,63)
 assert.equal(packets.filter(n=>!n).length,2)
 assert.match(messages.at(-1),/断流 1 次/)
})
if(process.env.FISH_TEST_PLAYER)test('real worker and FFmpeg cap the queue at 150 packets, then resume on credits',{timeout:12000},async t=>{
 const pcm=stereo(960*180),header=wavHeader(pcm)
 const script="import {workerData} from 'node:worker_threads';globalThis.fetch=async()=>new Response(workerData.wav);await import(workerData.module)"
 const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(script)),{
  env:{...process.env,LOCALAPPDATA:dirname(dirname(process.env.FISH_TEST_PLAYER))},
  workerData:{type:'fish-audio',url,module:new URL('./fish-player.mjs',import.meta.url).href,wav:Buffer.concat([header,pcm])}
 })
 t.after(()=>worker.terminate())
 let n=0
 await new Promise((resolve,reject)=>{
  worker.once('error',reject)
  worker.on('message',data=>{
   if(data==='done')return resolve()
   if(data.length!==320)return reject(Error('invalid packet'))
   if(++n===150)setTimeout(()=>{
    if(n!==150)return reject(Error('queue exceeded'))
    for(let i=0;i<30;i++)worker.postMessage('credit')
   },100)
  })
 })
 assert.equal(n,180)
})

import {preset,gain} from './fish-quality.mjs'
test('five stereo CBR profiles stay below the TS packet limit',()=>{
 const tone=stereo(960),silence=Buffer.alloc(3840)
 for(const rate of [64,96,128,160,192]){
  const encoder=musicEncoder(rate)
  try{
   for(let i=0;i<1000;i++){
    const p=encoder.encode(i%7?tone:silence,960)
    assert.equal(p.length,rate*2.5)
    assert.ok(p.length<=484)
   }
  }finally{encoder.delete()}
 }
})
test('invalid settings keep safe defaults and explicit mute is preserved',()=>{
 assert.equal(preset(200).kbps,128)
 assert.equal(gain(null),0.45)
 assert.equal(gain(-1),0.45)
 assert.equal(gain(0),0)
 assert.equal(gain(100),1)
})
test('telemetry reports current output, buffer, rate and completion without signed media URL',async()=>{
 const reports=[],sizes=[]
 async function* queue(){for(let i=0;i<80;i++)yield stereo(960)}
 const player=localPlayer(p=>sizes.push(p.length),()=>true,()=>{},queue,e=>reports.push(e))
 await player.play('123',url,'标准 128 kbps',{kbps:96})
 assert.ok(sizes.slice(0,-1).every(n=>n===240))
 assert.equal(reports[0].state,'缓冲中')
 assert.ok(reports.some(r=>r.buffered>0&&r.buffered<=3000&&r.kbps===96&&r.quality==='标准 128 kbps'))
 assert.ok(reports.some(r=>r.fps>40&&r.fps<60&&r.meanGap>16&&r.meanGap<25))
 assert.equal(reports.at(-1).count,80)
 assert.equal(reports.at(-1).state,'已结束')
 assert.equal(reports.at(-1).buffered,0)
 assert.ok(!JSON.stringify(reports).includes(url))
})
test('adjusting volume affects only newly encoded stereo audio',async()=>{
 let resume
 const barrier=new Promise(r=>{resume=r})
 async function* tracks(){
  for(let i=0;i<60;i++)yield stereo(960)
  await barrier
  for(let i=0;i<10;i++)yield stereo(960)
 }
 const d=new OpusDecoder({channels:2}),peaks=[]
 await d.ready
 try{
  const player=localPlayer(p=>{
   if(!p.length)return
   if(peaks.length===0){player.volume(0);resume()}
   peaks.push(Math.max(...d.decodeFrame(p).channelData[0]))
  },()=>true,()=>{},tracks)
  await player.play('123',url)
  assert.equal(peaks.length,70)
  assert.ok(peaks[55]>.1)
  assert.ok(peaks[69]<.01)
 }finally{d.free()}
})

import {applyVolume,drainChunks} from './fish-player.mjs'
test('applyVolume fast paths match exact stereo scaling and ramp transitions',()=>{
 const a=Buffer.alloc(3840),b=Buffer.alloc(3840)
 for(let i=0;i<1920;i++){
  const v=((i*97)%65535)-32768
  a.writeInt16LE(v,i*2);b.writeInt16LE(v,i*2)
 }
 applyVolume(a,1,1)
 assert.deepEqual(a,b)
 applyVolume(a,0.45,0.45)
 for(let i=0;i<1920;i++)assert.equal(a.readInt16LE(i*2),Math.round(b.readInt16LE(i*2)*0.45))
 // Unaligned slice fallback
 const unaligned=Buffer.alloc(3841)
 b.copy(unaligned,1)
 const view=unaligned.subarray(1)
 applyVolume(view,0.45,0.45)
 assert.deepEqual(view,a)
})
test('drainChunks releases references progressively as chunks are consumed',()=>{
 const chunks=[Buffer.alloc(1024,1),Buffer.alloc(1024,2),Buffer.alloc(1024,3)]
 const gen=drainChunks(chunks)
 const first=gen.next().value
 assert.equal(first.length,1024)
 assert.equal(chunks[0],null)
 assert.notEqual(chunks[1],null)
 const rest=[...gen]
 assert.equal(rest.length,2)
 assert.equal(chunks.length,0)
})
