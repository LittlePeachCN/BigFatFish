import test from 'node:test'
import assert from 'node:assert/strict'
import {route} from './answers.mjs'
import {createPicker,row} from './original.mjs'
import {musicRecord} from './activity.mjs'
const title='VOYAGER～日付のない墓標～',artist='松任谷由実',id='1312356780'
const song=(name,artist,id)=>row({id,name,ar:[{name:artist}]})
const alias='没有日期的墓碑'
const track=song(title,artist,id)
test('原始转写不拆错歌手，空曲库触发联网与 DS 再核实，详情命中指定录音',async()=>{
 const req=route('播放一首没有日期的墓碑。')
 assert.equal(req.clue,undefined)
 assert.equal(req.command,'!w '+alias)
 const steps=[]
 const pick=createPicker({},()=>{},{
  think:async(k,p,d)=>{steps.push(d.nearby?'review':'resolve');return d.nearby?{}:{title:alias,artist:''}},
  search:async()=>[],evidence:async q=>{steps.push('web');assert.ok(q.startsWith(alias));return []},
  lookupRecording:async key=>{steps.push(key);return [track]}
 })
 assert.equal(await pick(req),'!w https://music.163.com/song?id='+id)
 assert.deepEqual(steps,['resolve','web','review',id])
 assert.ok(req.queries.some(q=>q.includes('VOYAGER')&&q.includes('日付のない墓標')))
 assert.ok(!req.queries.includes('没有日期的墓碑 没有日期'))
 assert.match(musicRecord(req,null,'查询').reason,/DeepSeek.*联网摘要.*VOYAGER/)
})
test('英文错听保留插队，拒绝错 ID、错歌与 Remix',async()=>{
 for(const x of [song(title,artist,'555'),song('别的歌曲',artist,id),song(title+' (Remix)',artist,id)]){
  const pick=createPicker({},()=>{},{search:async()=>[],lookupRecording:async()=>[x],think:async()=>({title:alias})})
  const req={query:'播放Bojager 没有日期的墓碑',prefix:'wn'}
  await assert.rejects(pick(req),/没有匹配|未核实/)
  assert.ok(!req.selection)
 }
})
const target='Moonlit Clock',name='River Sky'
const origin='月光时钟'
const proof=['one.example','two.example'].map(host=>({url:'https://'+host,title:origin+' '+target+' '+name}))
function fixture(overrides={}){
 const calls=[]
 const picker=createPicker({},()=>{},{
  search:async q=>{calls.push(q);return q.includes(target)?[song(target,name,'9981')]:[]},
  think:async(k,p,d)=>d.nearby?{title:target,artist:name,alias:origin,sources:d.evidence.map(x=>x.index),id:'5566'}:d.candidates?{index:0}:{title:origin,artist:'',queries:['月光时钟 甲','月光时钟 乙']},
  evidence:async()=>proof,...overrides})
 return {picker,calls}
}
test('无内置映射、无 command 的外文译名经两站桥接回查真实歌曲 ID',async()=>{
 const {picker,calls}=fixture()
 const req={query:'播放'+origin,prefix:'wn'}
 assert.equal(await picker(req),'!wn https://music.163.com/song?id=9981')
 assert.ok(calls.length<=6&&calls.includes(target))
})
test('单站译名仅让本人确认，未发送',async()=>{
 const {picker}=fixture({evidence:async()=>proof.slice(0,1)})
 const req=route('播放'+origin)
 assert.equal(await picker(req),undefined)
 assert.match(req.pendingChoice.question,/Moonlit Clock/)
})
test('仅联网摘要提及无关标题时不允许跨语言换歌',async()=>{
 const {picker}=fixture({evidence:async()=>proof.map(x=>({...x,title:target+' '+name}))})
 await assert.rejects(picker(route('放'+origin)),/没有匹配/)
})
test('禁联网仍复查模型，搜索退出不继续发请求',async()=>{
 let count=0
 const req={query:'放'+origin,noWeb:true}
 const {picker}=fixture({evidence:async()=>{count++;return proof},think:async(k,p,d)=>{if(d.nearby)count+=10;return {title:origin}}})
 await assert.rejects(picker(req),/没有匹配/)
 assert.equal(count,10)
 let active=true
 const stopped=fixture({evidence:async()=>{active=false;return proof}})
 assert.equal(await stopped.picker(route('放'+origin),()=>active),undefined)
 assert.ok(!stopped.calls.includes(target))
})


test('模拟 HTTP 完整链路：模型初判、曲库查空、搜索接口、曲名复查、详情核对',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opt)=>{
  const u=new URL(url)
  if(u.hostname==='api.deepseek.com'){
   const body=JSON.parse(opt.body)
   if(u.pathname.endsWith('/search')){
    calls.push('web')
    assert.match(body.query,/没有日期的墓碑/)
    return Response.json({results:[{url:'https://disc.example',title:alias+' '+title+' '+artist}]})
   }
   const data=JSON.parse(body.messages[1].content)
   calls.push(data.nearby?'review':'plan')
   return Response.json({choices:[{message:{content:JSON.stringify(data.nearby?{title,artist}:{title:alias,artist:''})}}]})
  }
  if(u.hostname!=='music.163.com'||opt.headers.Authorization)throw Error('unexpected')
  if(u.pathname==='/api/song/detail'){
   calls.push('detail '+u.searchParams.get('ids'))
   return Response.json({code:200,songs:[{id,name:title,ar:[{name:artist}]}]})
  }
  return Response.json({code:200,result:{songs:[]}})
 })
 const pick=createPicker({key:'mock'},()=>{})
 assert.equal(await pick(route('下一首放没有日期的墓碑')),'!wn https://music.163.com/song?id='+id)
 assert.deepEqual(calls,['plan','web','review','detail [1312356780]'])
})
