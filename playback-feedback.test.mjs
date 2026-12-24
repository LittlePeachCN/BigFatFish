import test from 'node:test'
import assert from 'node:assert/strict'
import {feedback,artwork} from './playback-feedback.mjs'
import {localMusic} from './local-music.mjs'
import {setImmediate as tick} from 'node:timers/promises'

const item=id=>({id,key:id,selection:{track:{id,title:'曲'+id,artists:['歌手'],album:'专辑'}}})
function fixture(extra={}){
 const mc={},chat=[],pictures=[],views=[],errors=[]
 const f=feedback({getMusic:()=>mc,send:x=>chat.push(x),show:i=>views.push(i.id),
  load:async t=>Buffer.from(t.id),writeAvatar:(c,img)=>{assert.equal(c,mc);pictures.push(img?.toString()??null)},
  log:x=>errors.push(x),...extra})
 return {f,chat,pictures,views,errors}
}
test('first frame, natural advance, pause/resume and confirmed mode only',async()=>{
 const {f,chat}=fixture()
 let token,request
 const local=localMusic({player:{play(id,url,q,opts){token=opts;return new Promise(()=>{})},pause(){},stop(){}},
  emit:(type,data)=>request=data,notice:f.notice,started:f.start,changed:(_,s)=>{if(s==='已停止')f.reset()}})
 const add=id=>local.run('!w https://music.163.com/song?id='+id,item(id),()=>true)
 const reply=id=>local.reply({key:request.key,id,url:'mock'})
 const first=add('1');reply('1');assert.equal(chat.length,0)
 token.first();token.first();await first;await add('2')
 token.ended('已结束');await tick();reply('2');token.first()
 for(const cmd of ['!stop','!go','!mode 随机播放'])await local.run(cmd,{},()=>true)
 await assert.rejects(local.run('!mode 未知',{},()=>true))
 token.ended('已结束');await tick();await f.flush()
 assert.equal(chat.filter(s=>s.includes('正在播放')).length,2)
 assert.ok(chat.some(s=>s.includes('曲2》 · 歌手 · 专辑')))
 assert.equal(chat.filter(s=>s.includes('播放模式')).length,1)
 assert.ok(chat.some(s=>s.includes('已暂停'))&&chat.some(s=>s.includes('已继续')))
 assert.match(chat.at(-1),/队列已结束/)
})
test('stale cover cannot overwrite a newer song; reset restores avatar',async()=>{
 let resolve
 const {f,views,pictures}=fixture({load:t=>t.id==='1'?new Promise(r=>resolve=r):Buffer.from('2')})
 f.start(item('1'));await tick();f.start(item('2'));await tick();resolve(Buffer.from('1'))
 await tick();await f.close()
 assert.deepEqual(views,['2']);assert.deepEqual(pictures,['2',null])
})
test('separate failures in chat and avatar do not affect UI or next song',async()=>{
 const {f,views,errors}=fixture({send:()=>{throw Error()},writeAvatar:()=>{throw Error()}})
 f.start(item('1'));await tick();f.start(item('2'));await tick();await f.flush()
 assert.deepEqual(views,['1','2']);assert.equal(errors.length,4)
})
test('cover fallback by id, trusted CDN, scaled retry and cache',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async url=>{
  calls.push(url)
  if(url.includes('song/detail'))return Response.json({songs:[{id:1,al:{name:'专辑',picUrl:'http://p1.music.126.net/a.jpg'}}]})
  if(url.includes('240y240'))return new Response(Buffer.alloc(32000))
  return new Response(Buffer.concat([Buffer.from([255,216]),Buffer.alloc(200)]))
 })
 const signal=new AbortController().signal
 const track={id:1,cover:'http://localhost/b'}
 const img=await artwork(track,signal)
 assert.equal(track.album,'专辑');assert.equal(img.length,202)
 assert.equal(await artwork({cover:'https://p1.music.126.net/a.jpg'},signal),img)
 assert.equal(calls.length,3);assert.match(calls[2],/^https:\/\/p1\.music\.126\.net\/a.jpg\?param=128y128$/)
})
test('missing artwork and disabled notifications',async()=>{
 const {f,pictures,chat}=fixture({enabled:()=>false,load:async()=>{throw Error()}})
 f.start(item('1'));await tick();await f.flush()
 assert.deepEqual(chat,[]);assert.deepEqual(pictures,[null])
})

import {avatarWriter} from './playback-feedback.mjs'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
for(const useS3 of [false,true])test('music avatar backup and restore '+(useS3?'S3':'classic'),async t=>{
 const dir=await mkdtemp(join(tmpdir(),'fish-art-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const mc={uid:'music',serverCapabilities:{serverUID:'demo',extensions:useS3?['s3']:[]}}
 const calls=[]
 const get=async(c,id)=>{assert.equal(c,mc);assert.equal(id,'music');calls.push('backup');return Buffer.from('original')}
 const put=async(c,data)=>{assert.equal(c,mc);calls.push(data.toString())}
 const api=useS3?{downloadS3Avatar:get,uploadS3Avatar:put}:{downloadAvatar:get,uploadAvatar:put}
 const write=avatarWriter(dir,api)
 await write(mc,Buffer.from('album1'),()=>true)
 await write(mc,Buffer.from('album2'),()=>true)
 await avatarWriter(dir,api)(mc,null,()=>true)
 assert.deepEqual(calls,['backup','album1','album2','original'])
})
