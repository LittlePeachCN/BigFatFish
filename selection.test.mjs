import {test} from 'node:test'
import assert from 'node:assert/strict'
import {orderTracks,cachedSearch,versionOf} from './catalog.mjs'
import {createPicker,row,intent} from './original.mjs'
import {musicRecord} from './activity.mjs'
const title='Flower In A Hurricane'
const song=(id,artist,hearts,plays,pop=80)=>row({id,name:title,ar:[{name:artist,id:99}],al:{id:87,name:'GTAVI',playCount:1000000},redCount:hearts,playCount:plays,pop,dt:215000,publishTime:1234567890000})
const low=song(1,'Justice',10,800),high=song(2,'Justice',50000,750),cover=song(3,'Someone',80000,9000)
function picker(search,extra={}){
 return createPicker({},()=>{},{search,byReference:async()=>[],think:async(k,s,d)=>d.versions?{unrelated:[]}:d.ranking?{index:0}:d.candidates?{index:0,originals:[0,1]}:{title,artist:'Justice'},...extra})
}
test('同一请求同时指定原版和红心，绝不放宽歌手限制',async()=>{
 const r=intent('播放 Flower In A Hurricane 红心最多的原版')
 const url=await picker(async()=>[low,cover,high])(r)
 assert.match(url,/id=2$/)
 assert.equal(r.metric,'hearts')
 assert.equal(musicRecord(r,null,'test').candidates[0].score,100)
})
test('按指定播放量跨版本比较，仍保持插队',async()=>{
 const req=intent('下一首放 Flower In A Hurricane 播放量最高的版本')
 assert.equal(await picker(async()=>[low,cover,high])(req),'!wn https://music.163.com/song?id=3')
})
test('综合评分避免微小播放差异压倒显著红心差异',async()=>{
 const req=intent('播放 Flower In A Hurricane')
 assert.match(await picker(async()=>[low,high])(req),/id=2$/)
 assert.equal(req.metric,'weighted')
 assert.ok(req.candidates[1].score>req.candidates[0].score)
})
test('扩展检索从简化英文名取回缺失原版，重复 ID 只比较一次',async()=>{
 const q=[]
 const req=intent('播放 Flower In A Hurricane')
 assert.match(await picker(async s=>{q.push(s);return s==='Flower Hurricane'?[high,high]:[cover]})(req),/id=2$/)
 assert.ok(q.length<=6)
 assert.equal(req.candidates.length,2)
})
test('原版未核实则禁止改放其他版本',async()=>{
 await assert.rejects(picker(async()=>[cover])(intent('播放 Flower In A Hurricane 红心最多的原版')),/原版/)
})
test('歌曲详情和专辑字段互相隔离，真实零值保留',()=>{
 const x=song(6,'Justice',0,null)
 assert.deepEqual([x.plays,x.hearts,x.albumId,x.artistIds[0],x.duration,x.released],[null,0,'87','99',215000,1234567890000])
 assert.equal(row({name:'a',id:1,artists:{}}),null)
})
test('评论总数显式排序，评论点赞不可冒充',async()=>{
 const req=intent('播放 Flower In A Hurricane 评论最多的版本')
 const url=await picker(async()=>[high,low],{commentTotal:async id=>id==='1'?400:3})(req)
 assert.match(url,/id=1$/)
 assert.equal(req.metric,'comments')
 assert.equal(row({name:title,id:8,ar:[{name:'x'}],likedCount:700}).comments,null)
})
test('缺失播放量时采用共同可比指标并标明范围',()=>{
 const r={}
 const [x]=orderTracks([{plays:5000,hearts:2},{plays:null,hearts:300}],'播放量最高',r)
 assert.equal(x.hearts,300)
 assert.match(r.comparison,/播放量不全.*红心 2\/2/)
})
test('受限曲目详情在排序前排除',async()=>{
 const req=intent('播放 Flower In A Hurricane')
 const url=await picker(async()=>[song(1,'Justice',8,null,null),song(2,'Justice',800,null,null)],{popularity:async()=>new Map([['2',{blocked:true}]])})(req)
 assert.match(url,/id=1$/)
})
test('现场版本筛选不会回落到普通录音',async()=>{
 const req=intent('播放 Flower In A Hurricane 现场版')
 const live={...low,title:title+' (Live)'}
 assert.equal(versionOf(live),'现场')
 assert.match(await picker(async()=>[high,live])(req),/id=1$/)
})
test('搜索缓存仅复用成功响应，隔离修改并过期',async()=>{
 let now=0,n=0
 const read=cachedSearch(async()=>++n===1?[]:[{id:1,artists:['A']}],()=>now)
 assert.deepEqual(await read('X'),[])
 const rows=await read('X');rows[0].artists.push('Bad')
 assert.deepEqual((await read('x'))[0].artists,['A'])
 assert.equal(n,2)
 now=120000;await read('x')
 assert.equal(n,3)
})


test('中英文近音只用于复查，拒绝短词及明显异曲',async()=>{
 const {sameSound}=await import('./phonetic.mjs')
 assert.ok(sameSound('赤黑决别','赤黑诀别'))
 assert.ok(sameSound('hurrikane','hurricane'))
 assert.ok(sameSound('fotograph','photograph'))
 assert.ok(!sameSound('隐世仁灵','隐世'))
 assert.ok(!sameSound('it','at'))
})
test('单曲评论接口只读取总数并校验请求域名',async t=>{
 const urls=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const u=new URL(url)
  urls.push(u)
  if(u.pathname.startsWith('/api/search/'))return Response.json({code:200,result:{songs:[1,2].map(id=>({id,name:title,ar:[{name:'Justice'}],al:{name:'GTAVI'},redCount:42,playCount:10,pop:65}))}})
  if(u.pathname.startsWith('/api/v1/resource/comments/'))return Response.json({code:200,total:u.pathname.endsWith('_1')?10:120,comments:[{likedCount:9999}]})
  throw Error('unexpected')
 })
 const req=intent('播放 Flower In A Hurricane 评论最多的原版')
 assert.match(await picker(undefined)(req),/id=2$/)
 assert.equal(req.candidates[0].comments,10)
 assert.ok(urls.every(x=>x.hostname==='music.163.com'))
})
