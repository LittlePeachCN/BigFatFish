// Only this controller owns the independent TeamSpeak music connection.
// It is deliberately independent of the speech/answer client.
export function musicLink({create,join,allowed,target,onReady=()=>{},onLost=()=>{},now=Date.now}){
 let client,pending,controller,connected=false,generation=0,failures=0,next=0,closing=Promise.resolve()
 const valid=(g,s)=>generation===g&&!s.aborted&&allowed()
 const dispose=c=>Promise.resolve().then(()=>c?.disconnect()).catch(()=>{})
 function delay(){next=now()+Math.min(90000,5000*2**Math.min(failures++,5))}
 function detach(){
  generation++;controller?.abort();connected=false
  const old=client;client=undefined
  // Disconnect also cancels a handshake in progress; stale work can never publish readiness.
  closing=Promise.allSettled([closing,dispose(old),pending]).then(()=>{})
  failures=0;next=0
  return closing
 }
 function ensure(){
  if(!allowed())return Promise.reject(Error('音乐连接已取消'))
  if(connected&&client?.channelID===target)return Promise.resolve(client)
  if(pending)return controller?.signal.aborted?pending.catch(()=>{}).then(ensure):pending
  if(client){
   const old=client;client=undefined;connected=false
   closing=Promise.allSettled([closing,dispose(old)]).then(()=>{})
  }
  const g=++generation,c=controller=new AbortController()
  const task=(async()=>{
   await closing
   if(!valid(g,c.signal))throw Error('音乐连接已取消')
   let mc
   try{
    mc=await create(c.signal)
    if(!valid(g,c.signal))throw Error('音乐连接已取消')
    client=mc
    let interrupted=false
    const lost=()=>{
     if(g!==generation||client!==mc||!connected)return
     connected=false;client=undefined;generation++;delay()
     closing=Promise.allSettled([closing,dispose(mc)]).then(()=>{})
     onLost()
    }
    mc.on('disconnected',()=>{interrupted=true;lost()})
    mc.on('viewChanged',()=>{if(mc.channelID!==target)lost()})
    await join(mc,c.signal)
    if(interrupted||!valid(g,c.signal)||client!==mc||mc.channelID!==target)throw Error('未进入目标频道')
    connected=true;failures=0;next=0;onReady(mc)
    return mc
   }catch(e){
    if(client===mc){client=undefined;connected=false}
    await dispose(mc)
    if(valid(g,c.signal))delay()
    throw e
   }
  })()
  pending=task
  task.finally(()=>{if(pending===task)pending=undefined}).catch(()=>{})
  return task
 }
 function retry(){if(!allowed()||pending||connected||now()<next)return;return ensure()}
 return {ensure,retry,detach,get client(){return client},get ready(){return connected&&client?.channelID===target},get connecting(){return Boolean(pending)}}
}
