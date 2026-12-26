import {withJob} from './services.mjs'
import {setTimeout as delay} from 'node:timers/promises'
export function mention(event,peers,self,music){
 if(event.targetMode!==2||event.invokerID===self)return
 const p=peers.get(event.invokerID)
 if(!p||!p.uid||p.uid!==String(event.invokerUID)||p.uid===music||['超级歌姬','大肥鱼','DeepSpeak','DeepSpeak·音乐'].includes(p.name))return
 const raw=String(event.message||'').normalize('NFKC').trim()
 const match=raw.match(/^(?:@(?:大肥鱼|DeepSpeak)|@?\[url=client:\/\/(\d+)\/[^\]\r\n]*\]@?(?:大肥鱼|DeepSpeak)\[\/url\])(?:[\s,，:：、]+|$)(.*)$/iu)
 if(!match||match[1]&&Number(match[1])!==self)return
 const text=match[2].trim()
 if(!text||text.length>(/https?:\/\//i.test(text)?1800:180)||/[\p{C}]/u.test(text))return
 return {uid:p.uid,text}
}
const follow=/刚才那|刚刚那|上一首|这一?首|那一?首|第.{1,2}首|再放一遍|^(?:文中|网页里|上个链接|刚才的网页)|^(那|后来|然后|接着|再说|继续讲|刚才|上一个|之前|我刚|它|他|她|这个|那个|详细|展开|还有|明天呢|后天呢|换回|换个|换成|记住|忘掉|清空|删除记忆|再来一遍|放这首)|(?:刚才|之前).*(?:说|聊|问)|(?:它|他的|她的).*(?:呢|吗|什么)/
const cancel=/^(?:请|帮我)?(?:取消我的(?:请求|问题|提问|排队)|不用回答了|停止播报|别回答了|我不问了)$/
const status=/^(?:我前面还有几个人|我排第几|我前面有几个人|查询排队情况)$/
export function scheduler({run,transcribe,valid,fast,notice,log,limit=15,perUser=3,parallel=2,asr=2,ttl=180000,timeout=60000}){
 const list=[],recent=new Map(),warned=new Map()
 let seq=0,scheduled=false,paused=false
 const alive=j=>list.includes(j)&&!j.signal.aborted&&valid(j)
 const report=(j,s)=>{
  const message='队列 #'+j.id+' · '+j.label+' · '+s
  if(log.emit)log.emit('task',{id:j.id,label:j.label,started:j.started,detail:s,source:j.source,state:list.includes(j)?j.state:'done',lane:j.lane||'',count:list.length,message})
  else log(message)
 }
 function tick(){
  if(scheduled)return
  scheduled=true
  queueMicrotask(()=>{scheduled=false;pump()})
 }
 function finish(j,reason){
  if(!list.includes(j))return
  clearTimeout(j.timer)
  if(reason)j.controller.abort()
  list.splice(list.indexOf(j),1)
  j.wait?.()
  report(j,reason||'处理结束')
  tick()
 }
 function enter(j,lane){
  if(!alive(j))return Promise.resolve()
  clearTimeout(j.timer)
  j.lane=lane;j.state='ready'
  j.timer=setTimeout(()=>finish(j,'等待超时'),ttl)
  report(j,lane==='voice'?'等待播报':lane==='music'?'等待点歌':'等待文字发送')
  return new Promise(resolve=>{j.wait=resolve;tick()})
 }
 function start(j){
  j.state='running'
  clearTimeout(j.timer)
  j.timer=setTimeout(()=>finish(j,'处理超时'),timeout)
  report(j,'处理中')
  Promise.resolve().then(()=>alive(j)&&withJob(j,()=>run(j,j.text))).then(()=>finish(j),()=>finish(j,'处理失败'))
 }
 function accept(j,text){
  if(!alive(j)||!text)return finish(j,'未听清或请求已失效')
  const q=text.trim().replace(/^大肥鱼[，, ]*/,'').replace(/[。！？?!，,\s]/g,'')
  if(cancel.test(q)||status.test(q)){
   const own=list.filter(x=>x!==j&&x.uid===j.uid)
   const index=list.indexOf(own[0])
   const targets=q==='停止播报'?own.filter(x=>x.state==='voice'):own
   const msg=status.test(q)?(index<0?'你当前没有排队。':'前面还有'+new Set(list.slice(0,index).map(x=>x.uid)).size+'个人。'):(targets.length?'已取消你的请求。':'没有可取消的请求。')
   if(cancel.test(q))for(const x of targets)finish(x,'本人取消')
   notice(j,msg)
   return finish(j)
  }
  if(j.overflow&&!fast(text)){
   notice(j,'排队已满，请稍后再试。')
   return finish(j,'排队已满')
  }
  j.wav=null;j.text=text;j.state='pending'
  report(j,'等待处理')
  if(fast(text)){j.lane='control';start(j)}
  tick()
 }
 function pump(){
  for(const j of [...list]){
   if(!alive(j)){finish(j,'成员或会话已失效');continue}
   const before=list.slice(0,list.indexOf(j))
   if(j.state==='audio'&&list.filter(x=>x.state==='asr').length<asr){
    j.state='asr';report(j,'正在转写')
    Promise.resolve().then(()=>alive(j)&&withJob(j,()=>transcribe(j.wav,j.signal))).then(t=>accept(j,t),()=>finish(j,'转写失败'))
   }else if(j.state==='pending'){
    if(list.filter(x=>x.state==='running'&&!x.lane).length>=parallel)continue
    if(before.some(x=>x.uid===j.uid||follow.test(j.text)||/^(忘掉|清空|记住)/.test(x.text||'')))continue
    start(j)
   }else if(j.state==='ready'){
    if(before.some(x=>x.lane===j.lane||(!x.lane&&j.lane!=='text')))continue
    j.state=j.lane
    clearTimeout(j.timer)
    j.timer=setTimeout(()=>finish(j,'执行超时'),timeout)
    report(j,j.lane==='voice'?'开始播报':j.lane==='music'?'执行点歌':'发送文字')
    j.wait()
   }
  }
 }
 function submit(data){
  const {uid,text}=data
  if(paused||!valid(data))return
  const last=recent.get(uid),now=Date.now()
  if(text&&last&&now-last.time<1200&&last.text===text)return
  const key=text?.replace(/[。！？?!，,\s]/g,'')
  const urgent=text&&(cancel.test(key)||status.test(key)||fast(text))
  if(text&&last&&now-last.time<450&&!urgent&&last.burst>=4)return
  const burst=last&&now-last.time<450?(last.burst||0)+1:1
  const full=list.length>=limit||list.filter(x=>x.uid===uid).length>=perUser
  const overflow=!text&&full&&list.some(x=>x.uid===uid)&&!list.some(x=>x.overflow)
  if(!urgent&&full&&!overflow){
   if(now-(warned.get(uid)||0)>2000){warned.set(uid,now);notice(data,'排队已满，请稍后再试。')}
   recent.set(uid,{text,time:now,burst});return
  }
  recent.set(uid,{text,time:now,burst})
  const controller=new AbortController()
  const j={...data,started:Date.now(),overflow,id:++seq,controller,signal:controller.signal,state:'audio'}
  j.enter=lane=>enter(j,lane)
  j.crowded=()=>list.some(x=>x.uid!==j.uid)
  j.timer=setTimeout(()=>finish(j,'排队超时'),ttl)
  list.push(j)
  report(j,text?'文字请求':'语音请求')
  if(text)accept(j,text)
  else tick()
  return j
 }
 function drop(uid){
  for(const j of [...list])if(!uid||j.uid===uid)finish(j,'已移出队列')
  if(uid){recent.delete(uid);warned.delete(uid)}else{recent.clear();warned.clear()}
 }
 function manage(action,id){
  if(action==='pause'||action==='resume')paused=action==='pause'
  else if(action==='cancel'){
   const j=list.find(x=>x.id===id)
   if(j)finish(j,'管理端取消')
  }else if(action==='clear'){
   for(const j of [...list])if(['pending','ready','audio'].includes(j.state))finish(j,'清空等待项')
  }else return false
  log.emit?.('queue_state',{paused,count:list.length})
  return true
 }
 return {manage,isPaused:()=>paused,submit,drop,alive,voicing:()=>list.some(x=>x.state==='voice'),size:()=>list.length}
}
export const pause=(ms,signal)=>delay(ms,undefined,{signal})

