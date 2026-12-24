import test from 'node:test'
import assert from 'node:assert/strict'
import {musicContext} from './music-context.mjs'
import {parseReceipt,backups,planRetry} from './receipts.mjs'
import {songMemory} from './versions.mjs'
const msg=(message,invokerUID='bot',targetMode=2)=>({message,invokerUID,targetMode})
const url=id=>'https://music.163.com/song?id='+id
const song=(id,title='归途')=>({track:{title,id:String(id),artists:['南风'],album:'暮色 OST'},goal:{title,artist:'南风'}})
function setup(){
 let now=0
 const m=musicContext(()=>now),events=[]
 m.tracker.listen(e=>events.push(e))
 const read=line=>m.feedback(msg(line),'bot')
 const state=(uid='a')=>m.resolve(uid,'我点的歌入队了吗').reply
 const advance=t=>{now+=t;m.tracker.tick()}
 m.submit('a',song(10),'甲')
 m.submit('b',song(20,'黄昏'),'乙')
 return {m,events,read,state,advance}
}
test('频道和歌姬 UID 双重校验，TS 链接、分行和混合状态',()=>{
 const text='🎵 [b]正在播放：[/b][url='+url(10)+']《归途》[/url]\n下一首：'+url(20)+'\n播放模式：随机播放\n队列长度：2'
 for(const e of [msg(text,'other'),msg(text,'bot',1),msg(text,'bot',3)])assert.deepEqual(parseReceipt(e,'bot'),[])
 assert.equal(parseReceipt(msg(text),'bot').length,4)
 const {read,state,m}=setup()
 read(text)
 assert.match(state(),/正在播放/);assert.match(state('b'),/下一首/)
 assert.match(m.resolve('a','下一首是什么歌').reply,/黄昏/)
 assert.match(m.resolve('b','播放模式是什么').reply,/随机播放/)
 assert.match(m.resolve('b','队列还有几首歌').reply,/2 首/)
 assert.match(m.resolve('a','现在放的是什么歌').info.playback,/随机播放/)
})
test('发送、排队、播放、暂停、恢复与离线分别处理',()=>{
 const {read,state,m}=setup()
 assert.match(state(),/未确认/)
 read('已加入队列：《归途》')
 assert.match(state(),/已入队/)
 assert.match(m.resolve('a','现在播放什么歌').reply,/没有/)
 read('正在播放：'+url(10));read('已入队：'+url(10))
 assert.match(state(),/正在播放/)
 read('已暂停');assert.match(state(),/暂停/)
 read('已恢复播放');assert.match(state(),/正在播放/)
 read('正在播放：'+url(20))
 assert.match(state(),/上次确认/)
 assert.equal(m.resolve('a','上一首叫什么').item.track.id,'10')
 m.offline()
 assert.match(m.resolve('a','现在播放什么歌').reply,/没有/)
 assert.match(m.resolve('b','我点的是什么歌').reply,/离线/)
})
test('多人同一录音或同名歌曲不猜提交人，未提供 ID 不触发重试',()=>{
 const {m,read,events,state}=setup()
 m.submit('c',song(10),'丙')
 read('播放失败：无版权 '+url(10))
 read('已加入队列：《归途》')
 assert.match(state(),/未确认/);assert.match(state('c'),/未确认/)
 read('播放失败：需要VIP《黄昏》')
 assert.match(state('b'),/VIP/)
 assert.ok(!events.some(e=>e.kind==='retry'))
})
test('失败去重、不可用缓存十分钟、跨 UID 乱序',()=>{
 const {read,events,m,advance,state}=setup()
 read('播放失败：无版权 '+url(20));read('播放失败：无版权 '+url(20))
 read('已加入播放列表：'+url(10))
 assert.match(state(),/已入队/);assert.match(state('b'),/版权/)
 assert.equal(events.filter(e=>e.kind==='retry').length,1)
 assert.ok(m.tracker.blocked(20))
 advance(600000);assert.ok(!m.tracker.blocked(20))
})
test('超时、重复、队列已满和无关联 ID 的失败均不重试',()=>{
 for(const line of ['重复点歌：'+url(10),'队列已满：'+url(10),'播放失败：'+url(10),'播放失败：无版权','播放失败：无版权 '+url(10)+' '+url(20)]){
  const {read,events,advance,state}=setup()
  read(line);advance(20000)
  assert.match(state('b'),/超时/)
  read('无法播放：需要VIP '+url(20))
  assert.ok(!events.some(e=>e.kind==='retry'))
 }
})
test('只允许同歌同主艺人同作品的两个不同录音，拒绝翻唱混音和不可用项',()=>{
 const selection=song(10)
 selection.goal.work={names:['暮色']}
 const candidates=[selection.track,{...song(11).track,artists:['其他']},song(12,'归途 (Remix)').track,{...song(13).track,album:'其他作品'},{...song(14).track,blocked:true},{...song(15).track,more:'翻唱'},...[16,16,17,18].map(x=>song(x).track)]
 const r={query:'播放归途原版',selection,candidates}
 assert.deepEqual(backups(r).map(x=>x.id),['16','17'])
 for(const key of ['change','replay','playlist'])assert.deepEqual(backups({...r,[key]:true}),[])
})
test('过期清空当前和下一首，未知消息不生成状态',()=>{
 const {read,advance,m}=setup()
 read('正在播放：'+url(10)+'\n下一首：'+url(20)+'\n播放模式：单曲循环')
 advance(300000)
 read('甲说正在播放：'+url(10))
 assert.match(m.resolve('a','现在播放什么歌').reply,/没有/)
 assert.match(m.resolve('a','下一首是什么歌').reply,/没有/)
 assert.match(m.resolve('a','播放模式是什么').reply,/没有/)
})
test('换版只接受单一且不矛盾的当前和下一首 ID',()=>{
 const s=songMemory()
 const text='正在播放：'+url(10)+'\n下一首：'+url(20)
 for(const extra of ['\n下一首：'+url(30),'\n播放失败：'+url(20),'\n已暂停']){
  s.commit('!wn',song(20),song(10))
  assert.equal(s.confirm(msg(text+extra),'bot'),false)
 }
})

test('真实列表分行解析，仅返回歌姬明确列出的曲目',()=>{
 const {m,read,state}=setup()
 read('播放列表：\n1. [url]'+url(20)+'[/url]\n2. 《归途》')
 assert.match(m.resolve('a','队列里有什么歌').reply,/黄昏、归途/)
 assert.match(state('b'),/入队/)
 read('队列已清空')
 assert.match(m.resolve('a','播放列表里有哪些歌').reply,/清空/)
})
test('模式命令和下一首控制不被状态查询抢占',()=>{
 const {m}=setup()
 assert.equal(m.resolve('a','下一首').reply,undefined)
 assert.equal(m.resolve('a','切换成随机播放模式').reply,undefined)
 assert.match(m.resolve('a','下一首是什么').reply,/没有/)
})

test('模拟连续失败最多重试两次，保持插队，等待时新指令取消补发',async()=>{
 const request={query:'插播归途',prefix:'wn',selection:song(10),candidates:[11,12,13].map(i=>song(i).track)}
 let meta={job:{uid:'a'},request,attempt:0,remaining:backups(request)}
 let active=true,calls=0
 const env={ok:()=>active,tracker:{blocked:id=>Number(id)===Number(meta.request.selection.track.id)},gate:{global:10,last:new Map(),permit:()=>{calls++;return true}},ticket:()=>String(calls),clock:()=>100,sleep:async()=>{}}
 assert.equal(await planRetry(meta,{...env,sleep:async()=>{active=false}}),undefined)
 active=true
 for(const id of [11,12]){
  const plan=await planRetry(meta,env)
  assert.equal(plan.cmd,'!wn '+url(id))
  meta=plan.next
 }
 assert.equal(await planRetry({...meta,remaining:[song(13).track]},env),undefined)
 assert.equal(calls,2)
})

test('频道样本：模式、歌单、连续报幕、now 查询和歌手问答',()=>{
 const {m,read,events}=setup()
 m.tracker.watch('!mode 随机播放',{key:'mode'})
 read('播放模式已设置为：随机播放')
 assert.match(m.resolve('a','现在播放模式是什么').reply,/随机播放/)
 read('正在播放：Never More - 平田志穂子 / アトラスサウンドチーム')
 m.tracker.watch('!gd playlist',{key:'playlist'})
 read('已加载 292 首，正在播放：True Story')
 assert.match(m.resolve('b','歌单加载了多少首').reply,/292/)
 assert.match(m.resolve('b','队列还有几首歌').reply,/剩余数量还未确认/)
 const song='True Story - 釘宮理恵 / アトラスサウンドチーム [ペルソナ4 ザ・ゴールデン オリジナル・サウンドトラック]'
 read('♪ 正在播放: '+song)
 m.tracker.watch('!now',{key:'now'})
 read('正在播放：'+song+' (netease)')
 assert.deepEqual(events.filter(x=>x.kind==='command').map(x=>x.key),['mode','playlist','now'])
 assert.match(m.resolve('a','现在播放的是什么歌').reply,/True Story/)
 assert.match(m.resolve('b','这首谁唱的').reply,/釘宮理恵/)
 assert.match(m.resolve('a','现在这首歌是哪张专辑').reply,/ペルソナ4/)
 assert.match(m.resolve('b','上一首叫什么').reply,/Never More/)
 read('♪ 正在播放: 秒針を噛む - ずっと真夜中でいいのに。 [正しい偽りからの起床]')
 assert.match(m.resolve('a','现在放什么歌').reply,/秒針を噛む/)
 assert.match(m.resolve('a','上一首叫什么').reply,/True Story/)
})
test('无链接简版和详细版匹配同一请求，排除其他艺人的同名歌',()=>{
 const {m,read,state}=setup()
 m.submit('c',{track:{id:'33',title:'unhappy',artists:['其他']}})
 m.submit('d',{track:{id:'44',title:'unhappy',artists:['s0rrow']}})
 read('正在播放：unhappy - s0rrow')
 read('♪ 正在播放: unhappy - s0rrow [unhappy]')
 assert.match(state('c'),/未确认/)
 assert.match(state('d'),/正在播放/)
 assert.equal(m.resolve('c','现在播放什么歌').item.track.id,'44')
 assert.equal(m.resolve('c','现在这首歌是哪张专辑').info.album,'unhappy')
 assert.ok(!m.resolve('c','上一首歌叫什么').item)
})
test('无 ID 不可触发自动切歌，错误 UID 不得伪造文本报幕',()=>{
 const s=songMemory(),{m}=setup()
 s.commit('!wn',song(20),song(10))
 const event=msg('♪ 正在播放: 归途 - 南风\n下一首：黄昏 - 南风')
 assert.equal(s.confirm(event,'bot'),false)
 m.feedback({...event,invokerUID:'fake'},'bot')
 assert.match(m.resolve('c','现在播放什么歌').reply,/没有/)
})
