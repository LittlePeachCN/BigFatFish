import test from 'node:test'
import assert from 'node:assert/strict'
import {musicContext} from './music-context.mjs'
import {createAnswers} from './answers.mjs'
const a={goal:{title:'赤黑断龙'},track:{id:'3455173809',title:'赤黑断龙',artists:['薄彩生','8:48'],album:'影之刃零原声曲辑'}}
const b={goal:{title:'赤黑诀别'},track:{id:'3455172912',title:'赤黑诀别',artists:['薄彩生']}}
const uid='private-test-uid'
const msg=(item,invokerUID='bot')=>({invokerUID,targetMode:2,message:'正在播放：https://music.163.com/song?id='+item.track.id})
function pair(m=musicContext()){
 m.submit(uid,a,'小明');m.submit('b',b,'小王')
 return m
}
test('personal, named and channel references remain separate',()=>{
 const m=pair()
 assert.equal(m.resolve(uid,'我刚才点的是哪首歌').item,a)
 assert.equal(m.resolve(uid,'最后点的是什么歌').item,b)
 assert.equal(m.resolve(uid,'这首歌是谁作曲的').item,a)
 assert.equal(m.resolve('b','小明刚才点的是哪首歌').item,a)
 assert.match(m.resolve('c','我刚才点的是什么歌').reply,/没有/)
 assert.equal(m.resolve('c','刚才那一首歌是谁唱的').item,b)
})
test('trusted current playback and previous playback are independent of submits',()=>{
 const m=pair()
 m.feedback(msg(b,'fake'),'bot')
 m.feedback({...msg(b),targetMode:1},'bot')
 assert.match(m.resolve(uid,'现在播放的是什么歌').reply,/没有/)
 m.feedback(msg(a),'bot')
 assert.equal(m.resolve('b','现在这首歌').item,a)
 m.feedback(msg(b),'bot');m.feedback(msg(b),'bot')
 assert.equal(m.resolve('b','上一首歌叫什么').item,a)
 m.offline()
 assert.equal(m.resolve('b','上一首歌叫什么').item,undefined)
})
test('TTL, reset and dry runs do not fabricate playback',()=>{
 let t=0
 const m=musicContext(()=>t)
 m.submit(uid,a,'小明',true)
 assert.match(m.resolve(uid,'这首歌叫什么').reply,/未发送/)
 t=1800000
 assert.ok(!m.resolve(uid,'这首歌叫什么').item)
 pair(m)
 const r=m.resolve(uid,'推荐几首歌')
 m.clear();m.remember(uid,'推荐几首歌','《甲》《乙》',r)
 assert.ok(!m.resolve(uid,'播放第二首').action)
 assert.ok(!m.resolve(uid,'我刚才点的是什么歌').item)
})
test('pure discussion never records a submit or overwrites an explicit personal request',()=>{
 const m=pair()
 m.remember(uid,'聊聊《跋扈万里》这首歌','好的',m.resolve(uid,'聊聊《跋扈万里》这首歌'))
 assert.equal(m.resolve(uid,'这首歌').info.title,'跋扈万里')
 assert.equal(m.resolve(uid,'我刚才点的歌').item,a)
 assert.equal(m.resolve(uid,'不要再放这首歌').action,undefined)
})
function bot(t,respond){
 const posts=[],calls=[]
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  const body=JSON.parse(opt.body);calls.push(body)
  if(url.endsWith('/search'))return Response.json({results:[{url:'https://example.org',summary:'模拟查询结果'}]})
  return Response.json({choices:[{message:respond(body)}]})
 })
 const client=createAnswers({key:'mock',reply:'text'},'live',()=>{},null,async s=>posts.push(s))
 pair(client.music)
 const ask=(text,who=uid,source='text')=>client.decide(text,{},true,true,b,()=>true,null,{uid:who,speaker:'成员1',source,enter:async()=>{},crowded:()=>false})
 t.after(()=>client.reset())
 return {ask,posts,calls,client}
}
test('local metadata, replay ID and version change bypass model, both voice and text',async t=>{
 const {ask,calls,posts}=bot(t,()=>({content:'wrong'}))
 await ask('大肥鱼，刚才那一首歌是谁唱的？')
 assert.match(posts[0],/薄彩生.*赤黑诀别/)
 await ask('我刚才点的那首歌是哪张专辑',uid,'voice')
 assert.match(posts[1],/影之刃零原声曲辑/)
 assert.match((await ask('再放一遍')).command,/3455173809$/)
 assert.equal((await ask('换成原版')).change.kind,'原唱')
 assert.equal(calls.length,0)
})
test('online composer lookup pins song in tool planning, search and final answer',async t=>{
 const {ask,calls,posts}=bot(t,body=>body.tools?{tool_calls:[{type:'function',function:{name:'search_web',arguments:JSON.stringify({query:'错歌'})}}]}:{content:'作曲资料不详。'})
 await ask('我刚才点的那首歌是谁作曲的？')
 assert.equal(calls.length,3)
 assert.match(calls[1].query,/赤黑断龙.*薄彩生.*作曲/)
 assert.doesNotMatch(calls[1].query,/错歌|赤黑诀别/)
 for(const i of [0,2])assert.match(JSON.stringify(calls[i].messages),/赤黑断龙/)
 assert.ok(!JSON.stringify(calls).includes(uid))
 assert.equal(posts.length,1)
})
test('song recommendations isolated by UID and never execute on discussion',async t=>{
 const {ask,posts}=bot(t,()=>({content:'推荐《晴天》和《七里香》。'}))
 await ask('他还有什么比较热门的歌曲？')
 assert.equal((await ask('播放第二首')).query,'七里香')
 assert.equal(await ask('播放第二首','b'),undefined)
 assert.match(posts.at(-1),/推荐列表/)
 await ask('清空对话')
 assert.equal(await ask('播放第二首'),undefined)
})
test('model promises and injected actions cannot promote a discussion to playback',async t=>{
 const {ask,client}=bot(t,()=>({tool_calls:[{type:'function',function:{name:'play_music',arguments:'{"query":"错误歌曲"}'}}]}))
 assert.equal(await ask('这首歌是谁作曲的'),undefined)
 assert.equal(client.music.resolve(uid,'我刚才点的是什么歌').item,a)
 assert.ok(!client.music.resolve(uid,'正在播放什么歌').item)
})


test('unresolved references and ambiguous members ask instead of guessing',()=>{
 const m=pair()
 m.submit('c',b,'小明')
 assert.match(m.resolve('b','小明刚才点的是什么歌').reply,/多个/)
 assert.match(m.resolve('b','他刚才点的是什么歌').reply,/成员/)
 m.clear()
 assert.match(m.resolve('c','刚才那首歌是谁唱的').reply,/没有/)
})
test('unrelated film recommendations must not become a music list',()=>{
 const m=pair()
 m.remember(uid,'推荐两部电影','《甲》《乙》',m.resolve(uid,'推荐两部电影'))
 assert.ok(!m.resolve(uid,'播放第二首').action)
})
test('old playback snapshot expires before channel submit history',()=>{
 let time=0
 const m=pair(musicContext(()=>time))
 m.feedback(msg(a),'bot');time=300000
 assert.match(m.resolve(uid,'现在播放的是什么歌').reply,/没有/)
 assert.equal(m.resolve(uid,'我刚才点的是什么歌').item,a)
})
