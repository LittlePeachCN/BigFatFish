import test from 'node:test'
import assert from 'node:assert/strict'
import {musicPanel,coverUrl} from './music-panel.mjs'
import {musicRecord} from './activity.mjs'
import {musicContext} from './music-context.mjs'
import {cachedSearch} from './catalog.mjs'
const track={id:'102',title:'晴天',artists:['示例歌手'],album:'专辑',cover:'https://p1.music.126.net/a/b.jpg'}
const req={query:'播放晴天',selection:{goal:{title:'晴天',artist:'示例歌手'},track},candidates:[track,{...track,id:'103',blocked:true}]}
function start(){
 let now=0
 const state={active:true,live:true,online:true},sent=[],saved=[]
 const panel=musicPanel({availability:()=>state,send:async cmd=>sent.push(cmd),save:async(a,r,s)=>saved.push([a,r.owner,s.track.id]),clear:()=>{},clock:()=>now})
 panel.remember('key',req,{uid:'secret'},musicRecord(req,{},'测试'))
 return {state,sent,saved,panel,advance:n=>now+=n}
}
test('面板只执行固定指令，支持五种播放模式，重复点击限速',async()=>{
 const {panel,advance,sent}=start()
 await assert.rejects(panel.run({action:'!clear'}))
 for(const action of ['random','loop','single','ordered','shuffle','now','pause','resume','prev','next']){
  await panel.run({action});await assert.rejects(panel.run({action}),/过快/);advance(1400)
 }
 assert.deepEqual(sent,['!mode 随机播放','!mode 循环播放','!mode 单曲循环','!mode 顺序播放','!mode 随机循环','!now','!stop','!go','!s','!x'])
})
test('只接受本机缓存的候选并校验时限，切换频道后失效',async()=>{
 const {panel,sent,advance}=start()
 const data={key:'key',songId:'102',action:'insert'}
 for(const songId of ['103','104','102 !x'])await assert.rejects(panel.run({...data,songId}))
 await panel.run(data);assert.deepEqual(sent,['!wn https://music.163.com/song?id=102'])
 advance(1800000);await assert.rejects(panel.run(data))
 const next=start();next.panel.reset();await assert.rejects(next.panel.run(data))
})
test('试运行、离线、暂停均不会发歌；保存偏好只归属实际点歌人',async()=>{
 const {panel,state,sent,saved}=start()
 const data={key:'key',songId:'102',action:'pin',owner:'forged'}
 state.live=false;await assert.rejects(panel.run(data));assert.match(await panel.run({action:'next'}),/预览/)
 state.live=true;state.online=false;await assert.rejects(panel.run({action:'next'}))
 state.online=true;state.paused=true;await assert.rejects(panel.run({action:'next'}))
 state.paused=false;await panel.run(data);assert.deepEqual(saved,[['pin','secret','102']]);assert.deepEqual(sent,[])
})
test('播放与上下文分别暴露显示字段，隐藏 UID 和内部请求',()=>{
 const m=musicContext()
 m.submit('secret',req.selection,'示例成员',false,{request:{key:'private'}})
 m.feedback({invokerUID:'bot',targetMode:2,message:'♪ 正在播放: 晴天 - 示例歌手 [专辑]\n播放模式：循环播放\n下一首：夜曲'},'bot')
 const data=m.tracker.snapshot()
 assert.equal(data.title,'晴天');assert.equal(data.playMode,'循环播放');assert.equal(data.next,'夜曲');assert.equal(data.label,'示例成员')
 assert.doesNotMatch(JSON.stringify([data,m.overview()]),/secret|private/)
 assert.equal(coverUrl(track.cover),'https://p1.music.126.net/a/b.jpg?param=240y240')
 assert.equal(coverUrl('https://p1.music.126.net.example.com/x'),'')
 m.clear();assert.equal(m.overview().length,0)
})
test('候选参考分不伪造缺失人气，清缓存后重新检索',async()=>{
 const s=musicRecord(req,{},'待确认').candidates[0]
 assert.equal(s.total,100);assert.equal(s.score,null);assert.equal(s.plays,null)
 let n=0
 const query=cachedSearch(async()=>{n++;return [track]})
 await query('晴天');await query('晴天');query.clear();await query('晴天');assert.equal(n,2)
})
