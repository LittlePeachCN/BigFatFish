import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPicker,row,matches} from './original.mjs'
import {route} from './answers.mjs'
const miki='松原みき'
const stay='Stay With Me'
const goal={title:stay,artist:miki}
const song=(id,name,artists,extra={})=>row({id,name,ar:artists.map(name=>({name})),...extra})
const remix=song(2096672688,'Stay With Me（Vled remix）',['Coldex',miki],{redCount:10427,pop:25,al:{name:'Melody'}})
const picker=(rows,g=goal)=>createPicker({},()=>{},{search:async()=>rows,think:async(k,p,d)=>d.versions?{unrelated:[]}:d.candidates?{index:0}:g})
test('松原截图原话、罗马音与插队使用已确认的 ID',async()=>{
 for(const q of ['播放一首松原的《Stay with Me》。','播放 Miki Matsubara Stay With Me','下一首放松原美纪的 Stay With Me','播放真夜中のドア']){
  const r=route(q)
  const cmd=await picker([remix])(r)
  assert.equal(cmd,(q.startsWith('下一首')?'!wn':'!w')+' https://music.163.com/song?id=1317285056')
  assert.equal(r.selection.track.id,'1317285056')
 }
})
test('模型擅加混音参数时以实际转写为准',async()=>{
 const r=route('播放 Stay With Me Remix')
 r.spoken='播放一首松原的《Stay with Me》。'
 assert.match(await picker([remix])(r),/1317285056$/)
})
test('英文同名歌曲保留其他歌手',async()=>{
 const rows=[song(123,stay,['Sam Smith']),remix]
 for(const q of ['播放 Sam Smith 的 Stay With Me','播放 Stay With Me']){
  assert.match(await picker(rows,{title:stay,artist:'Sam Smith'})(route(q)),/id=123$/)
 }
})
test('明确要求 Remix 才采用截图中的混音录音',async()=>{
 assert.match(await picker([remix])(route('播放松原的 Stay With Me Remix')),/id=2096672688$/)
 assert.ok(!matches(remix,goal))
})
test('普通请求只剩混音时不发送，无论歌手是否包含原唱',async()=>{
 for(const x of [remix,song(1,stay,[miki],{alia:['DJ Remix']}),song(2,stay,['Coldex'],{al:{name:'混音'}})]){
  const r=route('播放 Stay With Me')
  await assert.rejects(picker([x])(r),/只找到混音/)
  assert.equal(r.selection,undefined)
 }
})
test('日英双标题、译名需同一歌手并保留版本限制',()=>{
 assert.ok(matches(song(1,'真夜中のドア〜Stay With Me',[miki]),goal))
 assert.ok(matches(song(2,'夜の街 ～ Night City',['A']),{artist:'A',title:'Night City'}))
 assert.ok(!matches(song(2,'夜の街 ～ Night City Remix',['A']),{artist:'A',title:'Night City'}))
 assert.ok(matches(song(3,'夜の街',['A'],{tns:['Night City']}),{artist:'A',title:'Night City'}))
 assert.ok(!matches(song(3,'夜の街',['B'],{tns:['Night City']}),{artist:'A',title:'Night City'}))
})
test('从混音切回指定原曲保留插队',async()=>{
 const r={query:'换成原版',change:{kind:'原唱'},previous:{goal,track:remix,used:[remix.id]}}
 assert.equal(await picker([remix])(r),'!wn https://music.163.com/song?id=1317285056')
})
