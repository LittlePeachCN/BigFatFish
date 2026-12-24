import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {prepareKey,resolveSong,reason} from './fish-source.mjs'
const cmd={action:'play',id:'1317285056',cookie:'synthetic'}
const url='http://m701.music.126.net/audio'
const response=row=>({body:{code:200,data:[{id:Number(cmd.id),code:200,url,...row}]}})
async function run(api){
 const out=[]
 await resolveSong(api,cmd,o=>out.push(o))
 return out
}
test('cold start initializes before playback and reuses private SDK cache',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'fish-source-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const path=join(dir,'xeapi_public_key')
 let calls=0
 const api={prepare:()=>prepareKey(async()=>{calls++;return {sk:'fixture'}},dir),
 song_url_v1:async q=>{
  assert.equal(JSON.parse(await readFile(path,'utf8')).sk,'fixture')
  assert.equal(q.id,cmd.id)
  return response()
 }}
 for(let i=0;i<2;i++)assert.equal((await run(api)).at(-1).url,url.replace('http:','https:'))
 assert.equal(calls,1)
 await writeFile(path,'bad json')
 await run(api)
 assert.equal(calls,2)
})
test('initialization failure retains exact ID and credentials on normal alternate API',async()=>{
 let count=0
 const out=await run({prepare:async()=>{throw Error('xeapi public key is missing')},
 song_url:async q=>{count++;assert.equal(q.id,cmd.id);assert.equal(q.cookie,cmd.cookie);return response()}})
 assert.equal(count,1)
 assert.equal(out.at(-1).id,cmd.id)
})
test('no alternate request on account errors or denied songs',async()=>{
 for(const code of [301,401,403,429,512]){
  let count=0
  const out=await run({song_url_v1:async()=>{throw {body:{code}}},song_url:async()=>{count++;return response()}})
  assert.equal(count,0);assert.ok(out[0].message.includes(code))
 }
})
test('fallback also rejects previews, missing URL and other recordings',async()=>{
 for(const row of [{freeTrialInfo:{start:0}},{id:123},{url:null}]){
  const out=await run({song_url_v1:async()=>{throw Error()},song_url:async()=>response(row)})
  assert.ok(out.every(o=>!o.url))
 }
})
test('diagnostics expose network code without credentials or media address',()=>{
 const msg=reason({body:{code:502,msg:'connect EACCES '+cmd.cookie+url}})
 assert.match(msg,/EACCES/)
 assert.ok(!msg.includes(cmd.cookie)&&!msg.includes(url))
})


test('request high quality and report actual quality without guessing',async()=>{
 const a=await run({song_url_v1:async q=>{assert.equal(q.level,'exhigh');return response({level:'standard',br:128000})}})
 assert.equal(a.at(-1).quality,'标准 128 kbps')
 const b=await run({prepare:async()=>{throw Error()},song_url:async q=>{assert.equal(q.br,320000);return response({level:'exhigh',br:320000})}})
 assert.equal(b.at(-1).quality,'极高 320 kbps')
 const c=await run({song_url_v1:async()=>response()})
 assert.equal(c.at(-1).quality,'音质未知')
})

test('high bitrate requests lossless, economy requests standard, fallback stays within service presets',async()=>{
 for(const [kbps,level,br] of [[64,'standard',128000],[96,'exhigh',320000],[128,'exhigh',320000],[160,'lossless',320000],[192,'lossless',320000]]){
  let a,b
  await resolveSong({song_url_v1:async q=>{a=q.level;throw Error()},song_url:async q=>{b=q.br;return response()}},{...cmd,kbps},()=>{})
  assert.deepEqual([a,b],[level,br])
 }
})
