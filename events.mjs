import {taskId} from './services.mjs'
export function events(structured,write=console.log){
 function emit(type,data={}){
  if(structured)write(JSON.stringify({v:1,type,...data}))
  else if(data.message)write(data.message)
 }
 function log(message,label='系统'){
  emit('log',{message:String(message),label,id:taskId()})
 }
 function packet(type,data,legacy){
  if(structured)emit(type,data)
  else write(legacy)
 }
 function scoped(label){
  const f=(message,override=label)=>log(message,override)
  return Object.assign(f,{emit,packet})
 }
 return {log:Object.assign(log,{packet,emit}),scoped,emit,packet}
}
