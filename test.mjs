import test from 'node:test'
import assert from 'node:assert/strict'
import {Gate,eligible} from './core.mjs'

import {Segments} from './voice.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
for(const [s,cmd] of Object.entries({
 '播放晴天':'!w 晴天','下一首放周杰伦的晴天':'!wn 周杰伦 晴天','插播一首稻香':'!wn 稻香',
 '在B站搜路人女主OP':'!b 路人女主OP','下一首放B站的星际拓荒OST':'!bn 星际拓荒OST',
 '随机漫游':'!fm','这首不好听，换一首':'!x','上一首':'!s','暂停一下':'!stop','继续播放':'!go',
 '现在放的是什么歌':'!now','单曲循环':'!mode 单曲循环','顺序播放':'!mode 顺序播放',
 '列表循环':'!mode 循环播放','随机播放':'!mode 随机播放','随机循环':'!mode 随机循环',
 '清空列表':undefined,'把电脑关机':undefined,'播放晴天\n!clear':undefined,'不要放晴天':undefined
}))test(s,()=>assert.equal(new Gate().hear('u','大肥鱼，'+s).command,cmd))
test('唤醒词必须在句首',()=>assert.deepEqual(new Gate().hear('a','我说大肥鱼切歌'),{}))
test('独立用户和超时',()=>{
 const g=new Gate()
 assert.ok(g.hear('a','大肥鱼',1).waiting)
 assert.deepEqual(g.hear('b','切歌',110),{})
 assert.equal(g.hear('a','切歌',120).command,'!x')
 g.hear('b','大肥鱼',200)
 assert.equal(g.hear('b','切歌',15199).command,'!x')
 g.hear('b','大肥鱼',20000)
 assert.deepEqual(g.hear('b','切歌',35000),{})
})
test('冷却、重复与跨用户限速',()=>{
 const g=new Gate()
 assert.ok(g.permit('a','!x',0));assert.ok(!g.permit('a','!s',3000));assert.ok(!g.permit('b','!x',4000))
 assert.ok(g.permit('b','!x',9000));assert.ok(!g.permit('a','!s',9010))
})
test('频道与私语隔离',()=>{
 const allow=(peer,whisper=false,channel=1n,id=2)=>eligible({clientID:id,whisper},1,peer,'m',channel,1n)
 assert.ok(allow({uid:'a'}))
 for(const args of [[{uid:'m'}],[{uid:'a'},true],[{uid:'a'},false,2n],[{uid:'a'},false,1n,1],[{uid:'b',name:'超级歌姬'}],[null]])assert.ok(!allow(...args))
})
test('别名限制',()=>{
 for(const cmd of ['!gd https://music.163.com/playlist?id=1','!zj https://music.163.com/album?id=2','!scj https://www.bilibili.com/list/1']){
  assert.equal(new Gate({我的歌单:cmd}).hear('a','大肥鱼播放我的歌单').command,cmd)
 }
 assert.deepEqual(new Gate({恶意:'!clear'}).hear('a','大肥鱼打开恶意'),{})
})
test('仅保留主题标签',()=>{assert.deepEqual(new Gate().hear('a','大肥鱼推荐适合下雨听的歌顺便启动程序').topic,['下雨'])})
test('乱序、重复包、序号回绕、丢失结束帧',async()=>{
 const out=[],s=new Segments((id,frames)=>out.push([id,...frames.flatMap(x=>[...x])]))
 for(const seq of [0,65535,1,2,1,3])s.feed('a',{seq,data:Uint8Array.of(seq)})
 await new Promise(r=>setTimeout(r,600))
 assert.deepEqual(out,[['a',255,0,1,2,3]])
})
for(const scenario of ['live-wake','dry-wake','live-reader','dry-reader','live-embedded','live-spoken','live-both','dry-embedded','dry','live','list','probe','dry-qa','live-qa','live-chat','live-song','live-receipt','live-plain','live-pin','live-failed','live-choice','dry-chat','live-multi','dry-ipc'])test('模拟完整进程 '+scenario,async t=>{
 const [mode,qa]=scenario.split('-')
 const embedded=['embedded','spoken','both'].includes(qa)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fish-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 for(const name of ['main.mjs','wake-word.mjs','recovery.mjs','playlist-pick.mjs','music-link.mjs','playback-feedback.mjs','local-music.mjs','music-sources.mjs','tts.mjs','read-aloud.mjs','queue-request.mjs','fish-player.mjs','fish-quality.mjs','tsbot-install.mjs','music-cache.mjs','music-panel.mjs','song-prefs.mjs','receipts.mjs','music-context.mjs','music-plan.mjs','catalog.mjs','activity.mjs','services.mjs','events.mjs','queue.mjs','reader.mjs','render.mjs','public-web.mjs','research.mjs','decision.mjs','persona.mjs','versions.mjs','answers.mjs','channel-audio.mjs','chime.mjs','wake.json','original.mjs','correction.mjs','cloud.mjs','core.mjs','voice.mjs','members.mjs','phonetic.mjs','han.txt','aliases.json'])fs.copyFileSync(name,path.join(dir,name))
 fs.cpSync('vendor',path.join(dir,'vendor'),{recursive:true})
 const put=(n,body)=>{let f=path.join(dir,n);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body)}
 put('model/tokens.txt','');put('model/model.int8.onnx','')
 put('ds-worker.mjs',"import {parentPort as p} from 'node:worker_threads';p.on('message',j=>p.postMessage(j.command?{wav:new Uint8Array(100)}:{awake:true}));p.postMessage({ready:true})")
 put('cloud.mjs', "export async function transcribe(){console.log('MOCK_UPLOAD');return '"+(qa?'海水为什么是咸的':'切歌')+"'}")
 if(qa)put('mock.mjs',[
  "import fs from 'node:fs'",
  "const pcm=Buffer.alloc(17280);for(let i=0;i<8640;i++)pcm.writeInt16LE(Math.round(7000*Math.sin(i*0.15)),i*2)",
  "globalThis.fetch=async url=>url.endsWith('/tts')?new Response(pcm):Response.json({choices:[{message:{content:'海水里有盐。'}}]})"
 ].join('\n'))
 const lib='node_modules/@honeybbq/teamspeak/'
 put(lib+'package.json',JSON.stringify({type:'module',exports:{'.':'./mock.js','./client':'./mock.js'}}))
 put(lib+'mock.js',[
 "import {EventEmitter} from 'node:events'",
 "export const generateIdentity=()=>({export:()=> 'mock'}), parseIdentity=generateIdentity, defaultClientShouldRetry=()=>false, ErrorCode={}, sendChannelMessage=(c,s)=>console.log('SENT '+s),moveClient=(c,id,n)=>c.channelID=n",
 "export class Client extends EventEmitter{channelID=1n;constructor(i,s,n){super();this.name=n;this.clientID=n==='DeepSpeak·音乐'?2:1}view={children:p=>p?[]:[{id:2n,name:'音乐厅'}],clientsIn:()=>[{id:3,uid:'m',nickname:'超级歌姬'},{id:4,uid:'u',nickname:'朋友'}]};",
 "sendVoice(p,c){if(c===5){if(this.clientID!==2)throw Error('music used speech client');console.log('MUSIC_FRAME')}else{if(this.clientID!==1)throw Error('speech used music client');console.log(p.length?'CHIME_FRAME':'CHIME_END')}} connect(){setTimeout(()=>{for(const clientID of [3,4])for(let seq=0;seq<=10;seq++)this.emit('voiceData',{clientID,seq,codec:4,data:new Uint8Array(seq===10?0:20)})},100);setTimeout(()=>{for(let seq=0;seq<=10;seq++)this.emit('voiceData',{clientID:4,seq,codec:4,data:new Uint8Array(seq===10?0:20)})},350)}disconnect(){} }"
 ].join('\n'))
 if(qa==='reader'){
  const f=lib+'mock.js'
  const script=fs.readFileSync(path.join(dir,f),'utf8')
  const connect="connect(){setTimeout(()=>{for(const message of ['!voice 2','第一句','@某人 过滤','第二句','!w 跳过','https://example.com'])this.emit('textMessage',{invokerID:4,invokerUID:'u',targetMode:2,message})},150)}"
  put(f,script.replace(/connect\(\)\{.*?\}disconnect/,connect+'disconnect'))
  put('mock.mjs',fs.readFileSync(path.join(dir,'mock.mjs'),'utf8').replace('async url=>','async (url,opt)=>{const b=JSON.parse(opt.body);if(b.voice_id!=="tide"||b.text!=="第一句，第二句")throw Error("wrong TTS");return ')+'}')
 }
 if(qa==='chat'||qa==='multi'){
  const f=lib+'mock.js'
  const script=fs.readFileSync(path.join(dir,f),'utf8')
  const connect=qa==='chat'?
   "connect(){setTimeout(()=>{for(const message of ['聊聊天','@大肥鱼 海水为什么是咸的'])this.emit('textMessage',{invokerID:4,invokerUID:'u',targetMode:2,message})},100)}":
   "connect(){for(const ms of [100,380])setTimeout(()=>{for(const clientID of [4,5])for(let seq=0;seq<=10;seq++)this.emit('voiceData',{clientID,seq,codec:4,data:new Uint8Array(seq===10?0:20)})},ms)}"
  put(f,script.replace(/connect\(\)\{.*?\}disconnect/,connect+'disconnect').replace("{id:3,uid:'m',nickname:'超级歌姬'}","{id:5,uid:'u2',nickname:'朋友2'}"))
 }
 if(embedded||qa==='pin'||qa==='plain'||qa==='receipt'||qa==='song'||qa==='failed'){
  const f=lib+'mock.js'
  let script=fs.readFileSync(path.join(dir,f),'utf8')
  const connect="connect(){setTimeout(()=>{for(const message of ['@大肥鱼 播放赤黑断龙','@大肥鱼 刚才那一首歌是谁唱的'])this.emit('textMessage',{invokerID:4,invokerUID:'u',targetMode:2,message})},100)}"
  script=script.replace(/connect\(\)\{.*?\}disconnect/,connect+'disconnect')
  if(embedded){
   script=script.replace(",'@大肥鱼 刚才那一首歌是谁唱的'",'')
   if(qa==='spoken'){
    script=fs.readFileSync(path.join(dir,f),'utf8')
    put('cloud.mjs',"export async function transcribe(){return '播放赤黑断龙'}")
   }
   if(qa!=='both')script=script.replace("{id:3,uid:'m',nickname:'超级歌姬'},",'')
   put('fish-player.mjs',"export function localPlayer(send){return {stop(){},async play(id,url,q,opts){if(opts.available()){send(Buffer.of(1),5);console.log('LOCAL_FRAME '+id);opts.first()}}}}")
  }
  if(qa==='pin')script=script.replace('刚才那一首歌是谁唱的','以后这首歌都放这个版本')
  if(qa==='plain')script=script.replace(" console.log('SENT '+s)".trim(),"(console.log('SENT '+s),s.startsWith('!w')&&c.emit('textMessage',{invokerID:3,invokerUID:'m',targetMode:2,message:'♪ 正在播放: 赤黑断龙 - 薄彩生 [影之刃零原声曲辑]'}))")
  if(qa==='receipt')script=script.replace("console.log('SENT '+s)","(console.log('SENT '+s),s.startsWith('!w')&&c.emit('textMessage',{invokerID:3,invokerUID:'m',targetMode:2,message:'正在播放：'+s.slice(3)}))")
  if(qa==='failed')script=script.replace("console.log('SENT '+s)","s.startsWith('!w')?Promise.reject(Error('mock')):console.log('SENT '+s)")
  put(f,script)
  put('original.mjs',fs.readFileSync(path.join(dir,'original.mjs'),'utf8').replace('export function createPicker(', 'export function createPicker(){return async r=>{r.selection={goal:{title:"赤黑断龙"},track:{id:"3455173809",title:"赤黑断龙",artists:["薄彩生"]}};return "!w https://music.163.com/song?id=3455173809"}};function realPicker('))
 }
 if(qa==='choice'){
  const f=lib+'mock.js'
  const connect="connect(){setTimeout(()=>{for(const message of ['@大肥鱼 播放归途','@大肥鱼 第二首'])this.emit('textMessage',{invokerID:4,invokerUID:'u',targetMode:2,message})},100)}"
  put(f,fs.readFileSync(path.join(dir,f),'utf8').replace(/connect\(\)\{.*?\}disconnect/,connect+'disconnect'))
  put('mock.mjs',[
   "const songs=['南风','北海'].map((name,i)=>({id:100+i,name:'归途',ar:[{name}]}))",
   "globalThis.fetch=async (url,opt)=>{",
   " if(url.includes('music.163.com'))return Response.json({code:200,result:{songs}})",
   " if(url.endsWith('/search'))return Response.json({results:[]})",
   " const body=JSON.parse(opt.body)",
   " const content=body.response_format?JSON.stringify({title:'归途',artist:'',ambiguous:true}):'好'",
   " return Response.json({choices:[{message:{content}}]})}"
  ].join('\n'))
 }
 const p=spawn(process.execPath,[...(qa?['--import','./mock.mjs']:[]),'main.mjs',mode,...(embedded||qa==='ipc'||qa==='reader'||qa==='pin'?['--ipc']:[])],{cwd:dir,env:{...process.env,LOCALAPPDATA:dir},timeout:6500})
 let out=''
 let ack=false
 p.stdout.setEncoding('utf8').on('data',s=>{out+=s;if(qa==='wake'){if(mode==='live'?out.includes('SENT DeepSpeak 已就绪'):out.includes('等待「小助手」'))p.stdin.end();return}
  if(qa==='reader'){
   if(out.includes('CHIME_END')||out.includes('"state":"end"'))p.stdin.end()
   return
  }if(embedded){
   const row=out.split('\n').slice(0,-1).find(line=>line.includes('"type":"resolve_audio"'))
   if(row&&!ack){
    ack=true
    const request=JSON.parse(row)
    p.stdin.write(JSON.stringify({v:1,type:'local_song',action:'reply',id:request.item,url:'https://m801.music.126.net/test',key:request.key})+'\n')
   }
   if(out.includes('"state":"正在播放"')||out.includes('"state":"试运行"')||out.includes('SENT !w '))p.stdin.end()
   return
  }if(qa==='pin'){
  const line=out.split('\n').slice(0,-1).find(x=>x.includes('"type":"song_edit"'))
  if(line&&!ack){
   ack=true
   const e=JSON.parse(line)
   p.stdin.write(JSON.stringify({v:1,type:'song_sync',key:e.key,ok:true,items:[e.rule]})+'\n')
  }
  if(out.includes('SENT 【DeepSpeak】'))p.stdin.end()
  return
 }if(qa==='choice'){if(out.includes('SENT !w '))p.stdin.end();return}if(qa==='plain'||qa==='receipt'||qa==='song'||qa==='failed'){if(out.includes('SENT 【DeepSpeak】'))p.stdin.end();return}if(qa==='ipc'){if(out.includes('"state":"end"'))p.stdin.end();return}if(qa==='multi'){if(out.split('CHIME_END').length===3)p.stdin.end();return}if(qa==='chat'){if(out.includes('文字预览 ·')||out.includes('SENT '))p.stdin.end();return}if(out.includes('· !x')||out.includes('SENT')||(qa&&/CHIME_END|PCM_END/.test(out))||(mode==='probe'&&out.split('本地检测').length===3))p.stdin.end()})
 p.stderr.on('data',s=>out+=s);p.stdin.on('error',()=>{})
 p.stdin.write(JSON.stringify({key:'mock',server:'mock',channel:'2',chime:!qa,internalPlayer:embedded,...(qa==='wake'?{wakeWord:'小助手',wakeNotice:true}:{}),...(qa==='reader'?{qa:false,chat:false,reader:{enabled:true,items:[{uid:'u',enabled:true}]}}:{})})+'\n')
 const exit=await new Promise(r=>p.on('close',r))
 assert.equal(exit,0,out)
 if(qa==='wake'){assert.match(out,/唤醒词「小助手」/);assert.equal((out.match(/SENT DeepSpeak 已就绪/g)||[]).length,mode==='live'?1:0);return}
 if(qa==='reader'){
  assert.match(out,/"type":"reader_voice".*"text":"tide"/,out)
  assert.doesNotMatch(out,/第一句|第二句|SENT |"kind":"chat"/)
  if(mode==='live'){assert.match(out,/CHIME_FRAME/);assert.doesNotMatch(out,/reader_audio/)}
  else{assert.match(out,/reader_audio/);assert.doesNotMatch(out,/CHIME_FRAME/)}
  return
 }
 if(embedded){
  assert.doesNotMatch(out,/SENT !|m801\.music/,out)
  assert.equal(ack,mode==='live',out)
  if(mode==='live'){
   assert.equal(out.split('LOCAL_FRAME 3455173809').length,2,out)
   assert.match(out,/MUSIC_FRAME/,out)
   assert.match(out,/"type":"playback".*赤黑断龙/,out)
  }else assert.doesNotMatch(out,/LOCAL_FRAME/)
  return
 }
 if(qa==='choice'){
  assert.match(out,/SENT 【DeepSpeak】.*南风.*北海[\s\S]*SENT !w https:.*id=101/,out)
  assert.equal(out.split('SENT !w ').length,2,out);return
 }
 if(qa==='pin'){
  assert.ok(ack,out);assert.match(out,/SENT 【DeepSpeak】.*已记住.*赤黑断龙/,out)
  assert.equal(out.split('SENT !w ').length,2);return
 }
 if(qa==='plain'||qa==='receipt'||qa==='song'||qa==='failed'){
  assert.match(out,(qa==='plain'||qa==='receipt')?/SENT 【DeepSpeak】.*正在播放.*薄彩生.*赤黑断龙/:qa==='song'?/SENT 【DeepSpeak】.*已提交.*薄彩生.*赤黑断龙/:/SENT 【DeepSpeak】.*没有可核对/,out)
  return
 }
 if(qa==='ipc'){
  const frames=out.split(/\r?\n/).filter(s=>s.startsWith('{')).map(s=>JSON.parse(s))
  assert.ok(frames.every(e=>e.v===1))
  for(const state of ['joined','ready','wake','heard'])assert.ok(frames.some(e=>e.type==='state'&&e.state===state),out)
  assert.ok(frames.some(e=>e.type==='task'&&e.state==='voice'))
  assert.ok(frames.some(e=>e.type==='api_end'&&e.kind==='chat'&&e.id===1))
  assert.ok(frames.some(e=>e.type==='peers'&&e.items[0]?.uid==='u'))
  assert.deepEqual(frames.filter(e=>e.type==='audio').map(e=>e.state),['start','chunk','end'])
  return
 }
 if(qa==='chat'){
  assert.match(out,/【DeepSpeak】@朋友 海水里有盐。/)
  assert.equal(out.includes('SENT'),mode==='live')
  assert.doesNotMatch(out,/MOCK_UPLOAD|CHIME_FRAME|PCM_END/)
  return
 }
 if(qa==='multi'){
  assert.equal(out.split('MOCK_UPLOAD').length-1,2,out)
  assert.equal(out.split('CHIME_END').length-1,2,out)
  return
 }
 assert.equal(out.split('MOCK_UPLOAD').length-1,(mode==='list'||mode==='probe')?0:1,out)
 if(qa){
  assert.ok(out.includes('DeepSpeak · 海水里有盐。'),out)
  assert.ok(!out.includes('SENT'))
  assert.equal(out.includes('PCM_END'),mode==='dry')
  assert.equal(out.split('CHIME_FRAME').length-1,mode==='live'?19:0)
  return
 }
 assert.equal(out.includes('SENT !x'),mode==='live',out)
 assert.equal(out.includes('CHIME_FRAME'),mode==='live',out)
 assert.equal(out.includes('LOCAL_WAKE_CHIME'),mode==='dry'||mode==='probe',out)
 assert.ok(out.includes(mode==='probe'?'本地检测':mode==='list'?'CHANNEL 2 音乐厅':mode==='live'?'SENT !x':'试运行 · !x'),out)
})

import {createChime,loadCue} from './chime.mjs'
import {OpusDecoder} from 'opus-decoder'
import {wave} from './cloud.mjs'
test('提示音全部解码后与本机试听一致，音量不削波',async()=>{
 const decoder=new OpusDecoder({sampleRate:16000,channels:1})
 await decoder.ready
 try{
  const result=decoder.decodeFrames(loadCue())
  const samples=result.channelData[0]
  assert.equal(result.errors.length,0)
  assert.equal(samples.length,6080)
  const peak=Math.max(...samples.map(Math.abs))
  assert.ok(peak>.12&&peak<.35)
  assert.deepEqual(wave(samples),fs.readFileSync('wake.wav'))
 }finally{decoder.free()}
})
test('正式点歌单次发 19 帧和结束包，重复检测不叠加',async()=>{
 const packets=[],errors=[]
 const cue=createChime('live',true,s=>errors.push(s))
 const send=(packet,codec)=>packets.push({packet,codec})
 cue(1,()=>true,send);cue(1,()=>true,send);cue(2,()=>true,send)
 await new Promise(r=>setTimeout(r,740))
 assert.equal(packets.length,20)
 assert.ok(packets.slice(0,-1).every(x=>x.codec===4&&x.packet.length>0&&x.packet.length<=484))
 assert.equal(packets.at(-1).packet.length,0)
 assert.deepEqual(errors,[])
})
test('频道变化后停止发声，开关关闭及测试模式不发语音',async()=>{
 const sent=[],logs=[]
 let valid=true
 const call=(mode,on)=>createChime(mode,on,s=>logs.push(s))(1,()=>valid,p=>sent.push(p))
 call('live',false);call('dry',true);call('probe',true);call('probe',false)
 assert.deepEqual(logs,['LOCAL_WAKE_CHIME','LOCAL_WAKE_CHIME'])
 assert.equal(sent.length,0)
 call('live',true);valid=false
 await new Promise(r=>setTimeout(r,90))
 assert.equal(sent.length,1)
})
test('提示音发送失败只记录告警，不中断点歌',()=>{
 const logs=[]
 createChime('live',true,s=>logs.push(s))(1,()=>true,()=>{throw Error('offline')})
 assert.match(logs[0],/点歌仍可用/)
})

import {route,createAnswers} from './answers.mjs'
test('问答与点歌分流，含问句歌名、当前歌曲和关闭问答',()=>{
 for(const phrase of ['请问海水为什么是咸的','明日方舟的海愿是哪张专辑里的？','帮我解释一下光圈','请问怎么播放歌曲','一加一等于几','讲个笑话']){
  assert.equal(route(phrase).question,phrase)
  assert.deepEqual(route(phrase,{},false),{})
 }
 assert.equal(route('这首歌叫什么？').command,'!now')
 assert.equal(route('大肥鱼，下一首放晴天').prefix,'wn')
 assert.equal(route('我要听明日方舟的海月').known.title,'海愿')
 assert.equal(route('播放周杰伦的你好吗').prefix,'w')
 assert.equal(route('暂停').command,'!stop')
 assert.deepEqual(route('清空列表'),{})
})
import {encodeAnswer} from './channel-audio.mjs'
function ttsPcm(){
 const pcm=Buffer.alloc(24000)
 for(let i=0;i<12000;i++)pcm.writeInt16LE(Math.round(4000*Math.sin(i*2*Math.PI*440/24000)),2*i)
 return pcm
}
test('频道回答由 24 kHz PCM 编码，独立解码验证时长、音高和音量',async()=>{
 const {packets}=encodeAnswer(ttsPcm())
 assert.equal(packets.length,26)
 assert.ok(packets.every(p=>p.length===120))
 const decoder=new OpusDecoder({sampleRate:48000,channels:1})
 await decoder.ready
 try{
  const result=decoder.decodeFrames(packets)
  assert.equal(result.errors.length,0)
  const samples=result.channelData[0]
  assert.equal(samples.length,26*960)
  assert.ok(Math.max(...samples)>.25)
  let cycles=0
  for(let i=2400;i<21600;i++)if(samples[i-1]<0&&samples[i]>=0)cycles++
  assert.ok(Math.abs(cycles-176)<=2)
 }finally{decoder.free()}
 assert.throws(()=>encodeAnswer(Buffer.alloc(960)),/静音/)
 assert.throws(()=>encodeAnswer(Buffer.alloc(961)),/长度/)
})
test('重新唤醒会立即停止已经排队的回答，并只发一个结束包',async t=>{
 t.mock.method(globalThis,'fetch',async url=>url.endsWith('/tts')?new Response(ttsPcm()):Response.json({choices:[{message:{content:'测试回答'}}]}))
 const sent=[]
 const bot=createAnswers({key:'mock'},'live',()=>{},frame=>{
  sent.push(frame.length)
  if(frame.length)queueMicrotask(()=>bot.interrupt())
 })
 await bot.speak('为什么')
 await new Promise(resolve=>setTimeout(resolve,65))
 assert.deepEqual(sent,[120,0])
})


