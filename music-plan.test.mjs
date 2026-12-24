import test from 'node:test'
import assert from 'node:assert/strict'
import {choices,planFor,publicEvidence,evidenceFor,supported} from './music-plan.mjs'
import {createPicker,row,intent} from './original.mjs'
const title='归途'
const goal={title,artist:'',ambiguous:true}
const tracks=['南风','北海'].map((name,i)=>row({id:100+i,name:title,ar:[{name}],al:{name:'专辑'+i}}))
const sources=['one.example','two.example'].map(host=>({url:'https://'+host,summary:'游戏暮色配乐归途 歌手北海'}))
const setup=(extra={},cfg={})=>createPicker(cfg,()=>{},{
 search:async()=>tracks,
 evidence:async()=>sources,
 think:async(k,s,d)=>d.evidence?{index:1,sources:[0,1],id:777}:goal,
 ...extra
})
test('搜索规划限制数量、标题、出处和指令，不信任指定 ID',()=>{
 const plan=planFor({id:4,reference:111,source:'假出处',queries:['归途 !x','归途 https://t.cn','无关','归途 北海','归途 北海','归途 歌曲','归途 LIVE']},goal,'放归途')
 assert.deepEqual(plan.queries,['归途 北海','归途 歌曲'])
 assert.equal(plan.source,'')
 assert.ok(!plan.reference&&!plan.id)
})
test('模型规划的查询能补齐第一轮没找到的候选，同时保留原话和插队',async()=>{
 const req=intent('下一首放归途')
 req.spoken='下一首帮我整一首暮色里的归途'
 let raw
 const pick=setup({think:async(k,s,d)=>{
  if(d.evidence)return {index:0,sources:[0,1]}
  raw=d.spoken
  return {title,artist:'北海',source:'暮色',queries:['归途 暮色 原声'],verify:true}
 },search:async q=>q==='归途 暮色 原声'?[tracks[1]]:[]})
 assert.equal(await pick(req),'!wn https://music.163.com/song?id=101')
 assert.ok(req.queries.includes('归途 暮色 原声')&&req.queries.length<=6)
 assert.equal(raw,req.spoken)
 assert.match(req.basis,/联网/)
})
test('两个网站支持真实曲库候选，忽略模型夹带的 ID',async()=>{
 const r=intent('播放归途')
 assert.match(await setup()(r),/id=101$/)
 assert.equal(r.selection.goal.artist,'北海')
})
test('重复网站、错曲与无出处摘要不能用于交叉核对',async()=>{
 const e=await evidenceFor({...goal,source:'暮色'},async()=>[sources[0],sources[0],{url:'https://a.example',title:'归途 北海'},{url:'https://b.example',title:'暮色 北海'}],()=>true,()=>{})
 assert.equal(e.length,1)
 assert.equal(supported({index:1,sources:[0,0]},tracks,e),undefined)
})
test('越界、重复序号、歌手无关及网络异常均不自动发送',async()=>{
 for(const reply of [{index:4,sources:[0,1]},{index:1,sources:[0,9]},{index:1,sources:[0,0]},{index:0,sources:[0,1]},null]){
  const req=intent('放归途')
  const pick=setup({think:async(k,s,d)=>d.evidence?reply:goal,evidence:async()=>{if(!reply)throw Error('offline');return sources}})
  assert.equal(await pick(req),undefined)
  assert.ok(req.pendingChoice&&!req.selection)
 }
})
test('禁止联网时只询问本人，确认使用实际 ID，保留插队语义',async()=>{
 const req=intent('下一首放归途')
 let calls=0
 req.noWeb=true
 assert.equal(await setup({evidence:async()=>{calls++;return sources}})(req),undefined)
 assert.equal(calls,0)
 const options=choices()
 options.save('A',req.pendingChoice)
 assert.equal(options.take('B','第二首'),undefined)
 assert.match(options.take('A','第四首').localAnswer,/没有这个序号/)
 assert.equal(options.take('A','大肥鱼，后面那个。').command,'!wn https://music.163.com/song?id=101')
 assert.equal(options.take('A','第二首'),undefined)
})
test('过期、取消、离开与换话题清除待选项',async()=>{
 const req=intent('放归途')
 await setup({},{browse:false})(req)
 let time=0
 const opts=choices(()=>time)
 opts.save('A',req.pendingChoice);time=120000
 assert.match(opts.take('A','第一首').localAnswer,/过期/)
 for(const q of ['算了','第二首是谁唱的','切歌','不要播放第二首']){
  opts.save('A',req.pendingChoice)
  assert.ok(!opts.take('A',q)?.command)
  assert.equal(opts.take('A','第二首'),undefined)
 }
 opts.save('A',req.pendingChoice);opts.clear()
 assert.equal(opts.take('A','1'),undefined)
})
test('取消中的网络请求不产生选曲或追问',async()=>{
 let active=true
 const req=intent('播放归途')
 assert.equal(await setup({evidence:async()=>{active=false;return sources}})(req,()=>active),undefined)
 assert.ok(!req.selection&&!req.pendingChoice)
})
test('公开资料检索只传音乐关键词，不传原始请求和成员资料',async t=>{
 let sent
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  sent=JSON.parse(opt.body)
  return Response.json({results:sources})
 })
 const result=await evidenceFor({...goal,uid:'secret',preference:'private'},q=>publicEvidence('mock',q),()=>true,()=>{})
 assert.equal(result.length,2)
 assert.equal(sent.query,'归途 原唱 原声 发行')
 let calls=0
 await evidenceFor({title:'token 123456789'},async()=>{calls++},()=>true,()=>{})
 assert.equal(calls,0)
})


test('近音歧义只列实际命中的同歌手录音，确认后记住真实曲名',async()=>{
 const r=intent('放赤黑决战')
 const pick=setup({
  think:async()=>({title:'赤黑决战',artist:'薄彩生',ambiguous:true,alternatives:['赤黑断龙','赤黑诀别','错曲']}),
  search:async q=>['赤黑断龙','赤黑诀别'].flatMap((name,i)=>q.startsWith(name)?[row({name,id:300+i,ar:[{name:'薄彩生'}]})]:[])
 })
 assert.equal(await pick(r),undefined)
 assert.match(r.pendingChoice.question,/赤黑断龙.*赤黑诀别/)
 const list=choices()
 list.save('u',r.pendingChoice)
 const chosen=list.take('u','后面那个')
 assert.match(chosen.command,/301$/)
 assert.equal(chosen.selection.goal.title,'赤黑诀别')
})
const skyRequest='播放一首《空之轨迹》的《心之所在》。'
const recording=(id,name,album)=>row({id,name,ar:[{name:'测试歌手'}],al:{name:album}})
const unrelated=Array.from({length:8},(_,i)=>recording(800+i,'心之所在','东方project'))
test('首轮先读原话，曲库八首无关同名曲不能盖过指定录音',async()=>{
 const events=[],req={query:'心之所在',spoken:skyRequest,prefix:'wn'}
 const pick=createPicker({},()=>{},{
  think:async(k,p,d)=>{events.push(d.spoken);return {title:'心之所在',artist:'空之轨迹',id:800}},
  search:async q=>{events.push(q);return unrelated},
  lookupRecording:async id=>[recording(id,'星の在り処','测试原声')]
 })
 assert.equal(await pick(req),'!wn https://music.163.com/song?id=3322031952')
 assert.equal(events[0],skyRequest)
 assert.match(events[1],/星の在り処 空の軌跡/)
 assert.deepEqual(req.candidates.map(x=>x.id),['3322031952'])
 assert.match(req.analysis,/空之轨迹.*心之所在.*星の在り処/)
})
test('错误详情与无关作品不进入追问，仍要复查',async()=>{
 let ds=0,web=0
 const req=intent(skyRequest)
 const pick=createPicker({},()=>{},{
  think:async()=>{ds++;return {title:'心之所在'}},
  search:async()=>[...unrelated,recording(900,'星の在り処','无关专辑')],
  lookupRecording:async id=>[recording(id,'其他歌','其他游戏')],
  evidence:async()=>{web++;return []}
 })
 await assert.rejects(pick(req),/已排除无关同名曲/)
 assert.equal(ds,2);assert.equal(web,1)
 assert.ok(!req.pendingChoice&&!req.selection&&!req.candidates?.length)
})
test('其他作品也按 DS 提供的原文名筛选专辑',async()=>{
 const req=intent('播放《暮色》的《归途》')
 const pick=createPicker({},()=>{},{
  think:async(k,p,d)=>d.candidates?{index:0}:{title:'Homebound',source:'暮色',sourceType:'work',workAliases:['Twilight']},
  search:async()=>[recording(901,'Homebound','Another Game'),recording(902,'Homebound','Twilight OST')]
 })
 assert.equal(await pick(req),'!w https://music.163.com/song?id=902')
 assert.deepEqual(req.candidates.map(x=>x.id),['902'])
})
test('已知曲目也先分析，取消后停止，控制命令不进模型',async()=>{
 let active=true,calls=0,queries=0
 const pick=createPicker({},()=>{},{think:async()=>{calls++;active=false;return {}},search:async()=>{queries++;return []}})
 assert.equal(await pick({command:'!skip'}),'!skip')
 assert.equal(calls,0)
 assert.equal(await pick(intent('播放松原みき的 Stay With Me'),()=>active),undefined)
 assert.equal(calls,1);assert.equal(queries,0)
})
