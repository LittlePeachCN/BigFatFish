import {versionOf} from './catalog.mjs'
import {belongsToWork} from './music-plan.mjs'
const norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')
const urls=/https?:\/\/music\.163\.com\/(?:#\/)?song\?id=([1-9]\d{0,14})(?=$|[&#\s\[\]）)])/ig
// Plain TS announcements contain metadata, often without a song link.
function announcement(line){
 const body=line.match(/^(?:正在播放|当前播放|当前歌曲|开始播放|下一首|下一曲|已加入队列|已加入播放列表|已入队|点歌成功|插队成功)\s*[:：]\s*(.+)$/)?.[1]
 if(!body)return
 const text=body.replace(/\[url=[^\]]+\]([^\[]*)\[\/url\]/gi,'$1').replace(/\s*[(（](?:netease|网易云音乐|网易云|qqmusic|bilibili)[)）]\s*$/i,'').trim()
 if(!text||text.length>380||/https?:|www\.|\[url|[!\uFF01](?:w|s|x|mode)\b|密码|密钥|验证码|token|^(?:暂无|未播放|无|空|没有歌曲|未知|加载中|列表为空|没有下一首)[。…]*$/i.test(text))return
 const album=text.match(/\s+\[([^\[\]]{1,150})\]\s*$/)?.[1]
 const main=album?text.slice(0,text.lastIndexOf('[')).trim():text
 const parts=main.split(/\s+[-–—]\s+/)
 const artists=parts.length>1?parts.pop().split(/\s+\/\s+/).map(x=>x.trim()).filter(Boolean).slice(0,12):[]
 const title=parts.join(' - ').replace(/^《(.+)》$/,'$1').trim()
 if(!title||title.length>160||/^\d+\s*(?:首|秒)$/.test(title))return
 return {title,artists,album}
}
function sameArtist(a,b){
 return !a?.length||!b?.length||a.some(x=>b.some(y=>norm(x)===norm(y)))
}
export function sameRecording(a,b){
 if(a.id&&b.id)return String(a.id)===String(b.id)
 return norm(a.title)===norm(b.title)&&sameArtist(a.artists,b.artists)
}
export function parseReceipt(event,bot){
 if(!bot||event?.targetMode!==2||String(event.invokerUID)!==bot)return []
 const out=[]
 let listing=false
 for(let line of String(event.message).slice(0,4096).split(/\r?\n/).slice(0,32)){
  line=line.replace(/[\u200b-\u200f\ufeff]/g,'').replace(/\[\/?(?:b|i|color|size)(?:=[^\]]*)?\]/gi,'').replace(/^\s*(?:(?:【超级歌姬】|[♪♫♬🎶🎵▶✅❌]\uFE0F?)\s*)*\s*/u,'').trim()
  const loaded=line.match(/^已加载\s*(\d{1,6})\s*首(?:歌曲?)?\s*[,，]\s*(正在播放\s*[:：].+)$/)
  if(loaded){out.push({kind:'loaded',value:Number(loaded[1])});line=loaded[2]}
  const ids=[...new Set(Array.from(line.matchAll(urls),m=>m[1]))]
  if(ids.length>1)continue
  const id=ids[0],title=line.match(/《([^《》\r\n]{1,64})》/)?.[1]
  if(/^(?:当前)?(?:播放列表|播放队列|排队列表|队列)[:：]$/.test(line)){listing=true;out.push({kind:'list'});continue}
  if(listing&&/^\d{1,3}[.、)）]\s*/.test(line)&&(id||title)){
   out.push({kind:'listed',id,title,index:Number.parseInt(line,10)});continue
  }
  listing=false
  const mode=line.match(/^(?:当前)?播放模式(?:(?:已切换为|已设置为)\s*[:：]?|[:：])\s*(随机播放|列表循环|循环播放|顺序播放|单曲循环|随机循环|随机|顺序|单曲)[。！!]?$/)
  const size=line.match(/^(?:当前)?(?:播放列表|队列)(?:长度)?(?:共有?|[:：])\s*(\d{1,4})\s*(?:首(?:歌曲?)?)?[。！!]?$/)
  if(mode){out.push({kind:'mode',value:mode[1]});continue}
  if(size){out.push({kind:'size',value:Number(size[1])});continue}
  const add=(kind,state)=>out.push({kind,state,id,title,...announcement(line),...(loaded?{fromList:true}:{})})
  if(/^(?:已暂停|播放已暂停|暂停播放成功|已暂停播放)[。！! ]*$/.test(line))add('pause','已暂停')
  else if(/^(?:已恢复播放|已继续播放|恢复播放成功)[。！! ]*$/.test(line))add('resume','已恢复播放')
  else if(/^(?:播放已停止|已停止播放|播放结束|已播放完毕|当前没有正在播放的歌曲)[。！! ]*$/.test(line))add('stop','播放结束')
  else if(/^(?:播放列表|队列)已清空/.test(line))add('empty','队列已清空')
  else if(/^(?:播放失败|无法播放|点歌失败|添加失败|歌曲已下架|暂无版权|无版权|需要VIP|重复点歌|队列已满|播放列表已满|该歌曲已存在)/i.test(line)){
   const reason=line.replace(/《[^》]*》/g,'')
   if(/已满/.test(reason))add('reject','队列已满')
   else if(/重复|已存在|已在队列/.test(reason))add('reject','重复点歌')
   else if(/VIP|会员/i.test(reason))add('blocked','需要 VIP')
   else if(/版权|下架|无音源/.test(reason))add('blocked','版权或音源不可用')
   else add('reject','播放失败')
  }else if(/^(?:正在播放|当前播放|当前歌曲|开始播放)\s*[:：]/.test(line))add('playing','正在播放')
  else if(/^(?:下一首|下一曲)\s*[:：]/.test(line))add('next','下一首')
  else if(/^(?:已加入(?:播放列表|队列)|已入队|点歌成功|添加成功|成功加入播放列表|插队成功)(?:[:：\s！!《]|$)/.test(line))add('queued','已入队')
 }
 return out
}

// IDs can identify a recording but not two simultaneous requests for that recording.
export function receipts(clock=Date.now,onState=()=>{}){
 let commands=[],items=[],seen=new Map(),blocked=new Map(),status={},notify=()=>{},lastView=''
 let online=true
 const view=()=>!online?'超级歌姬离线 · 暂无播放回执':['当前','下一首','模式','队列'].map((k,i)=>k+' '+([(status.playing?.paused?'暂停 · '+status.playing.name:status.playing?.name),status.next?.name,status.mode,status.size==null?(status.loaded==null?null:'已加载 '+status.loaded+' 首'):status.size+' 首'][i]??'未确认')).join('   ·   ')
 function snapshot(){
  const p=status.playing,e=p?.entry
  return {online,title:p?.name,artist:p?.artists?.join(' / '),album:p?.album,cover:e?.item.track.cover,label:e?.label||e?.meta?.job?.label,
   state:!online?'歌姬离线':!p?'等待回执':p.paused?'已暂停':'正在播放',next:status.next?.name,playMode:status.mode,
   total:status.size!=null?status.size+' 首':status.loaded!=null?'已加载 '+status.loaded+' 首':undefined,queueTitles:status.list?.slice(0,30)}
 }
 function publish(){const data=snapshot(),key=JSON.stringify(data);if(key!==lastView){lastView=key;notify({kind:'view',text:view(),data})}}
 function change(e,state,phase){
  if(!e||e.phase===phase&&e.state===state)return
  e.state=state;e.phase=phase;onState()
  notify({kind:'state',entry:e,state})
 }
 function tick(){
  const now=clock()
  let stale=false
  if(commands.length)commands=commands.filter(x=>now-x.time<15000)
  for(const [key,time] of seen)if(now-time>3000)seen.delete(key)
  for(const [key,time] of blocked)if(now>=time)blocked.delete(key)
  for(const e of items)if(e.phase==='sent'&&now-e.time>=20000)change(e,'回执超时，未确认','timeout')
  while(items.length&&now-items.at(-1).time>=1800000)items.pop()
  for(const key of ['playing','next','mode','size','list','loaded'])if(status[key]!=null&&now-status[key+'At']>=300000){
   if(key==='playing')change(status.playing.entry,'播放状态已过期','past')
   delete status[key];stale=true
  }
  if(stale||!lastView)publish()
 }
 function clear(reason='状态已重置'){
  for(const e of items)if(['sent','queued','playing'].includes(e.phase))change(e,reason,'past')
  commands=[];items=[];status={};seen.clear();blocked.clear();publish()
 }
 function submit(e){e.phase='sent';items.unshift(e);items.length=Math.min(80,items.length)}
 function watch(cmd,meta){
  const kind=cmd.startsWith('!mode ')?'mode':/^!gd /.test(cmd)?'loaded':({'!now':'playing','!stop':'pause','!go':'resume'})[cmd]
  if(!kind||!meta)return
  commands.push({kind,meta,time:clock(),expected:kind==='mode'?cmd.slice(6).trim():''})
  commands=commands.slice(-12)
 }
 function accept(event,bot){
  const rows=parseReceipt(event,bot)
  if(!rows.length)return []
  tick()
  const updates=[]
  for(const row of rows){
   const {id,title,kind,state,value}=row,now=clock()
   const pending=commands.filter(x=>x.kind===kind&&(!x.expected||x.expected===value))
   if(pending.length===1){
    const command=pending[0]
    commands=commands.filter(x=>x!==command)
    const label=kind==='loaded'?'已加载 '+value+' 首':kind==='mode'?'已设置 · '+value:kind==='playing'&&title?'当前 · '+title:state
    if(kind!=='playing'||title||id)notify({kind:'command',key:command.meta.key,state:label})
   }
   const key=JSON.stringify(row)
   if(seen.has(key)&&['queued','blocked','reject'].includes(kind))continue
   seen.set(key,now)
   if(seen.size>150)seen.delete(seen.keys().next().value)
   const candidates=row.fromList?[]:items.filter(e=>!['failed','past'].includes(e.phase)&&(id?String(e.item.track.id)===id:title&&norm(e.item.track.title)===norm(title)&&sameArtist(row.artists,e.item.track.artists)))
   const e=candidates.length===1?candidates[0]:null
   if(kind==='loaded'){delete status.next;delete status.list;delete status.size;status.loaded=value;status.loadedAt=now}
   else if(kind==='list'){status.list=[];status.listAt=now}
   else if(kind==='listed'){
    if(!status.list)continue
    status.list.push(e?.item.track.title||title||'#'+id)
    if(e?.phase!=='playing')change(e,'已入队','queued')
   }else if(kind==='mode'||kind==='size'){status[kind]=value;status[kind+'At']=now}
   else if(kind==='empty'){
    for(const x of items)if(x.phase==='queued')change(x,'队列已清空','past')
    delete status.loaded;delete status.next;status.list=[];status.listAt=now;status.size=0;status.sizeAt=now
   }else if(kind==='stop'){
    change(status.playing?.entry,state,'past');delete status.playing;delete status.next
   }else if(kind==='pause'||kind==='resume'){
    if(status.playing){status.playing.paused=kind==='pause';change(status.playing.entry,kind==='pause'?state:'正在播放','playing')}
   }else if(kind==='playing'||kind==='next'){
    if(!id&&!title){
     delete status[kind]
     updates.push({...row,kind:kind==='playing'?'unknown':'next'})
     continue
    }
    const name=e?.item.track.title||title||(id?'#'+id:'未知')
    if(kind==='playing'&&status.playing&&!sameRecording(status.playing,{...row,title:name})){
     change(status.playing.entry,'上次确认播放','past');delete status.next;delete status.list;delete status.size
    }
    if(kind==='playing'&&id&&status.next?.id===id)delete status.next
    status[kind]={album:row.album||e?.item.track.album,name,title:name,id,artists:row.artists||e?.item.track.artists,entry:e};status[kind+'At']=now
    if(kind==='playing'){if(id)blocked.delete(id);change(e,state,'playing')}
    else if(e?.phase!=='playing')change(e,state,'queued')
   }else if(kind==='queued'){
    if(!rows.some(x=>x.kind==='list'))delete status.list
    if(!rows.some(x=>x.kind==='size'))delete status.size
    if(e&&e.phase!=='playing')change(e,state,'queued')
   }else if(e&&e.phase!=='playing'&&now-e.time<60000){
    change(e,state,'failed')
    if(status.next?.entry===e)delete status.next
    if(kind==='blocked'&&id&&now-e.time<20000){
     blocked.set(id,now+600000)
     if(blocked.size>100)blocked.delete(blocked.keys().next().value)
     notify({kind:'retry',entry:e})
    }
   }else if(!e)notify({kind:'unmatched',state})
   updates.push({...row,entry:e})
  }
  publish()
  return updates
 }
 function question(q,uid){
  tick()
  if(/^(?:这个|当前|刚才的)?歌单(?:一共|总共)?(?:加载了|有)(?:几|多少)首歌?$/.test(q))return status.loaded==null?'还没有收到歌单加载回执。':'这次加载了 '+status.loaded+' 首。'
  if(/^(?:请问)?(?:现在|当前)?(?:播放列表|队列)(?:里)?(?:有|还有|都有哪些|有哪些|都有)(?:哪些歌|什么歌|哪些歌曲|什么歌曲|歌|歌曲)$/.test(q))return status.list?.length?'最近的队列回执里有'+status.list.slice(0,5).join('、')+'。':status.size===0?'队列已清空。':'没有可核对的队列明细。'
  if(/^(?:请问)?(?:现在|当前)?(?:的)?播放模式(?:是什么|是啥|是什么模式|呢)?$/.test(q))return status.mode?'当前播放模式是'+status.mode+'。':'还没有收到播放模式回执。'
  if(/^(?:现在|当前)?(?:播放列表|队列|队伍里)(?:里)?(?:还)?(?:有|剩|共有)?(?:多少|几)首(?:歌)?$/.test(q))return status.size==null?(status.loaded==null?'还没有收到队列长度回执。':'歌单加载了 '+status.loaded+' 首，剩余数量还未确认。'):'最近一次回执显示队列有 '+status.size+' 首。'
  if(/^(?:请问)?(?:现在|当前)?下一首(?:歌|曲)?(?:是什么(?:歌)?|是哪首歌?|叫什么|是啥|是谁的歌|放什么|呢)$/.test(q))return status.next?'下一首是'+status.next.name+'。':'还没有收到下一首的回执。'
  if(/^(?:我|我的)(?:刚才|刚刚)?点的(?:歌|那首歌?)?(?:怎么样了|成功了吗|放了吗|播放了吗|排上了吗|入队了吗|什么状态)$/.test(q)){
   const e=items.find(x=>x.uid===uid)
   return e?'《'+e.item.track.title+'》'+e.state+'。':'没有可核对的个人点歌回执。'
  }
  if(/^(?:现在|当前)?(?:暂停了吗|在播放吗|播放状态怎么样)$/.test(q))return status.playing?(status.playing.paused?'已暂停。':'最近确认正在播放 '+status.playing.name+'。'):'目前没有可核对的播放状态。'
 }
 return {accept,clear,tick,submit,question,watch,snapshot,clearBlocked(){blocked.clear()},online(value){if(online!==value||!lastView){online=value;publish()}},interrupt(){
  change(status.playing?.entry,'等待新播放回执','past')
  delete status.playing;delete status.next;delete status.list;delete status.size;publish()
 },listen(fn){notify=fn},blocked(id){return (blocked.get(String(id))||0)>clock()},view}
}
export function backups(r){
 const track=r.selection?.track,goal=r.selection?.goal
 if(!track||/指定录音|只要这版|只要这首|不要换版/.test(r.spoken||r.query)||r.replay||r.change||r.playlist||!r.query||!track.artists?.length||versionOf(track)!=='未标注改编')return []
 const ids=new Set([String(track.id)])
 return (r.candidates||[]).filter(x=>{
  const id=String(x.id)
  if(!/^[1-9]\d{0,14}$/.test(id)||ids.has(id)||x.blocked||!belongsToWork(x,goal?.work)||versionOf(x)!=='未标注改编')return false
  if(norm(x.title)!==norm(track.title)||!x.artists?.length||norm(x.artists[0])!==norm(track.artists[0]))return false
  ids.add(id);return true
 }).slice(0,2)
}

export async function planRetry(meta,{ok,tracker,gate,ticket,clock=Date.now,sleep=ms=>new Promise(done=>setTimeout(done,ms))}){
  const {job,request,remaining}=meta
  if(!ok()||meta.attempt>=2||!remaining.length)return
  const track=remaining.find(x=>!tracker.blocked(x.id))
  if(!track)return
  const cmd=(request.prefix==='wn'?'!wn ':'!w ')+'https://music.163.com/song?id='+track.id
  const wait=Math.max((gate.global||0)+1300,(gate.last.get(job.uid)||0)+5100)-clock()
  if(wait>0)await sleep(wait)
  if(!ok()||!tracker.blocked(request.selection.track.id)||tracker.blocked(track.id)||!gate.permit(job.uid,cmd))return
  const key=ticket(),attempt=meta.attempt+1
  const r={...request,selection:{...request.selection,track},basis:'不可用录音重试 '+attempt+'/2',comparison:''}
  const next={...meta,key,attempt,request:r,remaining:remaining.slice(remaining.indexOf(track)+1)}
  return {cmd,next}
}
