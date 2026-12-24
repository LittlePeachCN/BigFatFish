import test from 'node:test'
import assert from 'node:assert/strict'
import {localMusic,songId} from './local-music.mjs'
import {musicContext} from './music-context.mjs'
import {localPlayer} from './fish-player.mjs'
import {capability} from './decision.mjs'

const id='3455173809', cmd='!w https://music.163.com/song?id='+id
const selection={track:{id,title:'赤黑断龙',artists:['薄彩生']}}
const meta={uid:'abc',key:'request-1',label:'示例',selection,cmd}
const data={key:meta.key,id,url:'https://m1.music.126.net/test',kbps:128,volume:45}
function fixture(){
 const events=[],sent=[],memory=musicContext(Date.now,true)
 let release
 const latch=new Promise(r=>{release=r})
 const player=localPlayer((p,c)=>sent.push([p.length,c]),()=>true,()=>{},async function*(){
  await latch
  for(let i=0;i<200;i++)yield Buffer.alloc(3840)
 })
 const router=localMusic({emit:(type,d)=>events.push({type,...d}),player,
  started:item=>memory.submit(item.uid,item.selection,item.label,false,{internal:true}),
  changed:(item,state)=>memory.localState(state)})
 return {router,events,sent,memory,release}
}
test('only NetEase single track commands have an embedded ID',()=>{
 assert.equal(songId(cmd),id)
 assert.equal(songId(cmd.replace('!w','!wn')),id)
 for(const c of ['!gd https://music.163.com/playlist?id=1',cmd+' bogus','!w https://example.org/song?id=12','!mode 随机播放'])assert.equal(songId(c),undefined)
})
test('correlated result starts one real encoder, commits on first frame and supports controls',{timeout:6000},async t=>{
 const {router,events,sent,memory,release}=fixture()
 t.after(()=>router.stop())
 const req=router.run(cmd,meta,()=>true)
 assert.deepEqual(events,[{type:'resolve_audio',item:id,key:meta.key}])
 router.reply({...data,key:'stale'})
 router.reply(data);router.reply(data)
 assert.equal(memory.own(meta.uid),undefined)
 release()
 assert.match(await req,/赤黑断龙/)
 assert.equal(sent[0][0],320)
 assert.match(memory.resolve(meta.uid,'现在放的是什么歌').reply,/赤黑断龙/)
 assert.match(memory.resolve(meta.uid,'刚才那一首歌是谁唱的').reply,/薄彩生/)
 assert.match(await router.run('!stop',meta,()=>true),/已暂停/)
 const count=sent.length
 await new Promise(r=>setTimeout(r,120))
 assert.equal(sent.length,count)
 assert.match(memory.resolve(meta.uid,'我点的歌播放了吗').reply,/已暂停/)
 await router.run('!go',meta,()=>true)
 await new Promise(r=>setTimeout(r,140))
 assert.ok(sent.length>count)
 await router.run('stop',meta,()=>true)
 assert.match(memory.resolve(meta.uid,'现在放的是什么歌').reply,/没有播放/)
 assert.equal(events.length,1)
})
test('wrong ID and stale request cannot replace playback',async()=>{
 const {router,sent,memory}=fixture()
 const result=router.run(cmd,meta,()=>true)
 router.reply({...data,id:'1'})
 await assert.rejects(result,/取音源/)
 assert.match(await router.run('!mode 单曲循环',meta,()=>true),/单曲循环/)
 await assert.rejects(router.run(cmd,{...meta,selection:{track:{id:'12'}}},()=>true),/不一致/)
 assert.equal(memory.own(meta.uid),undefined)
 assert.equal(sent.length,0)
})
test('disconnect cancels pending and buffered requests',async()=>{
 for(const loaded of [true,false]){
  const {router,release,sent}=fixture()
  const request=router.run(cmd,meta,()=>true)
  if(loaded)router.reply(data)
  router.stop();router.reply(data);release()
  await assert.rejects(request,/取消/)
  await new Promise(r=>setTimeout(r,80))
  assert.equal(sent.length,0)
 }
})
test('local capability does not claim external bot is online',()=>{
 assert.match(capability('你能点歌吗',true,'live',true),/内置/)
 assert.match(capability('你能点歌吗',true,'live',false),/超级歌姬/)
})


function fakeQueue(random=()=>0.99,extra={}){
 let options,playing,events=[],states=[]
 const api=localMusic({emit:(type,x)=>events.push({type,...x}),player:{
  async play(id,url,q,opts){playing=id;options=opts;opts.first()},
  stop(){const old=options;options=null;old?.ended('已停止')},pause(){}
 },started:item=>states.push(item.id),changed:()=>{},random,...extra})
 const run=(id,key=id,front=false)=>api.run('!w'+(front?'n':'')+' https://music.163.com/song?id='+id,{key,uid:'u',selection:{track:{id,title:'歌曲'+id,artists:[]}}},()=>true)
 const reply=()=>{const e=events.at(-1);api.reply({key:e.key,id:e.item,url:data.url})}
 const end=async(state='已结束')=>{const old=options;options=null;old?.ended(state);await new Promise(r=>setImmediate(r))}
 return {api,run,reply,end,events,states,playing:()=>playing}
}
test('mid-song failure retries the same track once, then advances',async()=>{
 const failures=[],recoveries=[]
 const f=fakeQueue(undefined,{failed:(i,m)=>failures.push(i.id),recovering:(i,m)=>recoveries.push(i.id)})
 const first=f.run('1');f.reply();await first;await f.run('2')
 await f.end('播放失败');assert.deepEqual(recoveries,['1']);assert.equal(f.events.at(-1).item,'1');assert.notEqual(f.events.at(-1).key,'1');f.reply()
 await f.end('播放失败');assert.deepEqual(failures,['1']);assert.equal(f.events.at(-1).item,'2');f.reply();f.api.stop()
})
test('music-only disconnect preserves current song and queued tracks, with no stale restart',async()=>{
 let online=true;const f=fakeQueue(undefined,{active:()=>online})
 const first=f.run('1');f.reply();await first;await f.run('2')
 online=false;f.api.suspend();await new Promise(r=>setImmediate(r))
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲1','歌曲2']);assert.equal(f.events.length,1)
 online=true;f.api.resume();assert.equal(f.events.at(-1).item,'1');f.reply()
 await f.end();assert.equal(f.events.at(-1).item,'2');f.reply();f.api.stop()
})
test('audio clock detects disconnection before TS callback without enqueuing the song twice',async()=>{
 let online=true;const f=fakeQueue(undefined,{active:()=>online})
 const first=f.run('1');f.reply();await first;await f.run('2')
 online=false;await f.end('连接中断');f.api.suspend()
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲1','歌曲2'])
 online=true;f.api.resume();f.reply();f.api.stop()
})
test('paused music stays paused after music-only reconnection until explicit continue',async()=>{
 let online=true;const f=fakeQueue(undefined,{active:()=>online})
 const first=f.run('1');f.reply();await first;await f.api.run('!stop',{},()=>true)
 online=false;f.api.suspend();online=true;f.api.resume();assert.equal(f.events.length,1)
 await f.api.run('!go',{},()=>true);assert.equal(f.events.at(-1).item,'1');f.reply();f.api.stop()
})
test('disconnect during source lookup accepts the track for recovery and ignores old replies',async()=>{
 let online=true;const f=fakeQueue(undefined,{active:()=>online})
 const first=f.run('1'),old=f.events[0]
 online=false;f.api.suspend();assert.match(await first,/已加入恢复队列/)
 online=true;f.api.resume();assert.notEqual(f.events.at(-1).key,old.key)
 f.api.reply({key:old.key,id:old.item,url:data.url});assert.equal(f.playing(),undefined)
 f.reply();assert.equal(f.playing(),'1');f.api.stop()
})
test('cancelling an automatic fetch does not count as consecutive playback failure',async()=>{
 const failures=[];const f=fakeQueue(undefined,{failed:(i,m)=>failures.push(m)})
 const first=f.run('1');f.reply();await first;await f.run('2');await f.end()
 f.api.stop();await new Promise(r=>setImmediate(r));assert.deepEqual(failures,[])
})
test('FIFO, insertion, removal and automatic advance',async()=>{
 const f=fakeQueue()
 const first=f.run('1');f.reply();await first
 assert.match(await f.run('2'),/已加入/)
 await f.run('3','3',true);await f.run('4')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲3','歌曲2','歌曲4'])
 assert.equal(f.api.remove('4'),true)
 await f.end();f.reply();assert.equal(f.playing(),'3')
 await f.end();f.reply();assert.equal(f.playing(),'2')
 await f.end();assert.equal(f.api.snapshot().total,'0 首待播')
 f.api.stop()
})
test('playlist appends, preserves order, and ignores stale playlist responses',async()=>{
 const f=fakeQueue()
 const req=f.api.run('!gd https://music.163.com/playlist?id=6',{key:'list',uid:'u'},()=>true)
 assert.equal(f.events[0].type,'resolve_playlist')
 const tracks=JSON.stringify(['1','2','3'].map(id=>({id,title:'歌曲'+id,artists:[]})))
 f.api.playlistReply({key:'old',tracks});assert.equal(f.events.length,1)
 f.api.playlistReply({key:'list',tracks});assert.match(await req,/3 首/)
 assert.equal(f.events.at(-1).item,'1');f.reply()
 await f.end();assert.equal(f.events.at(-1).item,'2');f.reply();f.api.stop()
})
test('single repeat uses fresh request key, previous and random mode work',async()=>{
 const f=fakeQueue()
 const first=f.run('1');f.reply();await first
 await f.api.run('!mode 单曲循环',{},()=>true)
 await f.end();assert.equal(f.events.at(-1).item,'1');assert.notEqual(f.events.at(-1).key,'1')
 f.reply()
 await f.api.run('!mode 随机播放',{},()=>true)
 await f.run('2');await f.run('3');await f.end()
 assert.equal(f.events.at(-1).item,'2');f.reply()
 const prev=f.api.run('!s',{},()=>true);f.reply();await prev;assert.equal(f.playing(),'1')
 f.api.stop()
})
test('loop recycles completed song; clear and stop do not auto advance',async()=>{
 const f=fakeQueue()
 const first=f.run('1');f.reply();await first
 await f.run('2');await f.api.run('!mode 循环播放',{},()=>true)
 await f.end();f.reply();assert.equal(f.playing(),'2')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲1'])
 await f.api.run('clear',{},()=>true)
 assert.equal(f.api.snapshot().queueTitles.length,0)
 f.api.stop();await new Promise(r=>setImmediate(r));assert.equal(f.api.snapshot().queueTitles.length,0)
})
test('playlist API preserves IDs and limits collection size',async()=>{
 const {account}=await import('./fish-account.mjs')
 const results=[]
 await account({playlist_track_all:async opt=>{assert.equal(opt.limit,500);return {body:{code:200,songs:[{id:123,name:'歌曲',ar:[{name:'歌手'}],al:{name:'专辑'}}]}}}},{action:'playlist',id:'1',cookie:'synthetic'},d=>results.push(d))
 assert.deepEqual(JSON.parse(results[0].tracks),[{id:'123',title:'歌曲',artists:['歌手'],album:'专辑'}])
})

test('rapid manual plays generate unique keys and do not collide',async()=>{
 const played=[]
 const player={
  play(id,url,quality,opts){
   played.push(id)
   opts.first?.()
   return new Promise(()=>{})
  },
  stop(){},pause(){}
 }
 const lm=localMusic({emit(){},player,started(){},changed(){}})
 lm.manual({id:'1001',url:'https://m801.music.126.net/a.mp3',quality:'极高'})
 lm.manual({id:'1002',url:'https://m801.music.126.net/b.mp3',quality:'极高'})
 assert.deepEqual(played,['1001','1002'])
 lm.stop()
})

test('halted or replaced generation does not trigger phantom pump on pending rejection',async()=>{
 const emitted=[]
 const player={play(){return new Promise(()=>{})},stop(){},pause(){}}
 const lm=localMusic({emit:(t,d)=>emitted.push([t,d]),player,started(){},changed(){}})
 const p1=lm.run('!w https://music.163.com/song?id=101',{key:'k1',uid:'u1',label:'A'},()=>true)
 await lm.run('!w https://music.163.com/song?id=102',{key:'k2',uid:'u1',label:'A'},()=>true)
 assert.equal(emitted.length,1)
 lm.stop()
 await assert.rejects(p1,/取消/)
 await new Promise(r=>setImmediate(r))
 assert.equal(emitted.length,1)
})

test('new playlist overwrites active playback and queue, while failed load preserves existing playback',async()=>{
 const f=fakeQueue()
 const p1=f.run('91');f.reply();await p1
 await f.run('92')
 assert.equal(f.playing(),'91')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲92'])

 const badReq=f.api.run('!gd https://music.163.com/playlist?id=77',{key:'bad-list',uid:'u'},()=>true)
 f.api.playlistReply({key:'bad-list',tracks:'[]'})
 await assert.rejects(badReq,/没有可加载/)
 assert.equal(f.playing(),'91')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲92'])

 const goodReq=f.api.run('!gd https://music.163.com/playlist?id=88',{key:'good-list',uid:'u'},()=>true)
 f.api.playlistReply({key:'good-list',tracks:JSON.stringify(['10','20'].map(id=>({id,title:'新歌'+id,artists:['歌手']})))})
 assert.match(await goodReq,/已覆盖/)
 assert.equal(f.events.at(-1).item,'10')
 f.reply()
 assert.equal(f.playing(),'10')
 assert.deepEqual(f.api.snapshot().queueTitles,['新歌20'])

 const inspectPromise=f.api.fetchPlaylist('99',()=>true)
 const inspectEvent=f.events.at(-1)
 assert.equal(inspectEvent.type,'resolve_playlist')
 f.api.playlistReply({key:inspectEvent.key,tracks:JSON.stringify([{id:'30',title:'探查曲30',artists:['歌手']}])})
 const inspected=await inspectPromise
 assert.equal(inspected[0].id,'30')
 assert.equal(f.playing(),'10')
 assert.deepEqual(f.api.snapshot().queueTitles,['新歌20'])
 f.api.stop()
})

import {queueRequest,queueDelivery} from './queue-request.mjs'
async function loadRound(f,mode='随机播放'){
 await f.api.run('!mode '+mode,{},()=>true)
 const task=f.api.run('!gd https://music.163.com/playlist?id=123',{key:'load'},()=>true)
 f.api.playlistReply({key:'load',tracks:JSON.stringify(['1','2','3','4'].map(id=>({id,title:'歌曲'+id,artists:[]})))})
 await task;f.reply()
}
function requestSong(f,text,id){
 const d=queueDelivery(queueRequest(text),'!w https://music.163.com/song?id='+id)
 return f.api.run(d.cmd,{...d,key:'req'+id,selection:{track:{id,title:'歌曲'+id,artists:[]}}},()=>true)
}
test('shuffle order is committed before playback and visible across skips',async()=>{
 const f=fakeQueue(()=>0)
 await loadRound(f)
 assert.equal(f.playing(),'2')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲3','歌曲4','歌曲1'])
 await f.api.run('!x',{},()=>true);f.reply()
 assert.equal(f.playing(),'3')
 await f.api.run('!mode 顺序播放',{},()=>true)
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲1','歌曲4'])
 f.api.stop()
})
test('immediate and next requests during playlist retain queue, dedupe and preserve priority',async()=>{
 const f=fakeQueue(()=>0);await loadRound(f)
 const p=requestSong(f,'播放晴天','9');f.reply();await p
 assert.equal(f.playing(),'9')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲3','歌曲4','歌曲1'])
 await requestSong(f,'下一首播放海愿','4')
 assert.equal(f.playing(),'9')
 assert.deepEqual(f.api.snapshot().queueTitles,['歌曲4','歌曲3','歌曲1'])
 await f.api.run('reshuffle',{},()=>true)
 assert.equal(f.api.snapshot().next,'歌曲4')
 await f.end();f.reply();assert.equal(f.playing(),'4')
 await requestSong(f,'把夜曲加入播放列表','8')
 assert.equal(f.api.snapshot().queueTitles.at(-1),'歌曲8')
 f.api.stop()
})
test('random loop matches displayed next and visits each slot once per round',async()=>{
 const f=fakeQueue(Math.random);await loadRound(f,'随机循环')
 for(let i=0;i<100;i++){
  const seen=new Set()
  for(let j=0;j<4;j++){
   const id=f.playing(),next=f.api.snapshot().next
   seen.add(id);await f.end();f.reply()
   assert.equal('歌曲'+f.playing(),next)
   assert.notEqual(f.playing(),id)
  }
  assert.equal(seen.size,4)
 }
 f.api.stop()
})
test('voice clearing cancels repeat without interrupting the active song',async()=>{
 for(const mode of ['单曲循环','随机循环','循环播放','顺序播放']){
  const f=fakeQueue();await loadRound(f,mode)
  await f.api.run(queueRequest('大肥鱼，清空歌单。').command,{},()=>true)
  assert.equal(f.api.snapshot().next,'无')
  assert.equal(f.api.currentPlaylist(),null)
  const count=f.events.length;await f.end();assert.equal(f.events.length,count)
  f.api.stop()
 }
})
test('local intent guards and delivery modes',()=>{
 for(const s of ['不要清空歌单','删除网易云歌单','怎么清空歌单','播放清空歌单','清空对话'])assert.equal(queueRequest(s).command,undefined)
 assert.equal(queueRequest('停止播放并清空歌单').command,'stop')
 assert.equal(queueRequest('重新打乱播放顺序').command,'reshuffle')
 assert.equal(queueRequest('下一首播放晴天').text,'播放晴天')
 assert.equal(queueRequest('下一首').when,undefined)
 assert.equal(queueRequest('把晴天加入播放列表').text,'播放晴天')
})
