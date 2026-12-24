import {test} from 'node:test'
import assert from 'node:assert/strict'
import {route} from './answers.mjs'
import {createPicker,row} from './original.mjs'
import {songMemory} from './versions.mjs'
const song=(id,name,artist='周杰伦')=>row({id,name,ar:[{name:artist}],pop:80})
const rows=[song(1,'晴天'),song(2,'晴天 (Live)'),song(3,'晴天 (现场版)'),song(4,'晴天 (Cover)','甲'),song(5,'晴天娃娃 (Live)')]
function setup(){
 const mem=songMemory()
 const pick=createPicker({ai:false},()=>{},{search:async()=>rows,think:async(_,p,q)=>q.candidates?{allowed:[0],index:0}:{title:'晴天',artist:'周杰伦'},redCount:async()=>10,popularity:async()=>new Map()})
 return {mem,async ask(text,commit=true){
  const r=route(text)
  if(r.change)r.previous=mem.read()
  const cmd=await pick(r)
  if(commit)mem.commit(cmd,r.selection,r.previous)
  return cmd
 }}
}
test('换版与切歌、问答、明确新曲分流',()=>{
 for(const [text,k] of [['这个版本不对','其他'],['换回原唱','原唱'],['来个现场版','现场'],['换成粤语版','粤语版'],['换个版本','其他'],['换成甲唱的','指定歌手'],['再换一个','沿用'],['换成播放量最高的版本','热门']])assert.equal(route('大肥鱼，'+text).change?.kind,k,text)
 for(const text of ['不要换版本','播放晴天现场版','这首歌叫什么','换一首','下一首放晴天','最新版本是什么'])assert.equal(route(text).change,undefined)
 assert.equal(route('换一首').command,'!x')
})
test('同曲现场版连续换版不重复，失败保留记录，切回原唱',async()=>{
 const {ask,mem}=setup()
 await assert.rejects(ask('换成现场版'),/没有最近/)
 await ask('播放晴天')
 assert.equal(await ask('换成现场版'),'!wn https://music.163.com/song?id=2')
 await ask('切歌')
 assert.match(await ask('再换一个'),/id=3$/)
 await assert.rejects(ask('再换一个'),/没有找到/)
 assert.equal(mem.read().track.id,'3')
 assert.match(await ask('换回原唱'),/id=1$/)
 assert.match(await ask('换成甲唱的'),/id=4$/)
})
test('未发出不提交，无匹配不点歌，离开重置',async()=>{
 const {ask,mem}=setup()
 await ask('点一首晴天')
 await ask('换成现场版',false)
 assert.equal(mem.read().track.id,'1')
 await assert.rejects(ask('换成伴奏'),/没有找到/)
 mem.clear()
 assert.equal(mem.read(),undefined)
})
test('只有可信频道回执同时确认两个 ID 才切换，过期作废',()=>{
 let now=0
 const m=songMemory(()=>now)
 const arm=()=>m.commit('!wn',{track:rows[1]},{track:rows[0]})
 const event={invokerUID:'bot',targetMode:2,message:'正在播放：https://music.163.com/song?id=1\n下一首：https://music.163.com/song?id=2'}
 arm()
 assert.equal(m.confirm(event,'other'),false)
 assert.equal(m.confirm({...event,targetMode:1},'bot'),false)
 assert.equal(m.confirm(event,'bot'),true)
 assert.equal(m.confirm(event,'bot'),false)
 arm()
 assert.equal(m.confirm({...event,message:event.message.replace('id=2','id=20')},'bot'),false)
 arm()
 now=7000
 assert.equal(m.confirm(event,'bot'),false)
 now=1800000
 assert.equal(m.read(),undefined)
})
