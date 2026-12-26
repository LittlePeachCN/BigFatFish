import test from 'node:test'
import assert from 'node:assert/strict'
import {extractPlaylistSong,directory} from './members.mjs'
import {pickTrackFromPlaylist,fetchPublicPlaylist,clearPublicPlaylistCache,aliasPlaylistId} from './playlist-pick.mjs'
import {createPicker} from './original.mjs'
import {localMusic} from './local-music.mjs'

const sampleTracks=[
 {id:'186016',title:'晴天',artists:['周杰伦'],album:'叶惠美'},
 {id:'1317285056',title:'真夜中のドア〜Stay With Me',artists:['松原みき'],album:'POCKET PARK'},
 {id:'1312356780',title:'VOYAGER〜日付のない墓標〜',artists:['松任谷由実'],album:'VOYAGER'},
 {id:'3322031952',title:'星の在り処',artists:['う〜み'],album:'英雄伝説 空の軌跡 Vocal Version'},
 {id:'3448337966',title:'Flower In A Hurricane',artists:['Justice'],album:'GTAVI'},
 {id:'27955653',title:'不要说话',artists:['陈奕迅'],album:'不想放手'}
]

test('extractPlaylistSong parses natural playlist-song phrases and preserves whole-playlist/random commands',()=>{
 assert.deepEqual(extractPlaylistSong('大肥鱼，帮我播放歌单中的晴天'),{scope:'',query:'晴天'})
 assert.deepEqual(extractPlaylistSong('大肥鱼，帮我播放歌单里的《心之所在》'),{scope:'',query:'心之所在'})
 assert.deepEqual(extractPlaylistSong('大肥鱼，放一下我的歌单里面的Stay With Me'),{scope:'我的',query:'Stay With Me'})
 assert.deepEqual(extractPlaylistSong('大肥鱼，播放阿伟的日系歌单中的没有日期的墓碑'),{scope:'阿伟的日系',query:'没有日期的墓碑'})
 assert.deepEqual(extractPlaylistSong('从阿威的开车歌单里帮我放一首晴天'),{scope:'阿威的开车',query:'晴天'})
 assert.deepEqual(extractPlaylistSong('把歌单里的 Flower In A Hurricane 放一下'),{scope:'',query:'Flower In A Hurricane'})
 assert.deepEqual(extractPlaylistSong('大肥鱼，帮我播放歌单中的《不要说话》'),{scope:'',query:'不要说话'})

 for(const nonMatch of [
  '播放我的歌单',
  '大肥鱼，放一下阿威的歌单',
  '播放一下阿伟的日系歌单',
  '从阿伟的日系歌单里随机放一首',
  '从歌单里随机抽一首',
  '随机播放我的歌单',
  '不要播放歌单中的晴天',
  '别放歌单里的晴天',
  '歌单里有哪些歌',
  '这个歌单里有多少首歌',
  '歌单加载了多少首'
 ]){
  assert.equal(extractPlaylistSong(nonMatch),null,nonMatch)
 }
})

test('directory resolves explicit member playlists and active-first unspecified playlists',async()=>{
 const members=[
  {uid:'aaa',name:'阿伟',aliases:['阿威'],lists:[{name:'开车',id:'123'},{name:'日系',id:'456'}]},
  {uid:'bbb',name:'小李',lists:[{name:'摇滚',id:'789'}]}
 ]
 const book=directory({members})

 const unspecified=await book.resolve('bbb','大肥鱼，帮我播放歌单中的晴天')
 assert.equal(unspecified.preempt,true)
 assert.equal(unspecified.playlistSong.explicit,false)
 assert.equal(unspecified.playlistSong.query,'晴天')
 assert.equal(unspecified.playlistSong.ownerDefault.id,'789')

 const named=await book.resolve('bbb','大肥鱼，帮我播放阿威日系歌单里的心之所在')
 assert.equal(named.preempt,true)
 assert.equal(named.playlistSong.explicit,true)
 assert.equal(named.playlistSong.playlist.id,'456')
 assert.equal(named.playlistSong.query,'心之所在')

 const unboundMine=await book.resolve('stranger','大肥鱼，播放我的歌单里的晴天')
 assert.equal(unboundMine.playlistSong.explicit,false)
 assert.equal(unboundMine.playlistSong.aliasKey,'我的歌单')
})

test('DeepSeek closed-set playlist matching selects exact playlist recording and rejects missing tracks',async()=>{
 let capturedPayload
 const mockDs=async(key,prompt,info)=>{
  capturedPayload=info
  if(info.query.includes('心之所在'))return {index:3,reason:'空之轨迹《心之所在》对应《星の在り処》'}
  if(info.query.includes('不存在'))return {index:-1,reason:'无匹配'}
  return {index:1,reason:'匹配 Stay With Me'}
 }

 const hit=await pickTrackFromPlaylist({
  key:'k',ds:mockDs,query:'心之所在',spoken:'大肥鱼，帮我播放歌单中的心之所在',
  tracks:sampleTracks,listName:'日系'
 })
 assert.equal(hit.track.id,'3322031952')
 assert.equal(capturedPayload.tracks.length,sampleTracks.length)
 assert.match(hit.basis,/歌单内 DS 比对/)

 await assert.rejects(
  pickTrackFromPlaylist({key:'k',ds:mockDs,query:'完全不存在的歌',spoken:'播放歌单中的完全不存在的歌',tracks:sampleTracks,listName:'日系'}),
  /没有找到/
 )
})

test('DeepSeek outage falls back to local exact/phonetic playlist match without failing simple requests',async()=>{
 const failingDs=async()=>{throw Error('DeepSeek 选曲超时')}
 const exact=await pickTrackFromPlaylist({key:'k',ds:failingDs,query:'Stay With Me',tracks:sampleTracks})
 assert.equal(exact.track.id,'1317285056')

 const phonetic=await pickTrackFromPlaylist({key:'k',ds:failingDs,query:'晴添',tracks:sampleTracks})
 assert.equal(phonetic.track.id,'186016')
})

test('fetchPublicPlaylist expands truncated trackIds up to 500 tracks and caches result',async()=>{
 clearPublicPlaylistCache()
 let calls=0
 const fakeFetch=async url=>{
  calls++
  if(url.includes('/api/playlist/detail')){
   return Response.json({
    code:200,
    playlist:{
     id:999,name:'测试大歌单',
     tracks:[{id:101,name:'第一首',ar:[{name:'歌手A'}],al:{name:'专辑A'}}],
     trackIds:[{id:101},{id:102},{id:103}]
    }
   })
  }
  if(url.includes('/api/song/detail')){
   return Response.json({
    code:200,
    songs:[
     {id:102,name:'第二首',ar:[{name:'歌手B'}],al:{name:'专辑B'}},
     {id:103,name:'第三首',ar:[{name:'歌手C'}],al:{name:'专辑C'}}
    ]
   })
  }
  throw Error('unexpected url '+url)
 }
 const first=await fetchPublicPlaylist('999',fakeFetch)
 assert.equal(first.name,'测试大歌单')
 assert.deepEqual(first.tracks.map(t=>t.id),['101','102','103'])
 assert.equal(calls,2)

 const second=await fetchPublicPlaylist('999',fakeFetch)
 assert.equal(second.tracks.length,3)
 assert.equal(calls,2)
 assert.deepEqual(aliasPlaylistId({我的歌单:'!gd https://music.163.com/playlist?id=999'},'我的歌单'),{id:'999',name:'我的歌单'})
})

test('end-to-end: playlist overwrites old queue, and playlistSong DS match preempts playback & deduplicates queue',async()=>{
 let currentPlaying=null,currentOpts=null
 const events=[],startedIds=[]
 const lm=localMusic({
  emit:(type,d)=>events.push({type,...d}),
  player:{
   async play(id,url,q,opts){currentPlaying=id;currentOpts=opts;opts.first()},
   stop(){const o=currentOpts;currentOpts=null;o?.ended('已停止')},
   pause(){}
  },
  started:item=>startedIds.push(item.id),
  changed:()=>{}
 })

 // 1. Start old song 9001 and queue old song 9002 in loop mode
 const pOld=lm.run('!w https://music.163.com/song?id=9001',{key:'k-old1',uid:'u',selection:{track:{id:'9001',title:'旧歌1',artists:[]}}},()=>true)
 lm.reply({key:events.at(-1).key,id:'9001',url:'https://m1.music.126.net/9001.mp3'})
 await pOld
 await lm.run('!w https://music.163.com/song?id=9002',{key:'k-old2',uid:'u',selection:{track:{id:'9002',title:'旧歌2',artists:[]}}},()=>true)
 await lm.run('!mode 循环播放',{},()=>true)
 assert.equal(currentPlaying,'9001')
 assert.deepEqual(lm.snapshot().queueTitles,['旧歌2'])

 // 2. Load new playlist -> must overwrite 9001 & 9002 completely and immediately start 186016
 const pList=lm.run('!gd https://music.163.com/playlist?id=555',{key:'pl-555',uid:'u',playlist:{id:'555',name:'精选歌单'}},()=>true)
 lm.playlistReply({key:'pl-555',tracks:JSON.stringify(sampleTracks)})
 assert.match(await pList,/已覆盖播放列表/)
 assert.equal(events.at(-1).item,'186016')
 lm.reply({key:events.at(-1).key,id:'186016',url:'https://m1.music.126.net/186016.mp3'})
 assert.equal(currentPlaying,'186016')
 assert.deepEqual(lm.snapshot().queueTitles,sampleTracks.slice(1).map(t=>t.title))

 // 3. User says "大肥鱼，帮我播放歌单中的没有日期的墓碑" -> DS matches 1312356780 from active playlist & preempts immediately
 const book=directory({members:[]})
 const req=await book.resolve('u','大肥鱼，帮我播放歌单中的没有日期的墓碑')
 req.loadPlaylist=async()=>({id:lm.currentPlaylist().id,name:lm.currentPlaylist().name,tracks:lm.currentPlaylist().tracks,source:'当前播放歌单'})
 const picker=createPicker({key:'mock'},()=>{},{
  think:async(k,p,info)=>{
   const idx=info.tracks.findIndex(r=>r[1].includes('VOYAGER'))
   return {index:idx,reason:'中文译名匹配 VOYAGER〜日付のない墓標〜'}
  },
  search:assert.fail
 })
 const cmd=await picker(req,()=>true)
 assert.equal(cmd,'!wn https://music.163.com/song?id=1312356780')
 assert.equal(req.preempt,true)

 const pPreempt=lm.run(cmd,{cmd,key:'preempt-1',uid:'u',selection:req.selection,preempt:req.preempt},()=>true)
 lm.reply({key:events.at(-1).key,id:'1312356780',url:'https://m1.music.126.net/1312356780.mp3'})
 assert.match(await pPreempt,/已抢先播放/)
 assert.equal(currentPlaying,'1312356780')

 // 1312356780 was deduplicated from pending queue; interrupted 186016 was recycled at end (loop mode) and recorded in history
 const remaining=lm.snapshot().queueTitles
 assert.equal(remaining.includes('VOYAGER〜日付のない墓標〜'),false)
 assert.deepEqual(remaining,['真夜中のドア〜Stay With Me','星の在り処','Flower In A Hurricane','不要说话','晴天'])

 lm.stop()
})

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'

test('full main.mjs IPC process: @大肥鱼 loads playlist overwriting queue, then plays song in playlist via DS preemptively',{timeout:15000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fish-beta4-'))
 for(const name of ['main.mjs','wake-word.mjs','recovery.mjs','playlist-pick.mjs','music-link.mjs','playback-feedback.mjs','local-music.mjs','music-sources.mjs','tts.mjs','read-aloud.mjs','queue-request.mjs','fish-player.mjs','fish-quality.mjs','tsbot-install.mjs','music-cache.mjs','music-panel.mjs','song-prefs.mjs','receipts.mjs','music-context.mjs','music-plan.mjs','catalog.mjs','activity.mjs','services.mjs','events.mjs','queue.mjs','reader.mjs','public-web.mjs','research.mjs','decision.mjs','persona.mjs','versions.mjs','answers.mjs','channel-audio.mjs','chime.mjs','wake.json','original.mjs','correction.mjs','cloud.mjs','core.mjs','voice.mjs','members.mjs','phonetic.mjs','han.txt','aliases.json'])fs.copyFileSync(name,path.join(dir,name))
 fs.cpSync('vendor',path.join(dir,'vendor'),{recursive:true})
 const put=(n,body)=>{const f=path.join(dir,n);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body)}
 put('model/tokens.txt','');put('model/model.int8.onnx','')
 put('fish-player.mjs',"export function localPlayer(send){return {stop(){},pause(){},volume(){},async play(id,url,q,opts){if(opts.available()){send(Buffer.of(1),5);opts.first();await new Promise(()=>{})}}}}");
 put('ds-worker.mjs',"import {parentPort as p} from 'node:worker_threads';p.on('message',j=>p.postMessage({awake:false}));p.postMessage({ready:true})")
 put('mock-ds.mjs',[
  "const pcm=Buffer.alloc(17280);",
  "globalThis.fetch=async(url,opts)=>{",
  " if(String(url).endsWith('/tts'))return new Response(pcm);",
  " const body=opts?.body?JSON.parse(opts.body):{};",
  " const userMsg=body.messages?.at(-1)?.content||'';",
  " if(userMsg.includes('心之所在'))return Response.json({choices:[{message:{content:JSON.stringify({index:2,reason:'空之轨迹《心之所在》对应《星の在り処》'})}}]});",
  " return Response.json({choices:[{message:{content:'好的。'}}]});",
  "};"
 ].join('\n'))
 const lib='node_modules/@honeybbq/teamspeak/'
 put(lib+'package.json',JSON.stringify({type:'module',exports:{'.':'./mock.js','./client':'./mock.js'}}))
 put(lib+'mock.js',[
  "import {EventEmitter} from 'node:events'",
  "export const generateIdentity=()=>({export:()=>'mock'}), parseIdentity=generateIdentity, defaultClientShouldRetry=()=>false, ErrorCode={}, sendChannelMessage=(c,s)=>{}, moveClient=(c,id,n)=>c.channelID=n",
  "export class Client extends EventEmitter{channelID=1n;constructor(i,s,n){super();this.name=n;this.clientID=n==='DeepSpeak·音乐'?2:1}",
  " view={children:()=>[{id:1n,name:'开黑房'}],clientsIn:()=>[{id:4,uid:'u1',nickname:'阿伟'}]};",
  " sendVoice(p,c){}",
  " connect(){if(this.clientID===1){setTimeout(()=>this.emit('textMessage',{invokerID:4,invokerUID:'u1',targetMode:2,message:'@大肥鱼 播放我的歌单'}),120);setTimeout(()=>this.emit('textMessage',{invokerID:4,invokerUID:'u1',targetMode:2,message:'@大肥鱼 帮我播放歌单中的心之所在'}),450);setTimeout(()=>this.emit('textMessage',{invokerID:4,invokerUID:'u1',targetMode:2,message:'@大肥鱼 清空歌单'}),1100)}}",
  " disconnect(){}}"
 ].join('\n'))

 const child=spawn(process.execPath,['--import','./mock-ds.mjs','main.mjs','live','--ipc'],{cwd:dir,env:{...process.env,LOCALAPPDATA:dir},stdio:['pipe','pipe','pipe']})
 t.after(async()=>{
  if(child.exitCode===null){child.kill();await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,2000))])}
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:20,retryDelay:100})
 })

 const ipcEvents=[]
 let buf=''
 let onClear
 const cleared=new Promise(resolve=>{onClear=resolve})
 const done=new Promise((resolve,reject)=>{
  child.stdout.setEncoding('utf8')
  child.stdout.on('data',chunk=>{
   buf+=chunk
   let idx
   while((idx=buf.indexOf('\n'))>=0){
    const line=buf.slice(0,idx).trim();buf=buf.slice(idx+1)
    if(!line.startsWith('{'))continue
    const ev=JSON.parse(line)
    ipcEvents.push(ev)
    if(ev.type==='resolve_playlist'){
     const tracks=JSON.stringify([
      {id:'186016',title:'晴天',artists:['周杰伦'],album:'叶惠美'},
      {id:'1317285056',title:'真夜中のドア〜Stay With Me',artists:['松原みき'],album:'POCKET PARK'},
      {id:'3322031952',title:'星の在り処',artists:['う〜み'],album:'英雄伝説 空の軌跡'}
     ])
     child.stdin.write(JSON.stringify({v:1,type:'local_song',action:'playlistReply',key:ev.key,tracks})+'\n')
    }
    if(ev.type==='resolve_audio'&&ev.item==='186016'){child.stdin.write(JSON.stringify({v:1,type:'local_song',action:'reply',id:'186016',url:'https://m801.music.126.net/186016.mp3',key:ev.key})+'\n')}
    if(ev.type==='resolve_audio'&&ev.item==='3322031952'){child.stdin.write(JSON.stringify({v:1,type:'local_song',action:'reply',id:'3322031952',url:'https://m801.music.126.net/3322031952.mp3',key:ev.key})+'\n')}
    if(ev.type==='playback'&&ev.state==='正在播放'&&ev.title==='星の在り処'){
     if(ev.queueTitles?.length===0)onClear(ev)
     resolve(ev)
    }
   }
  })
  child.on('exit',code=>{if(!ipcEvents.some(e=>e.type==='playback'&&e.state==='正在播放'&&e.title==='星の在り処'))reject(Error('exited early '+code+' events='+JSON.stringify(ipcEvents.slice(-8))))})
 })

 const cfg={
  server:'127.0.0.1',channel:'1',key:'test-key',qa:true,chat:true,textMusic:true,internalPlayer:true,
  members:[{uid:'u1',name:'阿伟',aliases:[],lists:[{name:'日系',id:'456'}]}]
 }
 child.stdin.write(JSON.stringify(cfg)+'\n')

 const resolved=await done
 assert.equal(resolved.title,'星の在り処')
 assert.deepEqual(resolved.queueTitles,['真夜中のドア〜Stay With Me'])
 assert.ok(ipcEvents.some(e=>e.type==='resolve_audio'&&e.item==='186016'),'playlist first track started initially')
 const after=await cleared
 assert.equal(after.next,'无')
 assert.equal(after.title,resolved.title)
 child.kill()
})
