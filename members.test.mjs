import test from 'node:test'
import assert from 'node:assert/strict'
import {directory,chatParts} from './members.mjs'
import {createAnswers} from './answers.mjs'
import {createPicker} from './original.mjs'
const members=[{uid:'aaa',name:'阿伟',aliases:['阿威'],lists:[{name:'开车',id:'123'},{name:'日系',id:'456'}]},{uid:'bbb',name:'小李',lists:[{name:'摇滚',id:'789'}]}]
const book=()=>directory({members})
test('UID and custom aliases select exact playlists and bypass search',async()=>{
 const d=book(),pick=createPicker({},()=>{},{think:assert.fail,search:assert.fail})
 for(const [q,id] of [['播放我的歌单',789],['大肥鱼，放一下阿威的歌单',123],['播放一下阿伟的日系歌单',456]]){
  assert.equal(await pick(await d.resolve('bbb',q)),'!gd https://music.163.com/playlist?id='+id)
 }
 assert.match((await d.resolve('aaa','我是谁')).localAnswer,/阿伟/)
 assert.match((await d.resolve('bbb','那我呢')).localAnswer,/小李/)
})
test('playlist followups expire and session resets',async()=>{
 let t=0
 const d=directory({members},undefined,()=>t)
 assert.match((await d.resolve('bbb','阿伟有哪些歌单')).localAnswer,/开车、日系/)
 const r=await d.resolve('bbb','播放他的歌单')
 assert.equal(r.playlist.uid,'aaa')
 d.commit(r)
 assert.match((await d.resolve('bbb','这个歌单是谁的')).localAnswer,/阿伟/)
 t+=121000
 assert.ok((await d.resolve('bbb','播放他的歌单')).localAnswer)
 d.reset()
 assert.doesNotMatch((await d.resolve('bbb','这个歌单是谁的')).localAnswer,/阿伟/)
})
test('reject ambiguous, missing and negative requests',async()=>{
 const d=directory({members:[...members,{uid:'ccc',name:'阿威'}]})
 for(const q of ['放阿威的歌单','放我的歌单','放老王的歌单','不要放阿伟的歌单','放阿伟的古典歌单'])assert.ok((await d.resolve('unknown',q)).localAnswer)
 assert.equal(await d.resolve('aaa','什么是歌单'),null)
 assert.equal(await d.resolve('aaa','播放晴天'),null)
})
test('single track only from selected list and fail closed',async()=>{
 const q='从阿伟的日系歌单里随机放一首'
 assert.equal((await directory({members},async id=>id==='456'?888:null).resolve('bbb',q)).command,'!w https://music.163.com/song?id=888')
 assert.ok((await directory({members},async()=>{throw Error()}).resolve('bbb',q)).localAnswer)
})
test('chat sanitation and chunking',()=>{
 const parts=chatParts('!w test\n[URL]'+'鱼'.repeat(200))
 assert.equal(parts.length,2)
 assert.ok(parts.every(x=>x.startsWith('【DeepSpeak】')&&!/[\n\[]/.test(x)))
})
test('only text skips voice, never posts during dry run or stale jobs',async()=>{
 const messages=[],logs=[]
 for(const mode of ['dry','live']){
 const a=createAnswers({reply:'text',mention:true},mode,x=>logs.push(x),assert.fail,x=>messages.push(x))
 for(const valid of [false,true])await a.speak('我是谁',()=>valid,{localAnswer:'你是阿伟。',member:members[0]})
 }
 assert.deepEqual(messages,['【DeepSpeak】@阿伟 你是阿伟。'])
 assert.ok(logs.some(x=>x.includes('文字预览')))
})
test('local pinyin including surnames and similar finals',async()=>{
 const d=directory({members:[{...members[0],name:'张志明',aliases:['单伟']}]})
 for(const q of ['播放章智铭的歌单','放张志民的日系歌单','放山伟的歌单']){
  assert.equal((await d.resolve('bbb',q)).playlist.uid,'aaa',q)
 }
 assert.ok((await d.resolve('bbb','播放张小明的歌单')).localAnswer)
})
test('homophones use distinct aliases, not accidental ASR spelling',async()=>{
 const d=directory({members:[{...members[0],name:'陈晨',aliases:['大陈']},{...members[1],name:'陈辰'}]})
 for(const q of ['放陈晨的歌单','放沉沉的歌单'])assert.match((await d.resolve('bbb',q)).localAnswer,/读音/)
 assert.equal((await d.resolve('bbb','放大成的歌单')).playlist.uid,'aaa')
})
test('mode overrides playlist handler, no random track or model',async()=>{
 const d=directory({members},assert.fail)
 for(const [q,expected] of Object.entries({'大肥鱼，随机播放。':'随机播放','把歌单改成随机播放':'随机播放','请帮我把播放列表切换成随机模式吧':'随机播放','把播放模式设置为随机播放':'随机播放','开启单曲循环':'单曲循环','改成顺序播放':'顺序播放','播放列表循环':'循环播放','列表循环':'循环播放','歌单随机循环播放':'随机循环','把列表的播放模式改成随机循环':'随机循环'})){
  assert.equal((await d.resolve('aaa',q))?.command,'!mode '+expected,q)
 }
 for(const q of ['不要随机播放','随机播放是什么意思','怎么开启随机播放','随机播放一首歌','随机漫游','随机播放我的歌单','播放随机播放这首歌','别把歌单改成随机播放']){
  assert.ok(!(await d.resolve('aaa',q))?.command?.startsWith('!mode'),q)
 }
})

