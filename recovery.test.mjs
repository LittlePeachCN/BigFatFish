import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {setImmediate as tick} from 'node:timers/promises'
import {retryTS,channelRecovery} from './recovery.mjs'
import {deepseek,observe} from './services.mjs'
import {defaultClientShouldRetry,RemovedError} from '@honeybbq/teamspeak/client'
import {Reason,ServerError,ErrorCode} from '@honeybbq/teamspeak'
test('TS startup or join recovers with capped delay',async()=>{
 const delays=[]
 let n=0
 const result=await retryTS(async()=>{if(n++<7)throw Error('offline');return 1},
 {signal:new AbortController().signal,canRetry:defaultClientShouldRetry,report(){},sleep:async ms=>delays.push(ms)})
 assert.equal(result,1)
 assert.deepEqual(delays,[3000,6000,12000,24000,48000,60000,60000])
})
test('TS refuses permanent errors',async()=>{
 for(const code of [ErrorCode.ServerInvalidPassword,ErrorCode.ChannelInvalidPassword,ErrorCode.ConnectFailedBanned,ErrorCode.PermissionsClientInsufficient]){
  const err=Object.assign(Object.create(ServerError.prototype),{code})
  assert.equal(defaultClientShouldRetry(err),false)
 }
 for(const reason of [Reason.KickServer,Reason.KickServerBan])
  assert.equal(defaultClientShouldRetry(Object.assign(Object.create(RemovedError.prototype),{reason})),false)
})
test('manual stop cancels pending retry',async()=>{
 const c=new AbortController()
 let n=0
 await retryTS(async()=>{n++;throw Error('offline')},{signal:c.signal,canRetry:()=>true,report:()=>c.abort()})
 assert.equal(n,1)
})
test('TS drops during join, delayed old join cannot publish, one join after recovery',async()=>{
 const client=new EventEmitter(),c=new AbortController()
 let release,ready=0,attempts=0,resets=0,failed=0
 const join=channelRecovery({client,signal:c.signal,reset:()=>resets++,fail:()=>failed++,report(){},canRetry:()=>true,sleep:async()=>{},
 enter:async signal=>{
  if(++attempts===1)await new Promise(r=>release=r)
  else if(attempts===2)throw Error('wait')
  if(!signal.aborted)ready++
 }})
 const first=join()
 client.emit('disconnected',{willReconnect:true})
 client.emit('connected',{reconnected:true})
 release()
 await first;await tick()
 assert.deepEqual([resets,ready,attempts,failed],[1,1,3,0])
 client.emit('disconnected',{willReconnect:false,error:Error('removed')})
 assert.equal(failed,1)
 c.abort();client.emit('connected',{reconnected:true});await tick()
 assert.equal(attempts,3)
})
const net=code=>new TypeError('fetch failed',{cause:Object.assign(Error('sensitive'),{code})})
test('DS DNS fails then recovers, logs sanitized',async()=>{
 const logs=[]
 observe((type,p)=>logs.push(p))
 let n=0
 const r=await deepseek('chat','secret',{body:'private'},async(url,opt)=>{
  assert.equal(opt.headers.Connection,'close')
  if(++n===1)throw net('EAI_AGAIN')
  return Response.json({ok:true})
 })
 observe(()=>{})
 assert.equal(r.ok,true);assert.equal(n,2)
 assert.doesNotMatch(JSON.stringify(logs),/sensitive|secret|private/)
})
test('DS never replays ambiguous disconnect, TLS, HTTP or malformed response',async()=>{
 let n=0
 for(const code of ['ECONNRESET','UND_ERR_SOCKET','CERT_HAS_EXPIRED']){
  await assert.rejects(deepseek('chat','x',{},async()=>{n++;throw net(code)}),/ECONNRESET|UND_ERR_SOCKET|TLS/)
 }
 for(const status of [401,402,403,429,503])assert.equal((await deepseek('chat','x',{},async()=>{n++;return new Response(null,{status})})).status,status)
 await assert.rejects(deepseek('chat','x',{},async()=>{n++;return new Response('{')}),/格式/)
 assert.equal(n,9)
})
test('DS prolonged outage bounded, next command succeeds',async()=>{
 let n=0
 await assert.rejects(deepseek('tts','x',{},async()=>{n++;throw net('ECONNREFUSED')}),/ECONNREFUSED/)
 assert.equal(n,2)
 assert.ok((await deepseek('tts','x',{},async()=>new Response('audio'))).ok)
})
test('DS stop during retry delay',async()=>{
 const c=new AbortController()
 let n=0
 const p=deepseek('chat','x',{signal:c.signal},async()=>{n++;throw net('ENOTFOUND')})
 await tick();c.abort();await assert.rejects(p,{name:'AbortError'});assert.equal(n,1)
})
