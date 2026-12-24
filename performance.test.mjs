import test from 'node:test'
import assert from 'node:assert/strict'
import {metricCache} from './music-cache.mjs'
import {cachedSearch} from './catalog.mjs'
import {musicContext} from './music-context.mjs'
import {createPicker,row} from './original.mjs'

test('真实零值可缓存；未知、异常、负值不进入缓存；超时后重读',async()=>{
 let time=0,reads=0
 const c=metricCache(()=>time)
 const get=async value=>c.number('hearts','1',async()=>{reads++;return value})
 await assert.rejects(c.number('hearts','1',async()=>{throw Error('断网')}))
 for(const v of [null,-1,0])assert.equal(await get(v),v)
 time=59999;assert.equal(await get(17),0)
 time=60000;assert.equal(await get(17),17)
 assert.equal(reads,4)
})
test('批量热度只补查缺失项，blocked 不持久化，部分失败仍保留有效值',async()=>{
 const c=metricCache()
 await c.batch(['a','b','c'],async()=>new Map([['a',{pop:0}],['b',{pop:85,blocked:true}],['c',{pop:null}]]))
 const d=await c.batch(['a','b','c','c'],async ids=>{assert.deepEqual(ids,['b','c']);throw Error('超时')})
 assert.equal(d.get('a').pop,0);assert.equal(d.size,1)
})
test('容量有界，清理期间返回的查询不重新填充缓存',async()=>{
 const c=metricCache(()=>0,2)
 for(let i=0;i<5;i++)await c.number('comments',i,async()=>i)
 assert.equal(c.size(),2)
 let finish
 const p=c.number('hearts',7,()=>new Promise(done=>{finish=done}))
 c.clear();finish(10);await p;assert.equal(c.size(),0)
 let calls=0
 const q=cachedSearch(async()=>[{id:++calls}])
 const old=q('晴天');q.clear();await old
 assert.equal((await q('晴天'))[0].id,2)
})
test('空闲时不重建快照，超时、反馈、过期和清空仍然通知界面',()=>{
 let now=0
 const m=musicContext(()=>now)
 m.submit('a',{track:{title:'晴天',id:'10',artists:['周杰伦']}})
 m.overview()
 for(let i=0;i<2000;i++){m.tracker.tick();assert.equal(m.changed(),false)}
 now=20000;m.tracker.tick();assert.ok(m.changed());assert.match(m.overview()[0].state,/超时/)
 m.feedback({targetMode:2,invokerUID:'bot',message:'正在播放：晴天 - 周杰伦'},'bot')
 assert.ok(m.changed());assert.equal(m.overview()[0].kind,'当前播放')
 now+=300000;assert.ok(m.changed());assert.ok(!m.overview().some(x=>x.kind==='当前播放'))
 now+=1800000;assert.ok(m.changed());assert.deepEqual(m.overview(),[])
 m.clear();assert.ok(m.changed())
})
test('重复点播复用指标，保留每次模型判断，清缓存恢复读取，并发上限为四',async()=>{
 let reads=0,active=0,peak=0,ds=0
 const data=Array.from({length:8},(_,i)=>row({id:i+1,name:'晴天',artists:[{name:'周杰伦'}]}))
 async function probe(value){reads++;active++;peak=Math.max(peak,active);await new Promise(done=>setImmediate(done));active--;return value}
 const pick=createPicker({},()=>{},{
  search:async()=>structuredClone(data),
  think:async(k,p,d)=>{ds++;return d.candidates?{index:0}:{title:'晴天',artist:'周杰伦'}},
  redCount:id=>probe(Number(id)),commentTotal:id=>probe(Number(id)),
  popularity:ids=>probe(new Map(ids.map(id=>[id,{pop:50}])))
 })
 const run=async()=>assert.match(await pick({query:'播放晴天'}),/id=8$/)
 await run();await run();assert.equal(reads,17)
 pick.clearCache();await run()
 assert.equal(reads,34);assert.equal(ds,6);assert.ok(peak<=4)
})
