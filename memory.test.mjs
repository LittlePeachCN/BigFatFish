import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAnswers,conversation,route} from './answers.mjs'
test('最近二十轮、滑动过期与字符上限',()=>{
 let now=0
 const m=conversation(()=>now)
 for(let i=0;i<21;i++)m.add('问题'+i,'回答')
 assert.equal(m.history().length,40)
 assert.equal(m.history()[0].content,'问题1')
 now=1799999
 m.add('最后','有效')
 now+=1799999
 assert.equal(m.history().at(-1).content,'有效')
 now++
 assert.deepEqual(m.history(),[])
 for(let i=0;i<20;i++)m.add('问'.repeat(180),'答'.repeat(96))
 assert.equal(m.history().length,28)
 m.clear()
})
test('追问与控制分流',()=>{
 for(const q of ['那它的DLC呢','详细说说','忘掉之前的对话','记住代号蓝鲸','我刚才说了什么']){
  assert.equal(route('大肥鱼，'+q).question,q)
  assert.deepEqual(route(q,{},false),{})
 }
 assert.equal(route('继续播放').command,'!go')
 assert.equal(route('暂停').command,'!stop')
})
function setup(t){
 const chats=[],queries=[]
 let fail=false
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  const body=JSON.parse(opt.body)
  if(url.endsWith('/tts'))return fail?new Response('',{status:500}):new Response(Buffer.alloc(400))
  if(url.endsWith('/search')){
   queries.push(body.query)
   return Response.json({results:[{url:'https://example.org',summary:'网页原始资料'}]})
  }
  chats.push(body.messages.filter(x=>x.role!=='system'))
  return Response.json({choices:[{message:{content:'回答'+chats.length}}]})
 })
 return {bot:createAnswers({key:'mock'},'dry',()=>{}),chats,queries,setFail:x=>fail=x}
}
test('重新唤醒保留共享上下文，口令清空，重连清空',async t=>{
 const {bot,chats}=setup(t)
 await bot.speak('介绍星际拓荒')
 bot.interrupt()
 await bot.speak('那它的DLC呢')
 assert.deepEqual(chats[1].map(m=>m.content),['介绍星际拓荒','回答1','那它的DLC呢'])
 await bot.speak('忘掉之前的对话。')
 await bot.speak('刚才说了什么')
 assert.equal(chats[2].length,1)
 bot.reset()
 await bot.speak('继续讲讲')
 assert.equal(chats[3].length,1)
})
test('联网补充主题，摘要不进入历史，新问题不拼旧话题',async t=>{
 const {bot,chats,queries}=setup(t)
 await bot.speak('介绍一下星际拓荒')
 await bot.speak('查一下它的最新消息')
 await bot.speak('查一下长春今天天气')
 await bot.speak('那明天呢')
 assert.match(queries[0],/星际拓荒/)
 assert.doesNotMatch(queries[1],/星际拓荒/)
 assert.match(queries[2],/明天.*长春/)
 assert.doesNotMatch(JSON.stringify(chats[2].slice(0,-1)),/网页原始资料/)
})
test('播报失败和中断不会污染历史',async t=>{
 const {bot,chats,setFail}=setup(t)
 setFail(true)
 await bot.speak('失败')
 setFail(false)
 const task=bot.speak('打断')
 bot.interrupt()
 await task
 await bot.speak('重新提问')
 assert.equal(chats.at(-1).length,1)
})
