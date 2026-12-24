import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {createProfile,noteBridge,recall} from './persona.mjs'
import {createAnswers,route} from './answers.mjs'
const cfg={longMemory:true,persona:{name:'温柔少女',prompt:'温柔独立',levels:[85,40,10,45,80,85,40,10,45,0]},notes:['大家爱听日系音乐','我们平时晚上十点上线']}
test('默认关闭，不向模型发送历史记录',async()=>{
 const p=createProfile({...cfg,longMemory:false},'live',()=>{})
 assert.doesNotMatch(JSON.stringify(p.prompts('大家爱听什么',[])),/日系音乐/)
 assert.match(await p.command('记住我喜欢苹果'),/没有开启/)
})
test('仅正式运行可写入，过滤隐私，读回，去重，禁止语音清空',async()=>{
 let count=0
 const options={...cfg,saveNote:async()=>{count++;return true}}
 const p=createProfile(options,'live',()=>{})
 assert.match(await p.command('记住我的密码是 abc'),/没有保存/)
 assert.match(await p.command('记住我们都喜欢蓝色。'),/已经保存/)
 assert.match(await p.command('记住我们都喜欢蓝色'),/已经记住/)
 assert.match(await p.command('你记得些什么？'),/蓝色/)
 assert.match(await p.command('删除全部长期记忆'),/本机/)
 for(const mode of ['lookup','dry'])assert.match(await createProfile(options,mode,()=>{}).command('记住三角洲'),/测试模式/)
 assert.equal(count,1)
})
test('确认 ID 必须匹配，写入失败不宣称成功',async()=>{
 const events=new EventEmitter()
 const saveNote=noteBridge(events,s=>{
  const [tag,id,b64]=s.split(' ')
  assert.equal(tag,'NOTE_ADD')
  assert.equal(Buffer.from(b64,'base64').toString(),'我们常玩GTA6')
  events.emit('line','NOTE_ACK a-b 1')
  events.emit('line','NOTE_ACK '+id+' 0')
 })
 const p=createProfile({...cfg,saveNote},'live',()=>{})
 assert.match(await p.command('记住我们常玩GTA6'),/没有收到/)
 assert.doesNotMatch(await p.command('你记得什么'),/GTA6/)
})
test('人格、相关记忆仅进入问答，搜索词不拼接长期记忆',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,o)=>{
  const body=JSON.parse(o.body)
  calls.push([url,body])
  if(url.endsWith('/tts'))return new Response(Buffer.alloc(800))
  if(url.endsWith('/search'))return Response.json({results:[{url:'https://example.org',summary:'音乐'}]})
  return Response.json({choices:[{message:{content:'答复'}}]})
 })
 const bot=createAnswers(cfg,'lookup',()=>{})
 await bot.speak('查一下日系音乐的最新动态')
 assert.doesNotMatch(JSON.stringify(calls[0]),/大家爱听|温柔独立/)
 assert.match(JSON.stringify(calls[1]),/大家爱听日系音乐/)
 assert.match(JSON.stringify(calls[1]),/温柔独立/)
 assert.doesNotMatch(JSON.stringify(calls[1]),/十点上线/)
 assert.equal(route('播放晴天').query,'播放晴天')
 assert.equal(route('记住我们都喜欢晴天').question,'记住我们都喜欢晴天')
})
test('短期清除后仍可检索长期记忆，按相关性最多五条',()=>{
 assert.equal(recall(Array.from({length:15},(_,i)=>'我们喜欢电影'+i),'推荐电影').length,5)
 assert.deepEqual(recall(cfg.notes,'几点上线'),[cfg.notes[1]])
})
