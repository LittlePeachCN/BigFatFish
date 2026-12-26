import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createAnswers} from './answers.mjs'
import {toolsFor,decodeCall} from './decision.mjs'
const call=(name,args)=>({type:'function',id:'one',function:{name,arguments:JSON.stringify(args)}})
const invoke=(name,args)=>({tool_calls:[call(name,args)]})
function setup(t,replies){
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const body=JSON.parse(opts.body)
  calls.push([url,body])
  if(url.endsWith('/tts'))return new Response(Buffer.alloc(400))
  if(url.endsWith('/search'))return Response.json({results:[{url:'https://example.org',summary:'模拟新闻'}]})
  const msg=replies.shift()
  if(msg===400)return new Response('',{status:400})
  return Response.json({choices:[{message:msg}]})
 })
 const bot=createAnswers({key:'mock'},'dry',()=>{})
 return {bot,calls,ask:(q,last=null)=>bot.decide(q,{},true,true,last)}
}
test('推荐、追问点歌、换版、歌手问答共享记录',async t=>{
 const {bot,calls,ask}=setup(t,[{content:'推荐周杰伦的晴天。'},invoke('play_music',{query:'周杰伦 晴天'}),invoke('change_version',{kind:'原唱'}),{content:'他是一位歌手。'}])
 await ask('推荐一首周杰伦的歌')
 assert.equal(calls.length,2)
 const r=await ask('那就放这首吧')
 assert.match(r.query,/晴天/)
 assert.ok(calls[2][1].messages.some(x=>x.content==='推荐周杰伦的晴天。'))
 const last={track:{artists:['周杰伦'],title:'晴天'},goal:{title:'晴天'}}
 assert.equal(bot.record,undefined)
 assert.equal((await ask('不对，我要原唱',last)).change.kind,'原唱')
 assert.match(JSON.stringify(calls[3][1]),/最近点播记录/)
 await ask('顺便介绍下他',last)
 assert.equal(calls.at(-1)[1].text,'他是一位歌手。')
})
test('口语指令、本地控制和关闭问答',async t=>{
 const {ask,bot,calls}=setup(t,[invoke('play_music',{query:'周杰伦的歌',next:true}),invoke('music_control',{action:'skip'})])
 assert.equal((await ask('整点周杰伦听听')).prefix,'wn')
 assert.equal((await ask('太难听了赶紧换了')).command,'!x')
 assert.equal((await ask('暂停')).command,'!stop')
 assert.deepEqual(await bot.decide('讲个笑话',{},false,true,null),{})
 assert.equal(calls.length,2)
})
test('联网工具独立调用，搜索后禁用控制工具',async t=>{
 const {calls,ask}=setup(t,[invoke('search_web',{query:'长春天气'}),{content:'模拟预报。'}])
 await ask('长春现在几度')
 assert.ok(calls[0][1].tools.every(t=>t.type==='function'))
 assert.equal(calls[1][1].query,'长春天气')
 assert.equal(calls[2][1].tools,undefined)
 assert.equal(calls[3][1].text,'模拟预报。')
})
test('阻止越权、注入、多动作、伪造记忆和否定请求',()=>{
 const tools=toolsFor({online:true},true)
 for(const c of [[call('run',{})],[call('music_control',{action:'!x'})],[call('play_music',{query:'!x'})],[call('play_music',{query:'晴天',url:'a'})],[call('change_version',{kind:'原唱'})],[call('save_memory',{fact:'不存在'})],[call('music_control',{action:'skip'}),call('play_music',{query:'晴天'})]])assert.equal(decodeCall(c,tools,'播放晴天'),null)
 assert.equal(decodeCall([call('play_music',{query:'晴天'})],tools,'不要播放晴天'),null)
 assert.equal(decodeCall([call('music_control',{action:'skip'})],toolsFor({online:false},false),'换了'),null)
})
test('接口不兼容时保留原有点歌与问答',async t=>{
 const {calls,ask}=setup(t,[400,400,{content:'回答'}])
 assert.equal((await ask('放晴天')).query,'放晴天')
 await ask('你好')
 assert.equal(calls.at(-1)[1].text,'回答')
})
test('中断后过期的点歌决策不执行',async t=>{
 const {bot,ask}=setup(t,[invoke('play_music',{query:'晴天'})])
 const wait=ask('听首歌')
 bot.interrupt()
 assert.equal(await wait,undefined)
})
test('重播只能使用本地已有录音 ID',async t=>{
 const {ask}=setup(t,[invoke('replay_last',{}),invoke('replay_last',{})])
 const last={track:{id:'345',title:'晴天',artists:['周杰伦']},goal:{title:'晴天'}}
 assert.equal((await ask('刚才那首再来一遍',last)).command,'!wn https://music.163.com/song?id=345')
 last.track.id='345!x'
 assert.equal(await ask('再听一遍',last),undefined)
})
test('日志回归：假播放承诺和复读状态都进入曲库而非 TTS',async t=>{
 const {ask,calls}=setup(t,[{content:'好的，这就为你播放《Flower in a Hurricane》。'},{content:'最近一次点播请求为《MERRY CHRISTMAS.》山下达郎，尚未确认播放状态。'},invoke('search_web',{query:'歌曲'})])
 for(const q of ['播放 Flower in a Hurricane','放一首山下达郎的圣诞歌','播放赤黑断龙']){
  const result=await ask(q)
  assert.ok(result.query)
 }
 assert.equal(calls.length,3)
 assert.ok(calls.every(([url,body])=>url.endsWith('completions')&&!body.messages.some(m=>m.role==='assistant')))
})
test('日志回归：联网后仍能说那就放这首，复核最多一次',async t=>{
 const {ask,calls}=setup(t,[invoke('search_web',{query:'GTA6 主题曲'}),{content:'主题曲叫《Flower in a Hurricane》。不过我这里放不了歌，只能陪你聊聊它。'},{content:'好的，这就为你播放。'},invoke('play_music',{query:'Flower in a Hurricane'})])
 await ask('GTA6主题曲是什么')
 assert.equal(calls[3][1].text,'主题曲叫《Flower in a Hurricane》。')
 const r=await ask('那就放这首吧')
 assert.match(r.query,/Flower in a Hurricane/)
 assert.equal(calls.length,6)
 assert.ok(calls[5][1].messages.some(m=>m.role==='assistant'&&m.content.includes('Flower')))
})
test('复核仍然复读时不生成指令，后续聊天不携带假回执',async t=>{
 const bad={content:'最近一次点播请求为《晴天》，尚未确认播放状态。'}
 const {ask,calls}=setup(t,[bad,bad,{content:'今天心情不错。'}])
 await ask('那就放一下')
 assert.match(calls[2][1].text,/没有发出/)
 await ask('聊聊天')
 assert.ok(!calls[3][1].messages.some(m=>m.role==='assistant'))
})
test('正常查询和否定不触发播放',async t=>{
 const {ask,calls}=setup(t,[{content:'现在播放量未知。'},{content:'好的。'}])
 await ask('播放量多少')
 assert.equal(calls[1][1].text,'现在播放量未知。')
 assert.equal(await ask('不要播放晴天'),undefined)
})
test('点歌能力由运行状态回答，不请求语言模型',async t=>{
 const {bot,calls}=setup(t,[])
 for(const q of ['你能点歌吗？','你是不是不能放歌','你到底会不会播放音乐','你有没有点歌功能','为什么你不能点歌']){
  await bot.decide(q,{},true,true,null)
  assert.match(calls.at(-1)[1].text,/试运行/,q)
 }
 await bot.decide('你能不能点歌',{},true,false,null)
 assert.match(calls.at(-1)[1].text,/没有连接/)
 assert.ok(calls.every(([u])=>u.endsWith('/tts')))
})
test('联网总结不保留错误能力信息，点歌工具误选网页时重试',async t=>{
 const {ask,calls}=setup(t,[invoke('search_web',{query:'赤黑断龙'}),{content:'有这首曲子。我作为语音助手并不具备直接播放歌曲的能力。'},invoke('search_web',{query:'赤黑断龙'}),invoke('play_music',{query:'赤黑断龙'})])
 await ask('有没有赤黑断龙这首曲子')
 assert.equal(calls.at(-1)[1].text,'有这首曲子。')
 const result=await ask('那就放这首吧')
 assert.match(result.query,/赤黑断龙/)
 assert.ok(!calls.at(-1)[1].tools.some(t=>t.function.name==='search_web'))
})
import {songMemory} from './versions.mjs'
test('日志回归：播放歌单或手动歌曲后 last 缺省 goal 时问答与重播绝不触发 decision.mjs:20 TypeError',async t=>{
 const {ask,calls}=setup(t,[{content:'你好，我在呢。'},invoke('replay_last',{})])
 const mem=songMemory()
 mem.commit('!w https://music.163.com/song?id=186016',{track:{id:'186016',title:'晴天',artists:['周杰伦']}})
 assert.equal(mem.read().goal.title,'晴天')

 // Even if a raw goal-less object is passed directly as last, guidance() and replay_last must never throw TypeError
 const rawGoalLess={track:{id:'186016',title:'晴天',artists:['周杰伦']}}
 await ask('你好呀',rawGoalLess)
 assert.match(JSON.stringify(calls[0][1].messages),/最近点播记录.*晴天/)
 assert.equal(calls[1][1].text,'你好，我在呢。')

 const replayed=await ask('再放一遍',rawGoalLess)
 assert.equal(replayed.command,'!wn https://music.163.com/song?id=186016')
 assert.equal(replayed.selection.goal.title,'晴天')
})
test('问答系统提示使用当前自定义唤醒词',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls.push(JSON.parse(opts.body))
  if(url.endsWith('/tts'))return new Response(Buffer.alloc(400))
  return Response.json({choices:[{message:{content:'我是小助手。'}}]})
 })
 const bot=createAnswers({key:'mock',wakeWord:'小助手'},'dry',()=>{})
 await bot.decide('如何唤醒你',{},true,true,null)
 assert.ok(calls.some(c=>c.messages?.some(m=>m.role==='system'&&m.content.includes('唤醒词为小助手'))))
})
