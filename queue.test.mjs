import test from 'node:test'
import assert from 'node:assert/strict'
import {mention,scheduler,pause} from './queue.mjs'
import {createAnswers} from './answers.mjs'
const peers=new Map([[1,{uid:'bot'}],[2,{uid:'alice'}],[3,{uid:'music'}]])
test('only explicit mentions from a verified channel speaker',()=>{
 const read=over=>mention({invokerID:2,invokerUID:'alice',targetMode:2,message:'@大肥鱼 你好',...over},peers,1,'music')
 assert.equal(read({}).text,'你好')
 assert.equal(read({message:'＠大肥鱼，天气'}).text,'天气')
 assert.equal(read({message:'[URL=client://1/xxx~name]@大肥鱼[/URL] 你好'}).text,'你好')
 for(const over of [{invokerID:1,invokerUID:'bot'},{invokerID:3,invokerUID:'music'},{targetMode:1},{targetMode:3},{invokerUID:'other'},...['你好','提到了@大肥鱼 你好','@大肥鱼哥 你好','[URL=client://2/xxx]@大肥鱼[/URL] 你好','@大肥鱼','@大肥鱼 '+ 'a'.repeat(181)].map(message=>({message}))])assert.equal(read(over),undefined)
})
const make=options=>scheduler({fast:t=>t==='切歌',notice:()=>{},valid:()=>true,log:()=>{},...options})
async function drain(q){
 for(let i=0;i<180&&q.size();i++)await pause(5)
 assert.equal(q.size(),0)
}
test('two overlapping voice inputs, reversed synthesis order, single ordered speaker',async()=>{
 let active=0,peak=0,reading=0,max=0
 const out=[]
 const q=make({transcribe:async wav=>{peak=Math.max(peak,++active);await pause(8);active--;return wav},run:async(j,t)=>{
  await pause(t==='A'?35:1);await j.enter('voice')
  max=Math.max(max,++reading);out.push(t);await pause(8);reading--
 }})
 for(const uid of ['A','B','C'])q.submit({uid,wav:uid})
 await drain(q)
 assert.deepEqual(out,['A','B','C']);assert.equal(peak,2);assert.equal(max,1)
})
test('fast control and text do not wait for long speech, contextual question does',async()=>{
 const out=[]
 const q=make({run:async(j,t)=>{
  if(t==='语音'){await j.enter('voice');await pause(40)}
  if(t==='文字')await j.enter('text')
  out.push(t)
 }})
 for(const text of ['语音','文字','那它呢','切歌'])q.submit({text,uid:text})
 await drain(q)
 assert.ok(out.indexOf('文字')<out.indexOf('语音'));assert.ok(out.indexOf('切歌')<out.indexOf('语音'));assert.equal(out.at(-1),'那它呢')
})
test('only owner cancels, limits and reset drop stale deliveries',async()=>{
 const out=[],msgs=[]
 const q=make({perUser:1,notice:(j,m)=>msgs.push(m),run:async(j,t)=>{
  await j.enter('voice');await pause(25);if(q.alive(j))out.push(t)
 }})
 q.submit({uid:'a',text:'第一'})
 q.submit({uid:'b',text:'第二'})
 await pause(5)
 q.submit({uid:'b',text:'第三'})
 q.submit({uid:'a',text:'停止播报'})
 await drain(q)
 assert.deepEqual(out,['第二']);assert.match(msgs.join(''),/排队已满/)
 q.submit({uid:'c',text:'离开'});await pause(5);q.drop();await pause(35)
 assert.deepEqual(out,['第二'])
})
test('song actions are ordered, failure and timeout unblock waiting jobs',async()=>{
 const out=[]
 const q=make({timeout:70,run:async(j,t)=>{
  if(t==='卡住')return new Promise(()=>{})
  if(t==='失败')throw Error()
  if(t==='第一首')await pause(15)
  await j.enter('music')
  if(q.alive(j))out.push(t)
 }})
 for(const text of ['卡住','失败','第一首','第二首'])q.submit({uid:text,text})
 await drain(q);assert.deepEqual(out,['第一首','第二首'])
})
test('text and voice share speaker-labelled context, no raw UID sent to AI',async t=>{
 const posts=[],requests=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  requests.push(JSON.parse(opts.body))
  return Response.json({choices:[{message:{content:'记得这件事。'}}]})
 })
 const bot=createAnswers({key:'dummy',reply:'text'},'live',()=>{},assert.fail,line=>posts.push(line))
 const q=make({run:(j,s)=>bot.decide(s,{},true,false,null,()=>q.alive(j),null,j)})
 q.submit({uid:'secret-id',speaker:'成员3',source:'voice',text:'我喜欢科幻'})
 q.submit({uid:'secret-2',speaker:'成员4',source:'text',display:'小王',text:'那他喜欢什么'})
 await drain(q)
 assert.equal(posts.length,2);assert.match(posts[1],/@小王/)
 const prompt=JSON.stringify(requests[1])
 for(const s of ['成员3','成员4','我喜欢科幻'])assert.ok(prompt.includes(s))
 assert.doesNotMatch(prompt,/secret-/)
})

test('a full queue still accepts spoken cancellation from its owner',async()=>{
 const msgs=[]
 const q=make({limit:1,perUser:1,notice:(j,m)=>msgs.push(m),transcribe:async wav=>wav,run:async j=>{await j.enter('voice');await pause(80)}})
 const first=q.submit({uid:'a',text:'讲个故事'})
 await pause(5)
 q.submit({uid:'a',wav:'取消我的问题'})
 await drain(q)
 assert.ok(first.signal.aborted)
 assert.match(msgs.join(''),/已取消/)
})
test('same speaker waits for own history, priority control bypasses it',async()=>{
 const out=[]
 const q=make({run:async(j,t)=>{
  if(t==='讲讲东莞')await pause(30)
  out.push(t)
 }})
 for(const text of ['讲讲东莞','介绍长春','切歌'])q.submit({uid:'a',text})
 await drain(q)
 assert.deepEqual(out,['切歌','讲讲东莞','介绍长春'])
})
test('disabled text search never contacts a search service',async t=>{
 const posts=[],urls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  urls.push(url)
  assert.ok(!JSON.parse(opts.body).tools?.some(x=>x.function?.name==='search_web'))
  return Response.json({choices:[{message:{content:'回答'}}]})
 })
 const bot=createAnswers({key:'mock',textWeb:false},'live',()=>{},assert.fail,x=>posts.push(x))
 const q=make({run:(j,s)=>bot.decide(s,{},true,false,null,()=>q.alive(j),null,j)})
 q.submit({uid:'a',source:'text',text:'今天东莞天气如何'})
 await drain(q)
 assert.equal(urls.length,1)
 assert.match(posts.join(''),/联网搜索已关闭/)
})
