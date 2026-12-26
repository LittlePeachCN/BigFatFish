import {trackRef,songCommand,sourceCommand} from './music-sources.mjs'
const ID=/^[1-9]\d{0,14}$/
const modes=['顺序播放','循环播放','单曲循环','随机播放','随机循环']
export function songId(cmd){
 return sourceCommand(cmd)||/^!wn? https:\/\/music\.163\.com\/song\?id=([1-9]\d{0,14})$/.exec(cmd)?.[1]
}
export function playlistId(cmd){
 return /^!gd https:\/\/music\.163\.com\/playlist\?id=([1-9]\d{0,14})$/.exec(cmd)?.[1]
}
export function localMusic({emit,player,started,changed,notice=()=>{},update=()=>{},failed=()=>{},recovering=()=>{},active=()=>true,timeout=35000,random=Math.random,resolveSource}){
 let pending,loadingList,now,queue=[],history=[],mode='顺序播放',serial=0,generation=0,failures=0,hold=false,activePlaylist=null
 let ordinal=0
 function reorder(shuffle){
  const fixed=queue.filter(x=>x.priority)
  const rest=queue.filter(x=>!x.priority&&!x.future)
  const future=queue.filter(x=>!x.priority&&x.future)
  if(shuffle){
   for(let i=rest.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1))
    ;[rest[i],rest[j]]=[rest[j],rest[i]]
   }
  }else rest.sort((a,b)=>a.ordinal-b.ordinal)
  queue=fixed.concat(rest,future)
 }
 function changeMode(next,force=false){
  const wasRandom=mode.startsWith('随机')
  mode=next
  if(mode!=='随机循环'&&mode!=='循环播放')queue=queue.filter(x=>!x.future)
  if(force||wasRandom!==mode.startsWith('随机'))reorder(mode.startsWith('随机'))
  notify()
  const message=force?'已重新打乱播放顺序':'播放模式已切换为'+mode
  notice(message);return message
 }
 // A completed random-loop track belongs to the next round only.
 function recycle(item){
  if(item.noRepeat||item.once||queue.length>=500)return
  if(mode==='循环播放'||mode==='随机循环'){
   const copy={...item,paused:false,retries:0}
   if(mode==='随机循环'){
    copy.future=true
    const first=queue.findIndex(x=>x.future)
    const low=first<0?queue.length:Math.max(1,first)
    const pos=low+Math.floor(random()*(queue.length-low+1))
    queue.splice(pos,0,copy)
    if(queue[0].future&&queue[0].id===item.id){
     const j=queue.findIndex(x=>x.id!==item.id)
     if(j>0)[queue[0],queue[j]]=[queue[j],queue[0]]
    }
   }else queue.push({...copy,future:true})
  }
 }
 const playlistCache=new Map()
 const title=item=>item?.selection?.track?.title||'未知歌曲'
 const snapshot=()=>({held:hold,playMode:mode,next:queue.some(x=>x.priority)?title(queue.find(x=>x.priority)):mode==='单曲循环'&&now&&!now.noRepeat?title(now):queue.length?title(queue[0]):'无',total:queue.length+' 首待播',queueTitles:queue.slice(0,500).map(title),queueKeys:queue.slice(0,500).map(x=>x.key)})
 function notify(){update(now,snapshot())}
 function cancel(){
  if(loadingList)loadingList.reject('请求已取消')
  if(pending){const p=pending;p.reject('请求已取消');if(p.loading)player.stop()}
 }
 function halt(clear=true){
  generation++
  hold=false
  if(now){const old=now;now=undefined;changed(old,'已停止')}
  if(clear){queue=[];history=[];activePlaylist=null}
  cancel()
  player.stop()
  notify()
 }
 function stop(){halt()}
 function suspend(){
  // Connection loss cancels the old playback token, not the user's queue.
  const item=now||pending?.meta,paused=now?.paused||hold
  if(pending&&queue.length<500)pending.resolve('已加入恢复队列 · 《'+title(item)+'》')
  halt(false)
  hold=Boolean(paused)
  if(item&&queue.length<500){
   queue.unshift({...item,paused:false,priority:true})
   recovering(item,'音乐连接中断 · 重连后从头恢复《'+title(item)+'》')
  }else if(item)failed(item,'音乐连接中断 · 待播队列已满，未自动恢复当前歌曲')
  notify()
 }
 function entry(id,meta){
  const track=meta.selection?.track||{id,title:'网易云 #'+id,artists:[]}
  const goal=meta.selection?.goal?.title?meta.selection.goal:{title:track.title,artist:track.artists?.[0]||''}
  return {...meta,id,ordinal:++ordinal,selection:{...meta.selection,goal,track},cmd:songCommand(id)}
 }
 function enqueue(item,front=false){
  if(queue.length>=500)throw Error('待播队列已满（500 首）')
  if(front){item.priority=true;queue.unshift(item)}else {const boundary=queue.findIndex(x=>x.future);queue.splice(boundary<0?queue.length:boundary,0,item)}
  notify()
 }
 function pump(){
  if(!active()||pending||now||hold||!queue.length||failures>=3)return
  if(queue[0].future)for(const x of queue)delete x.future
  const item=queue.shift();delete item.priority
  notify()
  const run=generation
  start(item,active).catch(e=>{if(run!==generation)return;failed(item,e.message);failures++;if(failures===3)failed(item,'连续三首播放失败，暂缓自动续播，请手动切歌继续');queueMicrotask(pump)})
 }
 function start(item,valid,direct=false){
  if(!valid())return Promise.reject(Error('频道或请求已失效'))
  const run=generation
  return new Promise((resolve,reject)=>{
   const p=pending={id:item.id,key:item.requested?item.key+'-run-'+(++serial):item.key,valid,meta:item,
    resolve:text=>settle(null,text),reject:msg=>settle(Error(msg))}
   const timer=setTimeout(()=>{if(pending===p){p.reject('取音源或缓冲超时');if(p.loading)player.stop()}},timeout)
   function settle(err,text){
    if(pending!==p)return
    clearTimeout(timer);pending=undefined
    if(err){reject(err);if(run===generation)setImmediate(pump)}
    else resolve(text||'内置播放 · 《'+title(item)+'》')
   }
   item.requested=true
   if(!direct){
    if(trackRef(item.id)?.provider==='netease')emit('resolve_audio',{item:item.id,key:p.key})
    else Promise.resolve().then(()=>{if(!resolveSource)throw Error('未配置此音源');return resolveSource(item.id)}).then(data=>reply({...data,key:p.key}),e=>p.reject(e.message))
   }
  })
 }
 function reply(data){
  const p=pending
  if(!p||data.key!==p.key||p.loading)return
  if(!active()){suspend();return}
  if(!p.valid())return p.reject('请求已失效')
  if(!data.url||data.id!==p.id)return p.reject('取音源失败，请检查本机登录、权限和网络')
  p.loading=true
  const item=p.meta,run=generation
  const options={
   kbps:data.kbps,volume:data.volume,root:data.root,
   available:()=>pending===p&&p.valid(),
   first(){
    if(pending!==p)return
    now=item;p.resolve();started(item);notify()
   },
   ended(state){
    // The audio clock may observe the disconnect before TS emits its event.
    // Recover here too, without waiting for or duplicating the connection callback.
    if(state==='连接中断'&&run===generation&&(pending===p||now===item)){
     const canRecover=queue.length<500
     if(pending===p){if(canRecover)p.resolve('已加入恢复队列 · 《'+title(item)+'》');else p.reject('待播队列已满，无法恢复')}
     if(now===item){hold=Boolean(now.paused);now=undefined;changed(item,'已停止')}
     if(canRecover){queue.unshift({...item,paused:false,priority:true});recovering(item,'音乐连接中断 · 重连后从头恢复《'+title(item)+'》')}
     else failed(item,'音乐连接中断 · 待播队列已满，未自动恢复当前歌曲')
     notify();return
    }
    if(pending===p)p.reject('缓冲中断或请求失效')
    if(now!==item)return
    now=undefined;changed(item,'已停止')
    if(run===generation){
     if(state==='已结束'){
      failures=0
      history.push({...item,paused:false,retries:0});if(history.length>100)history.shift()
      if(mode==='单曲循环'&&!item.noRepeat&&!queue[0]?.priority&&queue.length<500)queue.unshift({...item,paused:false,retries:0})
      else recycle(item)
      if(!queue.length)notice('播放队列已结束')
     }else if(state==='播放失败'){
      if(!item.retries&&queue.length<500){
       queue.unshift({...item,paused:false,priority:true,retries:1})
       recovering(item,'播放中断 · 重新获取同一首歌音源（仅重试一次）')
      }else{failures++;failed(item,'播放中断，已结束本次尝试');if(failures===3)failed(item,'连续三首播放失败，暂缓自动续播，请手动切歌继续')}
     }
     queueMicrotask(pump)
    }
    notify()
   }
  }
  Promise.resolve(player.play(p.id,data.url,data.quality,options)).then(()=>{
   if(pending===p)p.reject('无法启动内置播放')
  },()=>p.reject('内置播放失败'))
 }
 function replace(item,valid,direct=false){
  halt(false)
  return start(item,valid,direct)
 }
 function cachedPlaylist(id,ttl=600000){
  const target=String(id||'')
  if(activePlaylist?.id===target&&activePlaylist.tracks.length)return activePlaylist
  const hit=playlistCache.get(target)
  if(hit&&Date.now()-hit.time<ttl)return {id:target,name:hit.name,tracks:hit.tracks}
  return null
 }
 function fetchPlaylist(id,valid=()=>true){
  if(!valid())return Promise.reject(Error('频道或请求已失效'))
  const target=String(id||'')
  if(!ID.test(target))return Promise.reject(Error('歌单 ID 无效'))
  const cached=cachedPlaylist(target)
  if(cached)return Promise.resolve(cached.tracks)
  if(loadingList){
   if(loadingList.id===target&&loadingList.inspectOnly&&loadingList.promise)return loadingList.promise
   return Promise.reject(Error('正在加载歌单，请稍后重试'))
  }
  let outer
  const promise=new Promise((resolve,reject)=>{
   const key='inspect-'+Date.now()+'-'+(++serial)
   const p=outer=loadingList={key,id:target,inspectOnly:true,meta:{},valid,resolve,reject:msg=>settle(Error(msg))}
   const timer=setTimeout(()=>p.reject('歌单读取超时'),timeout)
   function settle(err,result){if(loadingList!==p)return;clearTimeout(timer);loadingList=undefined;err?reject(err):resolve(result)}
   p.complete=result=>settle(null,result)
   emit('resolve_playlist',{item:target,key})
  })
  if(outer)outer.promise=promise
  return promise
 }
 async function run(cmd,meta,valid){
  if(!valid())throw Error('频道或请求已失效')
  const id=songId(cmd),list=playlistId(cmd)
  if(list){
   failures=0
   if(loadingList)throw Error('正在加载歌单')
   return new Promise((resolve,reject)=>{
    const p=loadingList={key:meta.key,id:list,meta,valid,resolve,reject:msg=>settle(Error(msg))}
    const timer=setTimeout(()=>p.reject('歌单加载超时'),timeout)
    function settle(err,result){if(loadingList!==p)return;clearTimeout(timer);loadingList=undefined;err?reject(err):resolve(result)}
    p.complete=result=>settle(null,result)
    emit('resolve_playlist',{item:list,key:p.key})
   })
  }
  if(!id){
   if(cmd==='reshuffle')return changeMode(mode==='随机循环'||mode==='循环播放'?'随机循环':'随机播放',true)
   if(cmd.startsWith('!mode ')&&modes.includes(cmd.slice(6)))return changeMode(cmd.slice(6))
   if(cmd==='!now')return now?(now.paused?'已暂停':'正在播放')+'《'+title(now)+'》，待播 '+queue.length+' 首':hold?'已暂停，等待继续播放':'当前没有内置播放，待播 '+queue.length+' 首'
   if(cmd==='stop'){stop();notice('已停止播放并清空队列');return '已停止内置播放并清空队列'}
   if(cmd==='clear'){
    const count=queue.length
    loadingList?.reject('已取消歌单加载')
    queue=[];hold=false;activePlaylist=null
    if(now)now.noRepeat=true
    if(pending)pending.meta.noRepeat=true
    const message='已清空待播队列 · 移除 '+count+' 首'
    notify();notice(message);return message
   }
   if(cmd==='!x'){
    failures=0
    if(hold&&!now&&queue.length)queue.shift()
    const old=now
    halt(false)
    if(old)recycle(old)
    if(old){history.push({...old,paused:false});if(history.length>100)history.shift()}
    if(old&&!queue.length)notice('已切歌 · 队列已空');pump();return '已切歌'
   }
   if(cmd==='!s'){
    failures=0
    if(!history.length)throw Error('暂无上一首')
    const item=history.pop()
    if(now&&queue.length<500)queue.unshift({...now,paused:false,priority:true})
    return replace(item,valid)
   }
   if(cmd==='!stop'||cmd==='!go'){
    if(hold&&!now){if(cmd==='!go'){hold=false;notify();pump();return '已恢复待播歌曲，正在重新缓冲'}return '已暂停，等待继续播放'}
    if(!now)throw Error('当前没有可控制的内置歌曲')
    const wasPaused=now.paused;now.paused=cmd==='!stop';player.pause(now.paused)
    const state=now.paused?'已暂停':'正在播放';changed(now,state);notify();if(wasPaused!==now.paused)notice((now.paused?'已暂停':'已继续播放')+'《'+title(now)+'》')
    return state+'《'+title(now)+'》'
   }
   throw Error('内置模式暂只支持网易云歌曲、歌单和队列控制')
  }
  if(meta.selection&&String(meta.selection.track.id)!==id)throw Error('选曲与歌曲 ID 不一致')
  failures=0
  const item=entry(id,meta)
  const front=cmd.startsWith('!wn ')
  const interrupt=meta.preempt&&!meta.tail
  if(interrupt||front){
   const i=queue.findIndex(x=>String(x.id)===id)
   if(i>=0){
    const prior=queue.splice(i,1)[0]
    item.ordinal=prior.ordinal
    if(!meta.selection)item.selection=prior.selection
    if(prior.once)item.once=true
   }else if(activePlaylist&&now&&String(now.id)!==id)item.once=true
  }
  if(interrupt){
   if(now){
    if(String(now.id)!==id)recycle(now)
    history.push({...now,paused:false,retries:0});if(history.length>100)history.shift()
   }
   return replace(item,valid).then(()=>'已抢先播放 · 《'+title(item)+'》')
  }
  if(!front&&!meta.tail&&(meta.previous||meta.replay)){if(now)history.push({...now,paused:false});if(history.length>100)history.shift();return replace(item,valid)}
  if(now||pending||queue.length){enqueue(item,cmd.startsWith('!wn '));notice((cmd.startsWith('!wn ')?'已加入下一首':'已加入待播队列')+' · 《'+title(item)+'》');pump();return '已加入'+(cmd.startsWith('!wn ')?'下一首':'待播队列')+' · 《'+title(item)+'》'}
  return start(item,valid)
 }
 function playlistReply(data){
  const p=loadingList
  if(!p||p.key!==data.key)return
  if(!p.valid())return p.reject('歌单请求已失效')
  let tracks
  try{tracks=JSON.parse(data.tracks)}catch{return p.reject('歌单读取失败，请检查账号或权限')}
  if(!Array.isArray(tracks)||tracks.length>500)return p.reject('歌单数据异常')
  const normalized=tracks.filter(t=>ID.test(String(t?.id))&&typeof t.title==='string'&&Array.isArray(t.artists)).map(t=>({
   id:String(t.id),title:t.title.slice(0,160),artists:t.artists.slice(0,8).map(x=>String(x).slice(0,80)),...(t.cover?{cover:String(t.cover).slice(0,500)}:{}),album:String(t.album||'').slice(0,160)
  }))
  if(!normalized.length)return p.reject('歌单没有可加载的歌曲')
  const saved=normalized.slice(0,500)
  if(playlistCache.size>=16)playlistCache.delete(playlistCache.keys().next().value)
  playlistCache.set(p.id,{time:Date.now(),name:p.meta?.playlist?.name||'',tracks:saved})
  if(p.inspectOnly)return p.complete(saved)
  const list=saved.map(track=>entry(track.id,{
   ...p.meta,key:p.meta.key+'-'+(++serial),selection:{track}
  }))
  activePlaylist={id:p.id,name:p.meta?.playlist?.name||'',tracks:saved}
  if(now){history.push({...now,paused:false,retries:0});if(history.length>100)history.shift()}
  generation++;hold=false;failures=0
  if(pending){const cur=pending;cur.reject('已切换新歌单');if(cur.loading)player.stop()}
  else player.stop()
  now=undefined
  queue=list
  if(mode.startsWith('随机'))reorder(true)
  notice('已加载歌单 '+activePlaylist.name+' · '+list.length+' 首')
  p.complete('已覆盖播放列表 · 加载歌单 '+list.length+' 首')
  notify();pump()
 }
 function manual(data){
  failures=0
  const key='manual-'+Date.now()+'-'+(++serial)
  replace(entry(data.id,{key,uid:'@console',label:'本机',direct:true}),active,true).catch(()=>{})
  reply({...data,key})
 }
 function remove(key){
  const i=queue.findIndex(x=>x.key===key)
  if(i<0)return false
  const [removed]=queue.splice(i,1);notify();notice('已移除《'+title(removed)+'》');return true
 }
 function queueTracks(){
  const all=[...(now?.selection?.track?[now.selection.track]:[]),...queue.map(x=>x.selection?.track).filter(Boolean)]
  return [...new Map(all.filter(t=>ID.test(String(t?.id))).map(t=>[String(t.id),t])).values()]
 }
 return {run,reply,playlistReply,stop,cancel,manual,snapshot,remove,resume:pump,suspend,
  currentPlaylist:()=>activePlaylist,cachedPlaylist,fetchPlaylist,clearPlaylistCache:()=>playlistCache.clear(),queueTracks}
}
