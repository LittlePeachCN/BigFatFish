import {test} from 'node:test'
import assert from 'node:assert/strict'
import {intent,createPicker,row,search,think,matches,redCount} from './original.mjs'
import {Segments} from './voice.mjs'
import {decode,envelope} from './ds-worker.mjs'
const goal={title:'晴天',artist:'周杰伦'}
const r=(id,name='晴天',artist='周杰伦',album='叶惠美')=>row({id,name,artists:[{name:artist}],album:{name:album}})
const options=[r(111,'晴天','其他人'),r(112,'晴天 (Cover 周杰伦)'),r(113,'晴天','周杰伦','现场版'),r(114,'晴天','周杰伦','Karaoke'),r(115,'晴天 (Live)'),r(116)]
function mock(params={}){
 const history=[]
 const picker=createPicker({key:'mock'},s=>history.push(s),{think:async(_,system,data)=>{
  history.push(data)
  return data.versions?{unrelated:[]}:data.candidates?{index:0}:goal
 },search:async()=>options,redCount:async()=>null,popularity:async()=>new Map(),...params})
 return {picker,history}
}
test('普通点歌经两次核对，索引只对应符合条件的真实目录条目',async()=>{
 const {picker,history}=mock()
 assert.equal(await picker(intent('下一首放周杰伦的晴天')),'!wn https://music.163.com/song?id=116')
 assert.equal(history.filter(x=>x.request).length,2)
 assert.equal(history.find(x=>x.candidates).candidates.length,1)

})
test('有明日方舟语境才将海月纠正成海愿，保留暂停、否定和 B 站指令',()=>{
 for(const s of ['我要听明日方舟的海月','我想听明日方舟里的海月。','明日方舟的海月','大肥鱼，我要听《明日方舟》的《海月》。','请帮我播放明日方舟的海愿','我要听水月与深蓝之树的海月']){
  assert.equal(intent(s).known?.title,'海愿',s)
 }
 for(const s of ['我要听海月','放张三的海月','放明日方舟的海月光','播放B站的明日方舟海月'])assert.equal(intent(s).known,undefined,s)
 for(const s of ['我不想听明日方舟的海月','不要听明日方舟的海月','明日方舟的海月\n!clear'])assert.deepEqual(intent(s),{},s)
 assert.equal(intent('暂停').command,'!stop')
 assert.equal(intent('我要听海月').query,'我要听海月')
 assert.equal(intent('我要听B站的明日方舟海月').command,'!b 明日方舟海月')
})
test('明日方舟海月直接查海愿，优先官方原声，保留插队',async()=>{
 const searches=[]
 const {picker,history}=mock({search:async q=>{
  searches.push(q)
  return [r(411,'海月','无关歌手'),r(412,'海愿','翻唱者'),r(413,'海愿','塞壬唱片-MSR','水月与深蓝之树OST')]
 }})
 assert.equal(await picker(intent('下一首放明日方舟的海月')),'!wn https://music.163.com/song?id=413')
 assert.deepEqual(searches,['海愿 塞壬唱片-MSR','海愿'])
 assert.equal(history.find(x=>x.candidates).candidates.length,1)

 assert.ok(history.some(x=>String(x).includes('《海月》→《海愿》')))
})
test('明日方舟主题请求使用 API 推荐',async()=>{
 const {picker}=mock({recommend:async(_,req)=>{assert.deepEqual(req.topic,['明日方舟']);return '!w 塞壬唱片 海愿'}})
 assert.deepEqual(intent('我要听明日方舟的歌').topic,['明日方舟'])
 await picker(intent('我要听明日方舟的歌'))
})
test('按歌手搜索曲库复查近音错字，不被高热度的同名歌截走',async()=>{
 const searches=[]
 const {picker,history}=mock({search:async q=>{
  searches.push(q)
  return q==='周杰伦'?[r(451,'七里香')]:[{...r(450,'七里乡','陌生歌手'),hearts:9999}]
 },think:async(_,s,data)=>{
  if(data.nearby){
   assert.deepEqual(data.clue,{source:'周杰伦',heard:'七里乡'})
   return {index:data.nearby.find(x=>x.title==='七里香').index}
  }
  if(data.candidates)return {index:0}
  return {title:'七里乡',artist:'周杰伦'}
 }})
 assert.equal(await picker(intent('我要听周杰伦的七里乡')),'!w https://music.163.com/song?id=451')
 assert.ok(searches.includes('周杰伦'))
 assert.ok(history.some(x=>String(x).includes('曲名复查')))
})
test('首次无法判断歌名时，复查一次并用真实曲库 ID 生成链接',async()=>{
 let calls=0
 const {picker}=mock({search:async()=>[r(456,'七里香')],think:async(_,s,data)=>{
  calls++
  if(data.nearby)return {title:'七里香',artist:'周杰伦',id:123}
  if(data.candidates)return {index:0}
  return {}
 }})
 assert.equal(await picker(intent('我想听周杰伦的七里乡')),'!w https://music.163.com/song?id=456')
 assert.equal(calls,3)
})
test('纠错时拒绝越界序号、无关猜测和命令，离开频道后放弃请求',async()=>{
 for(const reply of [{index:888},{title:'别的作品',artist:'无关歌手'},{title:'!clear'},{}]){
  const {picker}=mock({search:async()=>[],think:async(_,s,q)=>q.nearby?reply:{title:'七里乡',artist:'周杰伦'}})
  await assert.rejects(picker(intent('放周杰伦的七里乡')),/没有匹配|无效/)
 }
 let ok=true
 const {picker}=mock({search:async()=>[],think:async(_,s,q)=>{if(q.nearby)ok=false;return goal}})
 assert.equal(await picker(intent('播放周杰伦的晴天'),()=>ok),undefined)
})
test('2077 自然说法调用 API，且不泄漏原话作为标签',async()=>{
 for(const text of ['播放赛博朋克2077的歌','来一首《赛博朋克 2077》的歌','赛博朋克2077的歌','放一首赛博朋克二零七七的歌']){
  const request=intent(text)
  assert.deepEqual(request.topic,['赛博朋克2077'],text)
  const {picker,history}=mock()
  await picker(request)
  assert.ok(history.some(x=>x.recommendation?.includes('赛博朋克2077')))
 }
})
test('直接使用 API，不降级成关键词',async()=>{
 const {picker,history}=mock({recommend:async()=>{throw Error('模拟离线')}})
 assert.match(await picker(intent('推荐一首适合开车的歌')),/^!w https:/)
 assert.ok(history.some(x=>x.request?.includes('开车')))
})
test('原唱通过时直接发原唱链接，跳过红心查询',async()=>{
 let reads=0
 const {picker}=mock({redCount:async()=>{reads++;return 900}})
 assert.equal(await picker(intent('播放晴天')),'!w https://music.163.com/song?id=116')
 assert.equal(reads,0)
})
test('无原唱合并两轮结果，歌曲去重，红心最高者胜出并保留插队',async()=>{
 const seen=[]
 const {picker,history}=mock({search:async q=>q==='晴天'?[options[0],options[1],r(190,'晴天娃娃'),r(191,'晴天 (翻唱版)','A')]:[options[0],options[4]],
  redCount:async id=>{seen.push(id);return ({111:2,112:32,115:10,191:900})[id]??99000}})
 assert.equal(await picker(intent('下一首放晴天')),'!wn https://music.163.com/song?id=191')
 assert.deepEqual(seen.sort(),['111','112','115','191'])
 assert.ok(history.some(x=>String(x).includes('900 颗红心')))
})
test('DeepSeek 无法确认原版时排除同名不同曲，再按红心排序',async()=>{
 const {picker}=mock({think:async(_,s,q)=>q.candidates?{index:-1}:q.versions?{unrelated:[0]}:goal,
  redCount:async id=>id==='111'?30000:id==='115'?800:5})
 assert.equal(await picker(intent('放晴天')),'!w https://music.163.com/song?id=115')
})
test('原唱歌手不明也能按明确曲名查询，部分数据缺失不混用热度',async()=>{
 const {picker,history}=mock({think:async()=>({title:'晴天',artist:''}),search:async()=>[{...options[0],pop:100},options[1]],
  redCount:async id=>{if(id==='111')throw Error('断网');return 0}})
 assert.equal(await picker(intent('放晴天')),'!w https://music.163.com/song?id=112')
 assert.ok(history.some(x=>String(x).includes('0 颗红心 · 查到 1/2')))
})
test('红心全部不可用时补查歌曲热度，使用最高热度并记录',async()=>{
 const {picker,history}=mock({search:async()=>[{...options[0],pop:65},options[1]],popularity:async ids=>{
  assert.deepEqual(ids,['112']);return new Map([['112',99]])
 }})
 assert.equal(await picker(intent('放晴天')),'!w https://music.163.com/song?id=112')
 assert.ok(history.some(x=>String(x).includes('红心数不可用 · 按网易云热度选择 · 热度 99')))
})
test('红心接口按 songId 读取歌曲红心，拒绝异常数据、错配和评论赞',async t=>{
 const replies=[{count:'56789'},{count:0},{songId:'555',count:999},{count:-1},{likedCount:345},{count:null}]
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  assert.equal(url,'https://music.163.com/api/song/red/count')
  assert.equal(opt.body.get('songId'),'186016')
  assert.equal(opt.headers.Authorization,undefined)
  return Response.json({code:200,data:replies.shift()})
 })
 assert.equal(await redCount('1!clear'),null)
 for(const n of [56789,0,null,null,null,null])assert.equal(await redCount('186016'),n)
 assert.equal(row({id:15,name:'晴天',ar:[{name:'A'}],popularity:91}).pop,91)
})
test('查询红心时退出频道不发送，完全无关歌曲也不发送',async()=>{
 let valid=true
 const {picker}=mock({search:async()=>[options[0]],redCount:async()=>{valid=false;return 43}})
 assert.equal(await picker(intent('放晴天'),()=>valid),undefined)
 await assert.rejects(mock({search:async()=>[r(44,'晴天娃娃')]}).picker(intent('放晴天')),/没有匹配/)
})
test('歌曲同分按搜索顺序选，无红心和热度时不乱选',async()=>{
 const {picker}=mock({search:async()=>options.slice(0,2),redCount:async()=>120})
 assert.equal(await picker(intent('放晴天')),'!w https://music.163.com/song?id=111')
 await assert.rejects(mock({search:async()=>options.slice(0,2)}).picker(intent('放晴天')),/热度均不可用/)
})
test('拒绝模型返回的任意链接、索引和无效 ID',async()=>{
 for(const choice of [{index:1},{index:-2},{index:'0'},{url:'https://example.com'},{}]){
  const {picker}=mock({think:async(_,s,q)=>q.candidates?choice:goal})
  await assert.rejects(picker(intent('放晴天')),/无法核实/)
 }
 for(const id of [0,-1,1.1,'4!clear','123&test','xyz'])assert.equal(r(id),null)
})
test('当请求者离开时丢弃延迟结果',async()=>{
 let still=true
 const {picker}=mock({search:async()=>{still=false;return options}})
 assert.equal(await picker(intent('播放晴天'),()=>still),undefined)
})
test('网易云两种响应格式，排除翻唱备注和无版权结果',()=>{
 assert.ok(matches(row({id:10,name:'晴天',ar:[{name:'周杰伦'}],al:{name:'叶惠美'}}),goal))
 assert.ok(!matches(row({id:10,name:'晴天',ar:[{name:'周杰伦'}],alia:['翻唱']}),goal))
 assert.ok(!matches(row({id:10,name:'晴天',ar:[{name:'周杰伦'}],privilege:{st:-1}}),goal))
})
test('控制、显式 B 站请求与手动歌单不走大模型',async()=>{
 const {picker}=mock({think:()=>assert.fail()})
 for(const [text,cmd] of [['切歌','!x'],['播放B站星际拓荒','!b 星际拓荒'],['继续','!go'],['播放我的歌单','!gd https://music.163.com/playlist?id=123']]){
  assert.equal(await picker(intent(text,{我的歌单:'!gd https://music.163.com/playlist?id=123'})),cmd)
 }
})
test('隔离 DeepSeek 授权头，网易云只收到歌名和歌手搜索词',async t=>{
 const sent=[]
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  sent.push({url,opt})
  if(url.includes('api.deepseek.com'))return Response.json({choices:[{message:{content:JSON.stringify(goal)}}]})
  return Response.json({code:200,result:{songs:[{id:123,name:'晴天',artists:[{name:'周杰伦'}]}]}})
 })
 assert.deepEqual(await think('test-key','test',{}),goal)
 assert.equal((await search('晴天 周杰伦'))[0].id,'123')
 assert.equal(sent[1].opt.headers.Authorization,undefined)
 assert.equal(sent[1].opt.body.get('s'),'晴天 周杰伦')
})
test('模拟真实请求链路，从网易云搜索、红心查询到批量热度查询',async t=>{
 let outage=false
 const logs=[],calls=[]
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  const u=new URL(url)
  calls.push([u.pathname,opt.headers.Authorization])
  if(u.hostname==='api.deepseek.com'){
   const data=JSON.parse(JSON.parse(opt.body).messages[1].content)
   return Response.json({choices:[{message:{content:JSON.stringify(data.versions?{unrelated:[2]}:goal)}}]})
  }
  if(u.pathname==='/api/search/get/web')return Response.json({code:200,result:{songs:[
   {id:511,name:'晴天 (周杰伦 Cover)',ar:[{name:'A'}]},
   {id:512,name:'晴天',ar:[{name:'B'}]},
   {id:513,name:'晴天',ar:[{name:'不同曲'}]},
   {id:514,name:'晴天',ar:[{name:'无版权'}],privilege:{st:-1}}
  ]}})
  if(u.pathname==='/api/song/red/count'){
   const songId=opt.body.get('songId')
   if(outage)return Response.json({code:503})
   return Response.json({code:200,data:{songId,count:songId==='512'?800:2}})
  }
  if(u.pathname==='/api/song/detail'&&u.searchParams.get('ids')==='[511,512]')return Response.json({code:200,songs:[{id:512,popularity:67},{id:511,popularity:95}]})
  throw Error('unexpected endpoint')
 })
 let clock=0
 const picker=createPicker({key:'mock',ai:false},x=>logs.push(x),{clock:()=>clock})
 assert.equal(await picker(intent('放晴天')),'!w https://music.163.com/song?id=512')
 outage=true
 clock=59999
 assert.equal(await picker(intent('下一首放晴天')),'!wn https://music.163.com/song?id=512')
 assert.equal(calls.filter(([path])=>path==='/api/song/red/count').length,2)
 clock=60000
 assert.equal(await picker(intent('下一首放晴天')),'!wn https://music.163.com/song?id=511')
 assert.ok(calls.filter(([path])=>path.startsWith('/api/')).every(([,auth])=>auth===undefined))
 assert.equal(calls.filter(([path])=>path==='/api/song/red/count').length,4)
 assert.ok(logs.some(s=>s.includes('热度 95')))
})
test('持续说话时生成重叠的本地唤醒窗口，保留同一语段标识',()=>{
 const windows=[]
 const segments=new Segments((id,frames,info)=>windows.push({id,count:frames.length,...info}))
 for(let i=0;i<208;i++)segments.feed('A',{seq:i,data:Uint8Array.of(248,255,254)})
 segments.finish('A')
 assert.deepEqual(windows.map(w=>w.count),[90,105,105,208])
 assert.ok(windows.slice(0,3).every(w=>w.partial&&w.segment===windows[3].segment))
})
test('损坏帧不导致整个请求失败，大量坏帧不上传',async()=>{
 const frames=Array.from({length:30},()=>Uint8Array.of(248,255,254))
 frames[6]=Uint8Array.of(255)
 const a=await decode({frames,command:true})
 assert.equal(a.bad,1)
 assert.ok(a.tooShort) // 数字静音不消耗唤醒机会
 assert.equal((await decode({frames:frames.map(()=>Uint8Array.of(0)),command:true})).wav,undefined)
})

import {WINDOW_MS,routeSegment} from './voice.mjs'
import {classify} from './ds-worker.mjs'

test('15 秒按开口时间计，结束越过期限仍可识别',()=>{
 assert.equal(WINDOW_MS,15000)
 const slot={until:15000,segment:1}
 assert.equal(routeSegment(slot,{started:14999,time:26000,segment:2}),'command')
 assert.equal(routeSegment(slot,{started:15000,time:16000,segment:2}),'wake')
 assert.equal(routeSegment(slot,{started:1,time:1800,segment:1}),'skip')
 assert.equal(routeSegment(slot,{started:2000,time:3500,segment:2,partial:true}),'skip')
 const samples=new Float32Array(16000*15).fill(0.01)
 assert.equal(classify(samples,true,'boost').wav.length,44+16000*15*2)
})
test('松开再按下 PTT 时不会把新指令并入上一段',()=>{
 const result=[],segments=new Segments((uid,f,meta)=>result.push([f.length,meta.segment]))
 for(let seq=0;seq<=12;seq++)segments.feed('A',{seq,data:seq===6?new Uint8Array():Uint8Array.of(248,255,254)})
 segments.finish('A')
 assert.deepEqual(result.map(x=>x[0]),[6,6]);assert.notEqual(result[0][1],result[1][1])
})

import {packetNote} from './voice.mjs'
const quiet=(n=30)=>Array.from({length:n},()=>Uint8Array.of(248,255,254))
test('合法单字节 Opus 包由解码器判断，TS 结束标记不参与解码',async()=>{
 const frames=quiet()
 frames[5]=Uint8Array.of(248)
 frames.push(new Uint8Array())
 const a=await decode({frames,command:false})
 assert.deepEqual([a.bad,a.packets,a.shortOk,a.ms],[0,30,1,600])
 assert.equal(packetNote(a),'')
 assert.match(packetNote(a,true),/正常解码 1 个/)
})
test('不可解码的首尾包不补静音，不延长原语音',async()=>{
 const frames=[Uint8Array.of(255),...quiet(),Uint8Array.of(255,255)]
 const a=await decode({frames,command:true})
 assert.deepEqual([a.bad,a.head,a.middle,a.tail,a.shortBad,a.ms],[2,1,0,1,1,600])
 assert.match(packetNote(a),/开头 1、末尾 1/)
 assert.equal(a.wav,undefined)
})
test('中间异常包按前一包的实际时长留空，10 毫秒包不会强补 20 毫秒',async()=>{
 const frames=Array.from({length:40},()=>Uint8Array.of(0))
 frames[15]=Uint8Array.of(255)
 const a=await decode({frames,command:true})
 assert.deepEqual([a.bad,a.middle,a.shortOk,a.ms],[1,1,39,400])
})
test('异常比例过高时放弃本段，不会提交空白音频',async()=>{
 const a=await decode({frames:[...quiet(15),...Array.from({length:10},()=>Uint8Array.of(255))],command:true})
 assert.equal(a.tooShort,true)
 assert.equal(a.wav,undefined)
 assert.match(packetNote(a),/本段未送识别/)
})

import {isolatedTail,tailReport} from './voice.mjs'
test('末尾孤立短头不改变 60 / 61 / 62 包段的有效时长，重复统计只对同一标记生效',async()=>{
 const state={}
 for(const [i,n] of [62,60,61].entries()){
  const base=await decode({frames:quiet(n-1)})
  const result=await decode({frames:[...quiet(n-1),Uint8Array.of(255)]})
  assert.equal(result.ms,base.ms)
  assert.equal(result.bad,1)
  assert.equal(result.tail,1)
  assert.equal(result.shortHeader,255)
  assert.equal(isolatedTail(result),false) // synthetic silence, no speech to send
  const speech={...result,tooShort:false}
  assert.ok(isolatedTail(speech))
  const note=tailReport(state,speech)
  if(i===1)assert.equal(note,'')
  else assert.match(note,/0xFF/)
 }
 assert.equal(state.count,3)
 assert.match(tailReport(state,{shortHeader:254,packets:62}),/0xFE/)
 assert.equal(state.count,1)
})
test('开头、中间、多包、有效单字节及结尾多字节错误不归入孤立短尾包',async()=>{
 const bad=Uint8Array.of(255)
 for(const frames of [[bad,...quiet()],[...quiet(),bad,...quiet()],[...quiet(),bad,bad],[...quiet(),Uint8Array.of(248)],[...quiet(),Uint8Array.of(255,255)]]){
  const result=await decode({frames})
  assert.equal(isolatedTail({...result,tooShort:false}),false)
 }
})

test('speech display exports twenty bounded bins without samples',()=>{
 const samples=new Float32Array(16000)
 samples.fill(.1,8000,12000);samples.fill(1,12000)
 assert.deepEqual(envelope(samples),[...Array(10).fill(0),...Array(5).fill(12),...Array(5).fill(20)])
 assert.deepEqual(envelope([]),Array(20).fill(0))
})
