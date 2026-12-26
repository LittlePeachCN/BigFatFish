import {trackRef,songCommand} from './music-sources.mjs'
const commands=new Map(Object.entries({prev:'!s',next:'!x',pause:'!stop',resume:'!go',now:'!now',random:'!mode 随机播放',loop:'!mode 循环播放',single:'!mode 单曲循环',ordered:'!mode 顺序播放',shuffle:'!mode 随机循环'}))
export function musicPanel({availability,send,save,clear,clock=Date.now}){
 const records=new Map()
 let busy=false,last=-Infinity,gen=0
 function remember(key,req,job,view){
  const pool=[req.selection?.track,...(req.candidates||[])].filter(Boolean)
  const list=new Map()
  for(const x of view.candidates){
   const t=pool.find(t=>String(t.id)===x.songId)
   if(t&&!t.blocked&&trackRef(x.songId)&&t.title&&t.artists?.length)list.set(x.songId,t)
  }
  if(!list.size)return
  records.set(key,{list,pending:!!req.pendingChoice,owner:job.uid,goal:req.selection?.goal||req.panelGoal,label:job.label,time:clock()})
  if(records.size>60)records.delete(records.keys().next().value)
 }
 async function run({action,key,songId}){
  if(action==='clearCache'){clear();return '已清空曲库检索、人气指标和临时不可用缓存，保留点歌历史和版本偏好'}
  if(action==='forgetRows'){records.clear();return '已清空请求显示'}
  const state=availability(),snapshot=gen
  if(busy||!state.active)throw Error('当前未连接或正在处理上一次操作')
  let command=commands.get(action),selection,record
  if(!command){
   record=records.get(key)
   const track=record?.list.get(songId)
   if(!track||clock()-record.time>=1800000)throw Error('候选已失效，请重新点歌')
   selection={track,goal:record.goal||{title:track.title,artist:track.artists[0]}}
   if(action==='pin'||action==='avoid'){if(trackRef(songId)?.provider!=='netease')throw Error('本地音源暂不支持版本偏好')
    if(!state.live||!record.owner)throw Error('仅正式运行时可为点歌人保存偏好')
    busy=true
    try{return await save(action,record,selection)}finally{busy=false}
   }
   if(!['play','insert'].includes(action))throw Error('未知操作')
   if(trackRef(songId)?.provider!=='netease'&&!state.internal)throw Error('本地音源仅内置播放器可用');command=songCommand(songId,action==='insert')
  }
  if(!state.online||state.paused)throw Error('超级歌姬离线或任务队列已暂停')
  if(clock()-last<1300)throw Error('操作过快，请稍后重试')
  if(!state.live)return '试运行预览 · '+command
  busy=true;last=clock()
  try{
   const result=await send(command,selection,record,()=>gen===snapshot)
   if(typeof result==='string')return result
   return '已发至频道 · '+command
  }finally{busy=false}
 }
 return {remember,run,reset(){records.clear();gen++;last=-Infinity}}
}
export function coverUrl(raw){
 try{
  const u=new URL(raw)
  if(!/^https?:$/.test(u.protocol)||!/^p\d+\.music\.126\.net$/i.test(u.hostname)||u.port||u.username||u.password||u.pathname.length>400)return ''
  return 'https://'+u.hostname+u.pathname+'?param=240y240'
 }catch{return ''}
}
