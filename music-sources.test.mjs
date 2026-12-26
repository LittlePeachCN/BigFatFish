import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {createSources,trackRef,sourceRequest,songCommand,localAudio} from './music-sources.mjs'
import {localMusic,songId} from './local-music.mjs'

test('provider-qualified identity, old numeric IDs and explicit commands',()=>{
 assert.deepEqual(trackRef('123'),{provider:'netease',id:'123'})
 assert.notEqual(songCommand('qq:123'),songCommand('kugou:123'))
 assert.equal(songId(songCommand('qq:123',true)),'qq:123')
 assert.equal(trackRef('qq:../x'),null)
 assert.deepEqual(sourceRequest('用QQ音乐播放测试曲'),{provider:'qq',query:'测试曲'})
})
test('local catalogue rejects traversal, ambiguous songs and unavailable files',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'deepspeak-source-test-'))
 try{
  const root=path.join(base,'music');await mkdir(root)
  await writeFile(path.join(root,'a.wav'),'fixture');await writeFile(path.join(base,'outside.wav'),'fixture')
  const manifest=path.join(root,'music.json')
  const row={provider:'qq',id:'x',title:'原创测试',artists:['甲'],album:'专辑',file:'a.wav'}
  await writeFile(manifest,JSON.stringify({version:1,tracks:[row,{...row,provider:'kugou',artists:['乙']},{...row,id:'escape',file:'../outside.wav'},{...row,id:'absent',file:'none.wav'}]}))
  const s=createSources({catalogPath:manifest,preferred:'qq'})
  assert.equal((await s.refresh()).count,2)
  assert.equal(s.match('原创测试'),null)
  assert.equal(s.match('原创测试','qq').id,'qq:x')
  assert.equal(s.match('乙的原创测试').id,'kugou:x')
  assert.equal(path.relative(root,(await s.resolve('qq:x')).root),'')
  await assert.rejects(localAudio(pathToFileURL(path.join(base,'outside.wav')).href,root))
  await assert.rejects(s.resolve('qq:escape'))
 }finally{await rm(base,{recursive:true,force:true})}
})
test('mixed queue preserves source IDs and local entries never request online lookup',async()=>{
 const emit=[],played=[]
 let end
 const player={stop(){},pause(){},play(id,url,quality,options){played.push(id);end=options.ended;options.first();return Promise.resolve()}}
 const local=localMusic({player,emit:(...args)=>emit.push(args),started(){},changed(){},resolveSource:async id=>({id,url:'file:///fixture.wav',root:'/fixture',quality:'local'})})
 const meta=(id,key)=>({key,selection:{track:{id,title:id,artists:['fixture']}}})
 await local.run(songCommand('qq:x'),meta('qq:x','a'),()=>true)
 await local.run(songCommand('kugou:x',true),meta('kugou:x','b'),()=>true)
 assert.equal(local.snapshot().queueTitles[0],'kugou:x')
 end('已结束')
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(played,['qq:x','kugou:x'])
 assert.equal(emit.length,0)
 local.stop()
})