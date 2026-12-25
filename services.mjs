import {AsyncLocalStorage} from 'node:async_hooks'
import {setTimeout as pause} from 'node:timers/promises'
const context=new AsyncLocalStorage()
export function withJob(job,fn){
 return context.run({id:job.id,signal:job.signal,cache:new Map()},fn)
}
export function taskSignal(...signals){
 const list=signals.concat(context.getStore()?.signal).filter(Boolean)
 return list.length===1?list[0]:AbortSignal.any(list)
}
export function inFlight(key,run){
 const cache=context.getStore()?.cache
 if(!cache)return run()
 if(!cache.has(key)){
  const item=Promise.resolve().then(run).finally(()=>cache.delete(key))
  cache.set(key,item)
 }
 return cache.get(key)
}
const endpoints={chat:'chat/completions',music:'chat/completions',planner:'chat/completions',search:'v1/tools/search',asr:'v1/tools/asr',tts:'v1/tools/tts'}
const budgets={chat:32000,music:12500,planner:5500,search:12000,asr:15000,tts:30000}
export const labels={chat:'问答',music:'选曲',planner:'网页规划',search:'搜索',asr:'语音转写',tts:'语音合成'}
export function errorCode(status){
 return ({401:'AUTH',402:'BALANCE',403:'FORBIDDEN',429:'RATE_LIMIT'})[status]||(status>=500?'UPSTREAM':'HTTP')
}
let publish=()=>{}
export function observe(fn){publish=fn}
export function taskId(){return context.getStore()?.id||0}
// Only retry when connection establishment failed before the POST could be sent.
const beforeSend=new Set(['EAI_AGAIN','ENOTFOUND','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT'])
function transportCode(e){
 const cause=e?.cause||e
 const code=cause.code
 if(beforeSend.has(code)||['ETIMEDOUT','ECONNRESET','EPIPE','UND_ERR_SOCKET','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(code))return code
 if(/^(ERR_TLS_|ERR_SSL_|CERT_|DEPTH_ZERO_|UNABLE_TO_VERIFY_)/.test(code))return 'TLS'
 return 'NETWORK'
}
function note(kind,text){
 publish('log',{id:taskId(),label:'注意',message:'DeepSeek '+labels[kind]+' · '+text})
}
export async function deepseek(kind,key,options,send=fetch){
 if(!Object.hasOwn(endpoints,kind))throw Error('不支持的服务')
 const signal=taskSignal(options.signal,AbortSignal.timeout(budgets[kind]))
 const headers={Connection:'close',Authorization:'Bearer '+key}
 if(kind!=='asr')headers['Content-Type']='application/json'
 const start=performance.now(),id=taskId()
 let attempt=0,code='',tokens=null,status=0
 publish('api_start',{kind,id})
 try{
  for(;;){
   signal.throwIfAborted()
   attempt++
   let res
   try{res=await send('https://api.deepseek.com/'+endpoints[kind],{method:'POST',redirect:'error',signal,headers,body:options.body})}
   catch(e){
    signal.throwIfAborted()
    if(e?.name==='TimeoutError')throw e
    const reason=transportCode(e)
    if(attempt===1&&beforeSend.has(reason)){
     note(kind,reason+' · 800 毫秒后重新连接')
     await pause(800,undefined,{signal})
     continue
    }
    code=reason
    throw e
   }
   status=res.status||0
   if(!res.ok){
    const wait=res.headers?.get?.('retry-after')
    const ms=wait==null?300:/^\d+$/.test(wait)?Number(wait)*1000:Infinity
    if(kind==='search'&&attempt===1&&[502,503,504].includes(status)&&ms<=1500){
     await res.body?.cancel?.().catch(()=>{})
     await pause(ms,undefined,{signal})
     continue
    }
    code=errorCode(status)
    await res.body?.cancel?.().catch(()=>{})
    return res
   }
   if(kind==='tts'){
    const bytes=await res.arrayBuffer()
    return {ok:true,status,arrayBuffer:async()=>bytes}
   }
   let data
   try{data=await res.json()}catch(e){code=e instanceof SyntaxError?'FORMAT':transportCode(e);throw e}
   signal.throwIfAborted()
   const used=data?.usage?.total_tokens
   if(Number.isSafeInteger(used)&&used>=0)tokens=used
   return {ok:true,status,json:async()=>data}
  }
 }catch(e){
  code=signal.aborted?(signal.reason?.name==='TimeoutError'?'TIMEOUT':'CANCELLED'):code||(e.name==='TimeoutError'?'TIMEOUT':'NETWORK')
  if(signal.aborted)signal.throwIfAborted()
  if(code==='FORMAT')throw Error(labels[kind]+'返回格式异常')
  if(code==='TIMEOUT')throw e
  if(code==='NETWORK')code=transportCode(e)
  note(kind,'连接失败 · '+code+' · 下次请求将新建连接')
  throw Error('DeepSeek '+labels[kind]+'连接失败 · '+code,{cause:e})
 }finally{
  publish('api_end',{id,kind,code,status,attempt,tokens,ms:Math.round(performance.now()-start)})
 }
}


export function externalTtsStart(provider){
 const start=performance.now(),id=taskId(),kind='tts'
 publish('api_start',{kind,id,provider})
 return (code,status)=>publish('api_end',{kind,id,provider,code,status,attempt:1,ms:Math.round(performance.now()-start)})
}
