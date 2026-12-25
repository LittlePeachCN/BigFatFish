import test from 'node:test'
import assert from 'node:assert/strict'
import {speech,choice} from './tts.mjs'
import {createReader} from './read-aloud.mjs'
import {withJob,observe} from './services.mjs'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'

const settings=()=>({key:'mock-ds',voice:'tide',tts:{provider:'qwen',
 qwen:{model:'qwen-audio-3.0-tts-plus',voice:'custom-test',region:'cn-beijing',workspace:'ws-example',key:'mock-q'},
 volc:{model:'seed-icl-2.0',voice:'S_demo',key:'mock-v'}}})
const audio='AQIDBA=='
const qwen='event:result\r\ndata:{"output":{"type":"sentence-synthesis","audio":{"data":"'+audio+'"}}}\r\n\r\ndata:{"output":{"finish_reason":"stop","audio":{"data":""}}}\n\n'
const v2='{"code":0,"data":"'+audio+'"}\n{"code":20000000}'
const v3='{"event":"audio","audio":"'+audio+'"}\n{"event":"final","is_final":true,"reason":"TTS_STREAM_FINAL_REASON_CLOSED"}\n'
function stream(s){
 return new Response(new ReadableStream({start(c){
  for(let i=0;i<s.length;i+=7)c.enqueue(Buffer.from(s.slice(i,i+7)))
  c.close()
 }}))
}
const noop=()=>{}
for(const [id,model,content] of [['qwen','qwen-audio-3.0-tts-plus',qwen],['volc','seed-icl-2.0',v2],['volc','seed-tts-2.0',v2],['volc','doubao-seed-tts-3.0',v3]]){
 test('request and chunked PCM · '+model,async()=>{
  const cfg=settings()
  cfg.tts[id].model=model
  let call
  const result=await speech(cfg,id,'消息',undefined,noop,assert.fail,async(url,opt)=>{
   call={url,opt};return stream(content)
  })
  assert.deepEqual(result,Buffer.from(audio,'base64'))
  const {url,opt}=call
  const body=JSON.parse(opt.body)
  assert.equal(opt.redirect,'error')
  assert.equal(opt.method,'POST')
  assert.ok(!JSON.stringify(call).includes('mock-ds'))
  if(id==='qwen'){
   assert.equal(url,'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer')
   assert.equal(opt.headers.Authorization,'Bearer mock-q')
   assert.equal(opt.headers['X-DashScope-SSE'],'enable')
   assert.deepEqual(body,{model,input:{text:'消息',voice:'custom-test',sample_rate:24000,format:'pcm'}})
  }else{
   assert.equal(opt.headers['X-Api-Key'],'mock-v')
   assert.ok(!JSON.stringify(call).includes('mock-q'))
   if(model.startsWith('doubao')){
    assert.ok(url.endsWith('/S_demo/streaming'));assert.equal(body.model_id,model)
    assert.equal(body.output_format.format,'pcm')
   }else{
    assert.equal(opt.headers['X-Api-Resource-Id'],model)
    assert.equal(body.req_params.speaker,'S_demo')
    assert.equal(body.req_params.audio_params.sample_rate,24000)
   }
  }
 })
}
test('legacy settings, per-user overrides and live switching',async()=>{
 const cfg=settings()
 assert.equal(choice({}),'stella')
 assert.equal(choice(cfg,'default'),'qwen')
 cfg.tts.provider='volc'
 assert.equal(choice(cfg,'default'),'volc')
 assert.equal(choice(cfg,'stella'),'stella')
 assert.equal(await speech(cfg,'stella','a',undefined,noop,(_,v)=>v,assert.fail),'stella')
 const calls=[]
 const reader=createReader({settings:{enabled:true,items:[{uid:'a',enabled:true,voice:'qwen'}]},defaultVoice:'default',ready:()=>true,busy:()=>false,
  preview:noop,log:noop,synthesize:async v=>calls.push(choice(cfg,v))})
 for(const voice of ['default','qwen','volc','tide'])await reader.manage({action:'preview',voice})
 assert.deepEqual(calls,['volc','qwen','volc','tide'])
})
test('missing configuration and invalid endpoint never receive a key',async()=>{
 for(const change of [{voice:'qwen-audio-3.1-tts-plus-bailian-test'},{workspace:'ws.foo/path'},{workspace:''},{region:'untrusted'},{key:''},{voice:''},{model:''}]){
  const cfg=settings();Object.assign(cfg.tts.qwen,change)
  let calls=0
  const result=await speech(cfg,'default','a',undefined,noop,(key,v)=>{calls++;return [key,v]},()=>{calls+=100})
  assert.deepEqual(result,['mock-ds','tide']);assert.equal(calls,1)
 }
})
test('bad audio / transport / rejected auth triggers exactly one sanitized fallback',async()=>{
 for(const send of [()=>new Response('mock-q',{status:401}),()=>{throw Error('mock-q')},()=>stream('data:{"code":"mock-q"}'),()=>stream(qwen.split('data:{"output":{"finish')[0]),()=>stream(qwen.replace(audio,'AAAAAA==')),()=>stream(qwen.replace(audio,'AQ==')),()=>stream(qwen.replace(audio,'?'))]){
  const logs=[];let ds=0
  observe((...x)=>logs.push(x))
  try{
   await speech(settings(),'default','do-not-log',undefined,(...x)=>logs.push(x),()=>ds++,send)
   assert.equal(ds,1);assert.doesNotMatch(JSON.stringify(logs),/mock-q|do-not-log/)
   assert.equal(logs.filter(x=>x[0]==='api_end').length,1)
  }finally{observe(noop)}
 }
})
test('cancelled job never falls back or submits later audio',async()=>{
 const c=new AbortController()
 await assert.rejects(withJob({id:2,signal:c.signal},()=>speech(settings(),'qwen','a',undefined,noop,assert.fail,async()=>{c.abort();return stream(qwen)})),{name:'AbortError'})
})
test('standalone local preview with stubbed service sends no secrets to stdout',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fish-preview-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const mock=path.join(dir,'mock.mjs')
 fs.writeFileSync(mock,'globalThis.fetch=async url=>{if(!url.endsWith("/SpeechSynthesizer"))throw Error();return new Response('+JSON.stringify(qwen)+')}')
 const child=spawnSync(process.execPath,['--import',pathToFileURL(mock).href,'main.mjs','audition','--ipc'],{input:JSON.stringify(settings())+'\n',encoding:'utf8',timeout:8000})
 assert.equal(child.status,0,child.stderr);assert.doesNotMatch(child.stdout,/mock-q|mock-v|mock-ds/)
 assert.match(child.stdout,/"type":"audio","state":"chunk"/)
 assert.doesNotMatch(child.stdout,/reader_audio|DeepSeek/)
})

test('one account, multiple custom profiles and the assistant remain independent',async()=>{
 const cfg=settings()
 cfg.tts.provider='ds'
 cfg.tts.profiles=[
  {id:'voice-a',name:'A',provider:'qwen',model:'qwen-audio-3.0-tts-plus',voice:'voice-A'},
  {id:'voice-b',name:'B',provider:'qwen',model:'qwen-audio-3.1-tts-plus',voice:'voice-B'},
  {id:'voice-c',name:'C',provider:'volc',model:'seed-icl-2.0',voice:'S_C'}
 ]
 const calls=[],played=[],ds=[]
 const synthesize=(id,text,signal)=>speech(cfg,id,text,signal,noop,async(key,v,msg)=>{
  ds.push([key,v,msg]);return Buffer.from(audio,'base64')
 },async(url,opt)=>{
  const p=JSON.parse(opt.body)
  calls.push({voice:p.input?.voice||p.req_params?.speaker,model:p.model||opt.headers['X-Api-Resource-Id'],key:opt.headers.Authorization||opt.headers['X-Api-Key']})
  if(p.input?.voice==='voice-B')return new Response('bad model',{status:403})
  return stream(p.input?qwen:v2)
 })
 const reader=createReader({
  settings:{enabled:true,items:['a','b','c'].map(uid=>({uid,enabled:true,voice:'voice-'+uid}))},
  defaultVoice:'default',ready:()=>true,busy:()=>false,mergeMs:1,log:noop,
  synthesize,play:async()=>played.push(true)
 })
 reader.receive('a','A said hello')
 reader.receive('b','B said hello')
 reader.receive('c','C said hello')
 for(let i=0;i<100&&played.length<3;i++)await new Promise(r=>setTimeout(r,5))
 assert.equal(played.length,3)
 assert.deepEqual(calls,[
  {voice:'voice-A',model:'qwen-audio-3.0-tts-plus',key:'Bearer mock-q'},
  {voice:'voice-B',model:'qwen-audio-3.1-tts-plus',key:'Bearer mock-q'},
  {voice:'S_C',model:'seed-icl-2.0',key:'mock-v'}
 ])
 assert.deepEqual(ds,[['mock-ds','tide','B said hello']])
 await synthesize('default','assistant')
 assert.deepEqual(ds.at(-1),['mock-ds','tide','assistant'])
 // Replace the default and remove a profile; an explicit missing binding
 // must not borrow another member's cloned voice.
 cfg.tts.provider='voice-a'
 cfg.tts.profiles=cfg.tts.profiles.filter(p=>p.id!=='voice-b')
 await synthesize('voice-b','missing')
 assert.deepEqual(ds.at(-1),['mock-ds','tide','missing'])
 await synthesize('default','assistant')
 assert.equal(calls.at(-1).voice,'voice-A')
 cfg.tts.profiles[0].voice='voice-A-new'
 await synthesize('voice-a','updated')
 assert.equal(calls.at(-1).voice,'voice-A-new')
 reader.reset()
})
test('legacy provider ID is a stable choice after migration and explicit DS overrides assistant',async()=>{
 const cfg=settings()
 cfg.tts.profiles=[{id:'qwen',provider:'qwen',model:cfg.tts.qwen.model,voice:'migrated'}]
 let voice
 await speech(cfg,'qwen','text',undefined,noop,assert.fail,async(url,opt)=>{
  voice=JSON.parse(opt.body).input.voice;return stream(qwen)
 })
 assert.equal(voice,'migrated')
 assert.equal(await speech(cfg,'tide','text',undefined,noop,(_,v)=>v,assert.fail),'tide')
})
