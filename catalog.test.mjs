import {cachedSearch} from './catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {row,matches,createPicker} from './original.mjs'
import {route} from './answers.mjs'
const title='Flower In A Hurricane'
const name=title+' (feat. Tame Impala, SZA, King Gizzard & the Lizard Wizard) [From GTAVI: Original Score]'
const goal={title,artist:'Justice'}
const raw={id:3448337966,name,artists:[{name:'Justice'},{name:'SZA'}],redCount:500,pop:95}
const original=row(raw)
const cover=row({...raw,id:22,name:title,artists:[{name:'Other'}],redCount:9999})
const make=(services)=>createPicker({key:'mock',ai:false},()=>{},{think:async(k,p,d)=>d.spoken?goal:assert.fail('不应借模型猜测已确认的原版'),popularity:async()=>new Map(),byReference:async()=>[],...services})
test('完整合作署名和原声标注，剔除混音、翻唱、错误歌手和相似曲名',()=>{
 assert.ok(matches(original,goal))
 for(const suffix of [' (Remix)',' (Live)',' (Cover)',' Two'])assert.ok(!matches(row({...raw,name:name+suffix}),goal))
 assert.ok(!matches(cover,goal))
 assert.ok(matches(row({...raw,name:'Different Song (feat. B) [From Some Film]'}),{...goal,title:'Different Song'}))
})
test('首轮误命中短名低红心版，第二轮搜索才有原版',async()=>{
 const seen=[]
 const picker=make({search:async q=>{
  seen.push(q)
  return q===title?[cover,original]:[row({...raw,id:12,name:title,redCount:3})]
 }})
 assert.equal(await picker(route('下一首放 Flower In A Hurricane')),'!wn https://music.163.com/song?id=3448337966')
 assert.deepEqual(seen,[title+' Justice',title])
})
test('真实格式模拟，搜索只返回翻唱，详情按 ID 二次核验；拒绝错配和无版权',async t=>{
 let detail=raw
 t.mock.method(globalThis,'fetch',async url=>{
  const u=new URL(url)
  assert.equal(u.hostname,'music.163.com')
  assert.equal(u.searchParams.get('ids'),'[3448337966]')
  return Response.json({code:200,songs:[detail]})
 })
 const picker=make({search:async()=>[cover],byReference:undefined})
 assert.match(await picker(route('播放 Flower in a Hurricane')),/3448337966$/)
 for(detail of [{...raw,id:1},{...raw,privilege:{st:-1}},{...raw,name:'Other'},{...raw,artists:[{name:'Cover'}]}])
  await assert.rejects(picker(route('播放 Flower in a Hurricane')),/Justice/)
})
test('普通歌曲合并两轮并按同级原版完整指标选取，模型不能覆盖更高红心',async()=>{
 const picker=make({search:async q=>[row({...raw,id:q==='晴天'?2:1,name:'晴天',redCount:q==='晴天'?500:5})],
 think:async(_,p,data)=>data.candidates?{index:0,originals:[0,1]}:{title:'晴天',artist:'Justice'}})
 assert.match(await picker(route('放晴天')),/id=2$/)
})
test('影之刃零与曲名颠倒，仍保留原声出处与曲名',async()=>{
 const ost=row({id:3455173809,name:'赤黑断龙',ar:[{name:'薄彩生'},{name:'8:48'}],al:{name:'影之刃零原声曲辑'}})
 const seen=[]
 const pick=make({search:async q=>{seen.push(q);return [ost]},think:async()=>({index:0})})
 const r=route('播放赤黑断龙的隐世仁灵')
 assert.match(await pick(r),/3455173809$/)
 assert.ok(seen.includes('赤黑断龙 薄彩生'))
 const bad=make({search:async()=>[{...ost,album:'影之刃原声音乐辑'}]})
 await assert.rejects(bad(route('播放影之刃零的赤黑断龙')),/未核实/)
})
test('原始请求优先于错误的工具参数，禁止四字截成两字换歌手',async()=>{
 const {safeRetry}=await import('./correction.mjs')
 assert.equal(safeRetry('隐世仁灵','隐世','赤黑断龙','蒲梦君'),false)
 assert.equal(safeRetry('隐世仁灵','隐世','',''),false)
 assert.equal(safeRetry('七里乡','七里香','周杰伦','周杰伦'),true)
 const pick=make({search:async()=>[row({id:3455172912,name:'赤黑诀别',ar:[{name:'薄彩生'}],al:{name:'影之刃零原声曲辑'}})],think:async()=>({index:0})})
 const r=route('播放隐世')
 r.spoken='帮我放一下影之刃零的赤黑决别'
 assert.match(await pick(r),/3455172912$/)
})

test('cachedSearch coalesces concurrent identical queries and isolates clones',async()=>{
 let calls=0
 const load=async q=>{calls++;await new Promise(r=>setTimeout(r,15));return [{id:42,title:q}]}
 const search=cachedSearch(load)
 const [a,b,c]=await Promise.all([search('晴天 周杰伦'),search('  晴天   周杰伦 '),search('晴天 周杰伦')])
 assert.equal(calls,1)
 assert.deepEqual(a,b)
 a[0].title='mutated'
 assert.equal(c[0].title,'晴天 周杰伦')
})
