// Per picker, never stores user input, credentials, model decisions or failed reads.
export function metricCache(clock=Date.now,limit=384,ttl=60000){
 const entries=new Map()
 let generation=0
 const valid=n=>Number.isSafeInteger(n)&&n>=0
 function read(id){
  const hit=entries.get(id)
  if(!hit)return
  if(hit.until<=clock()){entries.delete(id);return}
  return hit
 }
 function save(id,key,value,epoch){
  if(epoch!==generation)return
  const hit=read(id)||{until:clock()+ttl}
  hit[key]=value
  entries.set(id,hit)
  if(entries.size>limit)entries.delete(entries.keys().next().value)
 }
 async function number(key,id,load){
  const hit=read(id)
  if(hit?.[key]!=null)return hit[key]
  const epoch=generation
  const value=await load(id)
  if(valid(value))save(id,key,value,epoch)
  return value
 }
 async function batch(ids,load){
  const output=new Map(),missing=[],epoch=generation
  for(const id of new Set(ids)){
   const hit=read(id)?.detail
   if(hit!=null)output.set(id,hit)
   else missing.push(id)
  }
  if(missing.length){
   let data
   try{data=await load(missing)}catch{return output}
   if(!(data instanceof Map))return output
   for(const id of missing){
    const d=data.get(id)
    if(d==null)continue
    output.set(id,d)
    if(valid(d)||!d.blocked&&[d.pop,d.plays,d.hearts,d.comments].some(valid))save(id,'detail',d,epoch)
   }
  }
  return output
 }
 return {number,batch,clear(){generation++;entries.clear()},size:()=>entries.size}
}
