import {setTimeout as wait} from 'node:timers/promises'

// Only startup and channel entry are owned here. The SDK alone reconnects live sessions.
export async function retryTS(run,{signal,canRetry,report,sleep=wait}){
 for(let n=1;!signal.aborted;n++){
  try{return await run(signal)}
  catch(e){
   if(signal.aborted)return
   if(!canRetry(e))throw e
   const seconds=Math.min(60,3*2**Math.min(5,n-1))
   report(n,seconds,e)
   try{await sleep(seconds*1000,undefined,{signal})}
   catch(err){if(!signal.aborted)throw err}
  }
 }
}
export function channelRecovery({client,signal,enter,reset,canRetry,report,fail,sleep}){
 let session
 client.on('disconnected',event=>{
  session?.abort()
  if(signal.aborted)return
  reset()
  if(!event.willReconnect)fail(event.error||Error('TS 连接关闭'))
 })
 function join(){
  session?.abort()
  session=new AbortController()
  const current=AbortSignal.any([signal,session.signal])
  return retryTS(enter,{signal:current,canRetry,report,sleep}).catch(fail)
 }
 client.on('connected',event=>{if(event.reconnected)void join()})
 return join
}
