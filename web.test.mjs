import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route,createAnswers} from './answers.mjs'
test('联网问答与点歌',()=>{
 for(const q of ['联网查一下今天长春天气','帮我搜一下今天的新闻','查一下GTA6发售时间','东莞明天天气','联网告诉我今日头条']){
  assert.equal(route('大肥鱼，'+q).question,q)
  assert.deepEqual(route(q,{},false),{})
 }
 assert.ok(route('播放天气预报').query)
})
for(const mode of ['summary','snippet','empty','403','429','bad','timeout','auto','plain','city'])test('搜索 '+mode,async t=>{
 const spoken=[],steps=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const body=JSON.parse(opts.body)
  if(url.endsWith('/tts')){spoken.push(body.text);return new Response(Buffer.alloc(2400))}
  if(url.endsWith('/search')){
   steps.push('search')
   if(mode==='timeout')throw new DOMException('timeout','TimeoutError')
   if(+mode)return new Response('',{status:+mode})
   if(mode==='bad')return Response.json({})
   return Response.json({results:mode==='empty'?[]:[{url:'https://example.org/a',[mode==='snippet'?'snippet':'summary']:'模拟网页资料'}]})
  }
  steps.push(body.tools?'auto':body.messages.at(-1).content.includes('模拟网页资料')?'grounded':'missing')
  if(mode==='auto'&&body.tools)return Response.json({choices:[{message:{server_tool_calls:[{status:'failed'}]}}]})
  return Response.json({choices:[{message:{content:'测试答案[1]。'}}]})
 })
 await createAnswers({key:'mock'},'lookup',()=>{}).speak(mode==='plain'||mode==='auto'?'为什么会下雨？':mode==='city'?'今天天气怎么样？':'联网查一下今天长春天气')
 assert.equal(spoken.length,1)
 assert.match(spoken[0],({empty:/为空/,403:/拒绝/,429:/频繁/,bad:/格式/,timeout:/超时/,city:/城市/})[mode]||/^测试答案。$/)
 assert.deepEqual(steps,mode==='auto'?['auto','search','grounded']:mode==='plain'?['auto']:mode==='city'?[]:['summary','snippet'].includes(mode)?['search','grounded']:['search'])
})
