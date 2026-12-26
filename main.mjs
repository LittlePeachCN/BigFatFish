import {createSources,sourceRequest,songCommand,trackRef,sourceLabels} from './music-sources.mjs'
import {feedback,avatarWriter} from './playback-feedback.mjs'
import {queueRequest,queueDelivery} from './queue-request.mjs'
import {localMusic,songId,playlistId} from './local-music.mjs'
import {fetchPublicPlaylist,aliasPlaylistId} from './playlist-pick.mjs'
import {localPlayer} from './fish-player.mjs'
import {musicLink} from './music-link.mjs'
import {musicPanel,coverUrl} from './music-panel.mjs'
import {songPrefs,preferenceCommand,preferenceBridge} from './song-prefs.mjs'
import {backups,planRetry} from './receipts.mjs'
import {choices} from './music-plan.mjs'
import {musicRecord} from './activity.mjs'
import {events} from './events.mjs'
import {retryTS,channelRecovery} from './recovery.mjs'
import {observe} from './services.mjs'
import {linkOf} from './research.mjs'
import {scheduler,mention,pause} from './queue.mjs'
import {noteBridge} from './persona.mjs'
import {songMemory} from './versions.mjs'
import {transcribe} from './cloud.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createInterface} from 'node:readline'
import {Worker} from 'node:worker_threads'
import {Gate,eligible} from './core.mjs'
import {Segments,WINDOW_MS,routeSegment,packetNote,isolatedTail,tailReport} from './voice.mjs'
import {createPicker} from './original.mjs'
import {speech,voiceName} from './tts.mjs'
import {createReader,channelSender} from './read-aloud.mjs'
import {sendAnswer} from './channel-audio.mjs'
import {route,createAnswers,synthesize,localSpeech} from './answers.mjs'
import {directory} from './members.mjs'
import {createChime} from './chime.mjs'
import {normalizeWakeWord,stripWakePrefix} from './wake-word.mjs'
const mode=process.argv[2],ipc=process.argv.includes('--ipc')
const {log,scoped,emit,packet}=events(ipc)
observe(emit)
const state=(state,message,slot=0)=>emit('state',{state,message,slot})
const MUSIC_NAME='DeepSpeak·音乐'
let reader,updates,local,player,client,musicConnection,connectMusic,musicAvailable,worker,answers,manageQueue,manageMusic,stopping=false
const shutdown=new AbortController()
let manualTicket=0
async function stop(code=0){
 if(stopping)return
 stopping=true;shutdown.abort()
 local?.cancel();player?.stop()
 reader?.reset()
 answers?.interrupt()

 setTimeout(()=>process.exit(code),1700).unref()
 if(updates)await Promise.race([updates.close(),new Promise(r=>setTimeout(r,1100))])
 await Promise.allSettled([worker?.terminate(),musicConnection?.detach(),client?.disconnect()])
 await new Promise(r=>process.stdout.write('',r))
 process.exit(code)
}
function fail(e){
 log('未能继续 · '+(e.code||e.name)+' '+(e.code==='ERR_MODULE_NOT_FOUND'?'请先安装组件。':String(e.message).split('\n')[0].slice(0,160)),'错误')
 void stop(1)
}
process.on('uncaughtException',fail)
process.on('unhandledRejection',fail)
process.on('SIGINT',()=>stop())
const source=mode==='check'?null:createInterface({input:process.stdin})
if(mode==='check')start({}).catch(fail)
else source.once('line',line=>{
 const config=JSON.parse(line.replace(/^\uFEFF/,''))
 if(mode!=='preview'&&mode!=='audition')source.on('close',()=>stop())
 if(ipc)config.saveSong=preferenceBridge(source,emit,config)
 config.saveNote=noteBridge(source,log)
 source.on('line',line=>{
  if(ipc){
   let data
   try{data=JSON.parse(line)}catch{return}
   if(data.v===1&&data.type==='local_song'){
    if(data.action==='reply'){local?.reply(data);return}
    if(data.action==='playlistReply'){local?.playlistReply(data);return}
    if(data.action==='playlist'&&local&&mode==='live'){
     const command='!gd https://music.163.com/playlist?id='+data.id
     local.run(command,{key:'playlist-ui-'+Date.now(),uid:'@console',label:'本机',playlist:{id:String(data.id),name:'歌单 #'+data.id}},()=>musicAvailable?.()).then(text=>emit('music_result',{text,source:'internal'}),e=>emit('music_result',{text:e.message,source:'internal'}))
     return
    }
    if(data.action==='remove'){if(local)emit('music_result',{text:local.remove(data.key)?'已移除待播歌曲':'歌曲已离开待播队列',source:'internal'});return}
    if(['clear','reshuffle'].includes(data.action)){local?.run(data.action,{},()=>true).then(text=>emit('music_result',{text,source:'internal'})).catch(()=>{});return}
    if(data.action==='stop'){manualTicket++;if(local)updates?.notice('已停止播放并清空队列');local?.stop();player?.stop();emit('music_result',{text:'已停止内置播放。',source:'internal'})}
    else if(data.action==='volume'){config.musicVolume=data.volume;player?.volume(data.volume);updates?.volume(data.volume)}
    else if(data.action==='play'){
     const ticket=++manualTicket
     if(mode==='live')void connectMusic?.().then(()=>{
      if(ticket!==manualTicket||!musicAvailable?.())return
      if(local)local.manual(data)
      else return player.play(data.id,data.url,data.quality,{kbps:data.kbps,volume:data.volume})
     }).catch(()=>emit('music_result',{text:'独立音乐客户端未连接，请检查频道权限和空位。',source:'internal'}))
    }
    return
   }
   if(data.v===1&&data.type==='music_ui')manageMusic?.(data)
   if(data.v===1&&data.type==='tts_settings'){
    config.tts=data.settings
    log('语音服务已切换 · '+voiceName(config))
    return
   }
   if(data.v===1&&data.type==='reader'){
    if(data.action==='update')config.reader=data.settings
    reader?.manage(data);return
   }
   if(data.v===1&&data.type==='queue')manageQueue?.(data.action,data.id)
   if(data.v===1&&data.type==='members'&&Array.isArray(data.items))config.members=data.items
   return
  }
  if(line.startsWith('MEMBERS ')){
   const list=JSON.parse(Buffer.from(line.slice(8),'base64').toString())
   if(Array.isArray(list))config.members=list
  }else if(!line.startsWith('NOTE_ACK '))stop()
 })
 start(config).catch(fail)
})
async function start(cfg){
 if(mode==='audition'){
  try{
   const pcm=await speech(cfg,cfg.auditionVoice||'default','你好，我是 DeepSpeak。这是语音合成试听。',shutdown.signal,log,(key,...args)=>{
    if(!key)throw Error('缺少 DeepSeek 密钥')
    return synthesize(key,...args)
   })
   localSpeech(pcm,log)
  }catch{log('试听失败，请检查语音服务配置和网络。','注意')}
  return stop()
 }
 const wakeWord=normalizeWakeWord(cfg.wakeWord)
 cfg.wakeWord=wakeWord
 if(['preview','lookup'].includes(mode))cfg.phrase=stripWakePrefix(cfg.phrase,wakeWord)
 const gate=new Gate(JSON.parse(fs.readFileSync('aliases.json','utf8').replace(/^\uFEFF/,'')))
 const qa=cfg.qa!==false&&mode!=='probe'&&mode!=='list'
 const book=directory(cfg)
 let rosterTag=''
 player=localPlayer((p,c)=>musicConnection.client.sendVoice(p,c),()=>mode==='live'&&active&&!stopping&&client.channelID===target&&musicConnection?.ready,text=>emit('music_result',{text,source:'internal'}),undefined,metrics=>emit('local_audio',metrics))
 answers=createAnswers(cfg,mode,scoped('问答'),(packet,codec)=>client.sendVoice(packet,codec),line=>ts.sendChannelMessage(client,line))
 if(mode==='preview'){
  log('离线仅展示本地规则 · 在线测试由 DeepSeek 判断')
  const special=linkOf(cfg.phrase)?null:await book.resolve('',cfg.phrase)
  if(special?.playlistSong){log('离线解析 · 歌单内 DS 抢先选曲 · '+special.playlistSong.query);return stop()}
  const localPreview=cfg.internalPlayer?queueRequest(cfg.phrase):{}
  const r=localPreview.command?localPreview:route(localPreview.text||cfg.phrase,gate.aliases,qa)
  if(localPreview.when)log('内置队列 · '+({now:'立即播放',next:'下一首播放',tail:'加入队尾'})[localPreview.when])
  if(r.change){log('离线解析 · 同曲换版 · '+(r.change.artist||r.change.kind));return stop()}
  if(r.question){log('离线解析 · 语音问答');return stop()}
  if(r.known)log('离线解析 · 明日方舟 · 《'+r.known.heard+'》→《'+r.known.title+'》 · '+r.known.artist)
  else log(r.query?'离线解析 · '+(r.topic?'主题推荐 '+r.topic.join('、'):r.clue?'待核对出处 '+r.clue.source+' · 曲名《'+r.clue.heard+'》':'待核验原唱 '+r.query):r.command?'预览   '+r.command:'忽略 · 请检查指令')
  return stop()
 }
 if(mode==='lookup'){
  if(!cfg.key)throw Error('请填写 DeepSeek API Key')
  const text=cfg.phrase
  const special=linkOf(text)?null:await book.resolve('',text)
  if(special?.localAnswer){log('仅预览 · '+special.localAnswer);return stop()}
  const req=special||await answers.decide(text,gate.aliases,qa,true,null)
  if(!req){await new Promise(resolve=>process.stdout.write('',resolve));return stop()}
  let cmd
  try{cmd=await createPicker({...cfg,aliases:gate.aliases},scoped('点歌'))(req)}
  catch(e){emit('music',musicRecord(req,null,'选曲失败','',e.message));throw e}
  if(req.pendingChoice){
   emit('music',musicRecord(req,null,'需确认'))
   log('仅预览 · '+req.pendingChoice.question)
   return stop()
  }
  if(cmd)emit('music',musicRecord(req,null,'在线测试',cmd))
  log(cmd?'仅查歌，不发送 · '+cmd:'未匹配，请用“播放”或“请问”开头')
  return stop()
 }
 if(!['check','list','dry','live','probe'].includes(mode))throw Error('未知模式')
 const api=await import('@honeybbq/teamspeak/client')
 const ts=await import('@honeybbq/teamspeak')
 for(const f of [api.Client,api.generateIdentity,api.parseIdentity,ts.moveClient,ts.sendChannelMessage])if(typeof f!=='function')throw Error('TS 组件版本不兼容')
 let jobs=[],busy=false,epoch=0,music='',peers=new Map(),active=false
 let musicOnline=false,ownMusicUID='',musicWanted=false,ownMusicClientID=null
 const target=BigInt(cfg.channel||0)
 const level=['standard','boost','high'].includes(cfg.level)?cfg.level:'boost'
 const songs=songMemory()
 const options=choices()
 const rules=songPrefs(cfg)
 const tracker=answers.music.tracker
 const internal=ipc&&cfg.internalPlayer===true&&['live','dry'].includes(mode)
 const sources=createSources({catalogPath:cfg.musicCatalog,preferred:cfg.musicSource})
 if(internal){const result=await sources.refresh();log('音源 · '+result.count+' 首授权本地歌曲 · '+(result.error||'已导入'))}
 musicAvailable=()=>active&&!stopping&&client.channelID===target&&(mode==='dry'||musicConnection?.ready)
 function showInternal(item,state){
  const t=item.selection.track
  emit('playback',{state,title:t.title,artist:t.artists?.join(' / ')||'网易云音乐',album:[t.source,t.album].filter(Boolean).join(' · '),label:item.label,artwork:item.artwork,cover:coverUrl(t.cover),...local.snapshot()})
  emit('receipt',{key:item.key,state})
 }
 if(internal){
  log('点歌播放端 · 内置播放器 · 队列播放模式','点歌')
  updates=feedback({
   getMusic:()=>mode==='live'&&musicConnection?.ready&&client.channelID===target?musicConnection.client:null,
   enabled:()=>cfg.musicNotice!==false&&active&&!stopping,
   send:line=>ts.sendChannelMessage(client,line,{signal:AbortSignal.timeout(4500)}),
   writeAvatar:cfg.musicArt===false?async()=>{}:avatarWriter(path.join(process.env.LOCALAPPDATA,'BigFatFish')),
   log:msg=>log(msg,'注意'),
   show:item=>{if(active&&!stopping)showInternal(item,item.paused?'已暂停':'正在播放')}
  })
  local=localMusic({player,emit,resolveSource:async id=>({...await sources.resolve(id),kbps:cfg.musicRate,volume:cfg.musicVolume}),notice:updates.notice,active:musicAvailable,timeout:55000,update(item,view){
   answers.music.setLocalQueue(view)
   if(!active||stopping)return
   const t=item?.selection?.track
   emit('playback',{state:item?(item.paused?'已暂停':'正在播放'):view.held?'已暂停 · 等待继续':mode==='live'&&!musicConnection?.ready?'音乐端重连中':'等待内置点歌',title:t?.title||'暂无播放',artist:t?.artists?.join(' / ')||'内置播放器',album:[t?.source,t?.album].filter(Boolean).join(' · '),artwork:item?.artwork,cover:coverUrl(t?.cover),label:item?.label,...view})
  },failed(item,error){emit('receipt',{key:item.key,state:'播放失败'});log('内置播放 · '+error,'注意')},recovering(item,error){emit('receipt',{key:item.key,state:'等待恢复'});log('内置播放 · '+error,'注意')},started(item){
   updates.start(item)
   songs.commit(item.cmd,item.selection,item.previous)
   songs.cancel()
   const song=songs.read()||item.selection
   song.awaiting=false
   answers.music.submit(item.uid,song,item.label,false,{internal:true})
   if(!item.previous&&!item.direct&&trackRef(String(item.id))?.provider==='netease')rules.confirmed({uid:item.uid,item:song,label:item.label})
   showInternal(item,'正在播放')
  },changed(item,state){
   if(state==='已停止')updates.reset()
   answers.music.localState(state)
   showInternal(item,state)
  }})
 }

 // Hold only the verified bot's messages until TS acknowledges the command.
 let pendingSends=0,early=[]
 async function sendTracked(command,commit){
  pendingSends++
  try{
   await ts.sendChannelMessage(client,command)
   commit()
  }finally{
   if(!--pendingSends){
    const events=early;early=[]
    for(const x of events)if(x.epoch===epoch&&x.bot===music&&active&&musicOnline&&!stopping&&client.channelID===target)receive(x.event)
   }
  }
 }
 let serial=0,revision=0,unknown=0
 const instance=Date.now().toString(36)
 const ticket=()=>instance+'-'+(++serial)
 tracker.listen(event=>{
  if(internal)return
  if(event.kind==='command')return emit('receipt',{key:event.key,state:event.state})
  if(event.kind==='view')return emit('playback',{text:event.text,...event.data,cover:coverUrl(event.data.cover)})
  if(event.kind==='unmatched')return log('歌姬反馈 · '+event.state+' · 无法唯一关联请求，未重试','点歌')
  if(event.kind==='state'&&event.state==='正在播放')rules.confirmed(event.entry)
  const meta=event.entry?.meta
  if(!meta)return
  if(event.kind==='state'){
   emit('receipt',{key:meta.key,state:event.state})
   log('歌姬回执 · '+event.state+' · 《'+event.entry.item.track.title+'》','点歌')
  }
  if(event.kind==='retry')retry(meta).catch(()=>log('备用录音发送失败，已停止重试','注意'))
 })
 // Maintenance is shared with the desktop context refresh below.
 async function retry(meta){
  const {job}=meta
  const ok=()=>mode==='live'&&meta.revision===revision&&meta.bot===music&&musicOnline&&current(job)&&!queue.isPaused()&&Date.now()-meta.start<60000
  const plan=await planRetry(meta,{ok,tracker,gate,ticket})
  if(!plan||!ok())return
  const {cmd,next}=plan,{key,attempt,request:r}=next
  const track=r.selection.track
  songs.cancel()
  await sendTracked(cmd,()=>{
   if(!ok())return
   emit('music',{...musicRecord(r,job,'已发至频道',cmd),key})
   songs.commit(cmd,r.selection)
   answers.music.submit(job.uid,songs.read(),meta.label,false,next)
   log('同曲备用录音 · '+attempt+'/2 · #'+track.id,'点歌')
  })
 }
 answers.clearSongs=()=>{panel.reset();rules.reset();revision++;songs.clear();options.clear()}
 const picker=['dry','live'].includes(mode)?createPicker({...cfg,aliases:gate.aliases},scoped('点歌')):null
 async function loadPlaylistById(id,name,valid){
  const hit=local?.cachedPlaylist(id)
  if(hit?.tracks?.length)return {id:String(id),name:name||hit.name||('歌单 #'+id),tracks:hit.tracks,source:'内存缓存'}
  if(internal&&mode==='live'&&local){
   try{
    const tracks=await local.fetchPlaylist(id,valid)
    if(tracks?.length)return {id:String(id),name:name||('歌单 #'+id),tracks,source:'内置歌单接口'}
   }catch(e){
    if(!valid())return null
    log('内置歌单读取未完成（'+e.message+'）· 尝试公开歌单接口','注意')
   }
  }
  const pub=await fetchPublicPlaylist(id)
  return {id:String(id),name:name||pub.name,tracks:pub.tracks,source:'公开歌单接口'}
 }
 async function resolvePlaylistForSong(ps,valid){
  if(ps.explicit&&ps.playlist?.id)return loadPlaylistById(ps.playlist.id,ps.playlist.name,valid)
  if(ps.aliasKey){
   const aliased=aliasPlaylistId(gate.aliases,ps.aliasKey)
   if(aliased)return loadPlaylistById(aliased.id,aliased.name,valid)
  }
  if(!ps.preferOwnerFirst){
   const activeList=local?.currentPlaylist()
   if(activeList?.tracks?.length)return {id:activeList.id,name:activeList.name||('当前歌单 #'+activeList.id),tracks:activeList.tracks,source:'当前播放歌单'}
   const recent=ps.recent||book.recentPlaylist()
   if(recent?.id)return loadPlaylistById(recent.id,recent.name,valid)
  }
  if(ps.ownerDefault?.id)return loadPlaylistById(ps.ownerDefault.id,ps.ownerDefault.name,valid)
  const defaultAlias=aliasPlaylistId(gate.aliases,'我的歌单')||aliasPlaylistId(gate.aliases,'默认歌单')
  if(defaultAlias)return loadPlaylistById(defaultAlias.id,defaultAlias.name,valid)
  const activeFallback=local?.currentPlaylist()
  if(activeFallback?.tracks?.length)return {id:activeFallback.id,name:activeFallback.name||('当前歌单 #'+activeFallback.id),tracks:activeFallback.tracks,source:'当前播放歌单'}
  const queued=local?.queueTracks?.()
  if(queued?.length)return {id:'',name:'当前播放队列',tracks:queued,source:'当前待播列表'}
  throw Error('当前没有已加载的歌单，请先播放一个歌单或在成员管理中绑定歌单')
 }
 const panel=musicPanel({
  availability:()=>({internal,active:active&&!stopping&&client.channelID===target,online:musicOnline,live:mode==='live',paused:queue.isPaused()}),
  clear(){picker?.clearCache?.();local?.clearPlaylistCache?.();tracker.clearBlocked()},
  async save(action,record,selection){
   const response=await rules.command(action,record.owner,{uid:record.owner,item:selection},'',true)
   return response.localAnswer
  },
  async send(cmd,selection,record,valid){
   if(pendingSends||Date.now()-(gate.global||0)<1250||Date.now()-(gate.repeat.get(cmd)||0)<(selection?8000:1200))throw Error('指令重复或正在发送，请稍后重试')
   if(!internal&&selection&&tracker.blocked(selection.track.id))throw Error('歌姬近期反馈该录音不可用')
   gate.global=Date.now();gate.repeat.set(cmd,gate.global)
   const key=ticket(),bot=music
   revision++;songs.cancel()
   if(internal){
    const result=await local.run(cmd,{cmd,key,uid:record?.owner||'@console',label:'本机',selection,preempt:cmd.startsWith('!w ')},()=>valid()&&active&&!stopping&&!queue.isPaused()&&client.channelID===target)
    if(selection){
     emit('music',{...musicRecord({selection},null,result.startsWith('已加入')?'已加入队列':'正在播放','内置 #'+selection.track.id),key})
     if(record?.pending)options.clear(record.owner)
    }
    return result
   }
   await sendTracked(cmd,()=>{
    if(!valid()||!active||stopping||bot!==music||client.channelID!==target)return
    const r={selection,basis:'音乐中心手动操作'}
    emit('music',{...musicRecord(r,null,'已发至频道',cmd),key})
    tracker.watch(cmd,{key})
    songs.commit(cmd,selection)
    if(selection&&record?.pending)options.clear(record.owner)
    if(selection)answers.music.submit('@console',songs.read(),'本机',false,{key})
    if(cmd==='!x'||cmd==='!s')answers.music.interrupt()
   })
  }
 })
 let contextKey=''
 function refreshContext(){
  if(!answers.music.changed())return
  const context=answers.music.overview(),key=JSON.stringify(context)
  if(key!==contextKey){contextKey=key;emit('song_context',{context})}
 }
 if(picker&&(ipc||mode==='live'))setInterval(()=>{
  if(!internal&&active&&mode==='live')tracker.tick()
  if(ipc)refreshContext()
 },1000).unref()
 manageMusic=data=>panel.run(data).then(text=>emit('music_result',{text}),e=>emit('music_result',{text:'操作未完成 · '+String(e.message).slice(0,90)}))
 const playChime=createChime(mode,cfg.chime!==false,log)
 const armed=new Map(),pending=new Map(),tails=new Map()
 let lastWarning=0,lastJob=0,minorIssues=0,lastSummary=Date.now()
 const segments=new Segments((uid,frames,part={})=>{
  if(part.partial&&(armed.get(uid)?.until>part.started||jobs.some(j=>j.uid===uid&&j.partial)))return
  if(jobs.length>=32){
   const i=jobs.findIndex((j,i)=>i>0&&j.partial)
   if(i<0||part.partial)return
   jobs.splice(i,1)
  }
  jobs.push({uid,frames,epoch,generation:pending.get(uid),time:Date.now(),...part});pump()
 },(uid,part)=>routeSegment(armed.get(uid),part)==='command')
 function pump(){
  while(!busy&&jobs.length){
   const j=jobs[0],a=armed.get(j.uid)
   const route=routeSegment(a,j)
   if(route==='skip'){jobs.shift();continue}
   busy=true;j.armed=a;j.command=route==='command'&&mode!=='probe'
   if(!j.partial||route==='wake')armed.delete(j.uid)
   worker.postMessage({frames:j.frames,command:j.command,level})
  }
 }
 function current(job){
  return !stopping&&active&&(musicOnline||qa||job.source==="text")&&job.epoch===epoch&&client.channelID===target&&[...peers.values()].some(p=>p.uid===job.uid)&&(job.signal||Date.now()-job.time<75000)&&pending.get(job.uid)===job.generation
 }
 const control=r=>Boolean(internal&&['clear','stop','reshuffle'].includes(r?.command))||/^!(?:x|s|stop|go|now|fm|mode .+)$/.test(r?.command||'')
 function notice(job,text){
  if(!current(job))return
  const line='【DeepSpeak】@'+job.display+' '+text
  if(mode==='live')Promise.resolve(ts.sendChannelMessage(client,line)).catch(()=>log('队列提示发送失败','注意'))
  else log('文字预览 · '+line)
 }
 const queue=scheduler({run:processSpeech,transcribe:(wav,signal)=>transcribe(cfg.key,wav,fetch,signal),valid:current,notice,log,
  fast:text=>control(route(stripWakePrefix(text,wakeWord),gate.aliases,qa)),parallel:cfg.serial?1:2,limit:cfg.limit||15,perUser:cfg.perUser||3,asr:cfg.serial?1:2,ttl:(cfg.waitSecs||180)*1000,timeout:(cfg.taskSecs||60)*1000})
 const readLog=scoped('代读')
 if(mode==='live'||mode==='dry'){
  reader=createReader({
   settings:cfg.reader,defaultVoice:'default',log:readLog,
   ready:uid=>active&&!stopping&&!queue.isPaused()&&client.channelID===target&&pending.has(uid)&&uid!==music&&uid!==ownMusicUID,
   busy:()=>queue.size()>0,
   synthesize:(voice,text,signal)=>speech(cfg,voice,text,signal,readLog,synthesize),
   play:async(pcm,signal,valid,gain)=>{
    if(mode==='live')return sendAnswer(pcm,signal,valid,(p,c)=>client.sendVoice(p,c),readLog,gain,70)
    preview(pcm,gain)
    try{await pause(pcm.length/48,signal)}finally{if(signal.aborted)emit("reader_stop")}
   },
   preview,save:(uid,voice)=>emit('reader_voice',{key:uid,text:voice})
  })
  function preview(pcm,gain){
   for(let i=0;i<pcm.length;i+=2)pcm.writeInt16LE(Math.round(pcm.readInt16LE(i)*gain),i)
   localSpeech(pcm,readLog,'reader_audio')
  }
  cfg.beforeAnswer=()=>reader.hold()
 }
 manageQueue=(action,id)=>{
  if(action==='pause'||action==='clear')reader?.drop()
  return queue.manage(action,id)
 }
 function submit(job,extra){
  const uid=job.uid,gen=job.generation
  const member=book.read(uid)
  const nick=[...peers.values()].find(p=>p.uid===uid)?.name
  const display=member?.name||String(nick||'').replace(/[^\p{L}\p{N}_-]/gu,'').slice(0,24)||'成员'+gen
  queue.submit({uid,epoch:job.epoch,time:Date.now(),generation:gen,label:member?.name||'成员'+gen,display,speaker:'成员'+gen,...extra})
 }
 async function processSpeech(job,text){
  if(!text||!current(job))return
  if(job.source==='voice')text=stripWakePrefix(text,wakeWord)
  if(!text)return
  if(!linkOf(text)&&job.source==='voice'&&mode==='dry'&&!/密码|密钥|验证码|记住|记一下|电话|身份证|\d{8}/.test(text))log('试运行转写 · '+text.replace(/[\p{C}]/gu,' ').slice(0,160))
  const fresh=()=>queue.alive(job)
  const allowed=job.source!=='text'||cfg.textMusic!==false
  if(!linkOf(text)&&job.source==='text'&&!allowed&&((/歌单/.test(text)&&/播放|放|点播|换|随机/.test(text))||control(route(text,gate.aliases,qa))))return notice(job,'文字点歌与控制已关闭。')
  const request=internal?queueRequest(text):{}
  if((request.command||request.when)&&!allowed)return notice(job,'文字点歌与控制已关闭。')
  if(request.text)text=request.text
  const sourceChoice=sourceRequest(text.replace(/^播放(?=(?:用|在|从))/,'').replace(/^大肥鱼[，,\s]*/,''))
  if(sourceChoice&&sourceChoice.provider!=='netease'&&!internal)return notice(job,'QQ 音乐与酷狗本地音源需要启用内置播放器。')
  const snapshot=songs.read()
  const ref=answers.music.resolve(job.uid,text)
  const previous=ref.info?ref.item:snapshot
  if(ref.info)log('音乐上下文 · '+ref.info.source+' · 《'+ref.info.title+'》')
  function commitSong(cmd,r,meta){
   if(meta&&!internal)tracker.watch(cmd,meta)
   songs.commit(cmd,r.selection,r.previous)
   const direct=cmd.match(/^!wn? https:\/\/music\.163\.com\/song\?id=([1-9]\d{0,14})$/)
   if(direct&&!r.selection)answers.music.submit(job.uid,{track:{id:direct[1],title:'网易云 #'+direct[1],artists:[]}},member?.name,mode==='dry',meta)
   if(r.selection)answers.music.submit(job.uid,songs.read(),member?.name,mode==='dry',meta)
   if(/^!(x|s|fm)$/.test(cmd))answers.music.interrupt()
  }
  const member=book.read(job.uid)
  const action=preferenceCommand(text)
  if(action&&!allowed)return notice(job,'文字点歌与控制已关闭。')
  const selected=action?await rules.command(action,job.uid,answers.music.own(job.uid),text,mode==='live'):allowed&&musicOnline?options.take(job.uid,text):null
  const special=request.command?{command:request.command}:sourceChoice?{query:sourceChoice.query,prefix:"w"}:selected||(linkOf(text)?null:await book.resolve(job.uid,text))
  if(!fresh())return
  if(special?.localAnswer){
   if(qa||job.source==="text")await answers.speak(text,fresh,{job,localAnswer:special.localAnswer,member,online:musicOnline,last:previous})
   else log('音乐 · '+special.localAnswer)
   return
  }
  const r=special||await answers.decide(text,gate.aliases,qa||job.source==="text",musicOnline&&allowed,previous,fresh,member,job,ref)
  if(r&&job.source==='text'&&cfg.textWeb===false)r.noWeb=true
  if(r?.query)r.lookupPreference=(goal,spoken)=>{
   const result=rules.lookup(job.uid,goal,spoken,r)
   if(result.rule&&tracker.blocked(result.rule.songId))delete result.rule
   return result
  }
  if(r?.query&&member?.preference)r.preference=member.preference
  if(!r||!fresh()||r.replay&&!ref.item&&songs.read()!==snapshot)return
  if(!allowed)return notice(job,'文字点歌与控制已关闭。')
  const key=ticket()
  const record=(status,cmd,err)=>{
   const data=musicRecord({...r,spoken:text},job,status,cmd,err)
   panel.remember(key,r,job,data)
   emit('music',{...data,key})
  }
  if(!control(r)){
   await job.enter('music')
   if(!fresh())return
  }
  if(mode==='dry'&&r.query)log('选曲输入 · '+r.query)
  if(r.command?.startsWith('!mode '))log('播放模式 · 已识别为'+r.command.slice(6),'点歌')
  if(!musicOnline){const reason=internal?'独立音乐客户端未连接':'超级歌姬离线';record('未发送','',reason);if(job.source==='text')notice(job,reason+'，未发送点歌指令。');return log(reason+' · 当前仅支持问答')}
  if(!r.query&&!r.command&&!r.playlistSong)return log(qa?'未识别出点歌或问题，可用“请问”开头':'未识别出点歌指令')
  if(r.playlistSong)r.loadPlaylist=resolvePlaylistForSong
  if(r.change){
   r.previous=previous
   if(!r.previous)return log('请先通过大肥鱼点一首网易云歌曲')
  }
  if(r.query||r.playlistSong){
   if(Date.now()-lastJob<4500)await pause(4500-(Date.now()-lastJob),job.signal)
   if(!fresh())return
   lastJob=Date.now()
  }
  let cmd
  const valid=()=>fresh()&&musicOnline&&(!r.change||songs.read()===snapshot)
  function selectLocal(provider){
   if(!internal||!r.query||r.playlistSong||r.change||r.replay)return false
   const track=sources.match(r.query,provider)
   if(!track)return false
   r.selection={goal:{title:track.title,artist:track.artists[0]},track,sourceStrict:!!sourceChoice}
   r.basis=track.source+' · 授权本地音源'
   cmd=songCommand(track.id,r.prefix==='wn')
   return true
  }
  try{
   if(sourceChoice&&sourceChoice.provider!=='netease'){
    if(!selectLocal(sourceChoice.provider))throw Error(sourceLabels[sourceChoice.provider]+' 暂无唯一匹配的授权本地歌曲，请导入音源清单并注明歌手')
   }else if(!sourceChoice&&['qq','kugou'].includes(sources.preference)&&selectLocal(sources.preference)){}
   else{
    try{cmd=await picker(r,valid)}
    catch(e){if(sourceChoice||sources.preference==='netease'||!valid()||!selectLocal('auto'))throw e}
    if(!cmd&&!r.pendingChoice&&!sourceChoice&&sources.preference!=='netease')selectLocal('auto')
   }
  }
  catch(e){
   if(!fresh())return
   record('选曲失败','',e.message);log('未发送 · '+e.message,'注意');if(sourceChoice)notice(job,e.message)
   if(r.playlistSong&&(qa||job.source==='text'))await answers.speak(text,fresh,{job,member,online:musicOnline,last:previous,localAnswer:e.message})
   if(r.review&&!r.onlyRemix&&(qa||job.source==='text'))await answers.speak(text,fresh,{job,member,online:musicOnline,last:previous,localAnswer:'这次没能核实到对应录音。可以再告诉我歌手或原文歌名吗？'})
   if(r.onlyRemix&&(qa||job.source==='text'))await answers.speak(text,fresh,{job,member,online:musicOnline,last:previous,localAnswer:'只找到混音版，没有替你播放。想听混音版的话，请再说一次歌名并注明混音版。'})
   return
  }
  if(!valid()||mode==='probe')return
  if(r.pendingChoice){
   options.save(job.uid,r.pendingChoice)
   record('等待本人确认')
   const question=r.pendingChoice.question
   log('选曲待确认 · '+question)
   if(qa||job.source==='text')await answers.speak(text,fresh,{job,localAnswer:question,member,online:musicOnline,last:previous})
   else notice(job,question)
   return
  }
  if(!cmd)return
  delete r.lookupPreference
  if(mode==='live'&&r.selection&&trackRef(String(r.selection.track.id))?.provider==='netease'&&!r.replay&&tracker.blocked(r.selection.track.id)){
   const alternative=backups(r).find(x=>!tracker.blocked(x.id))
   if(!alternative){record('未发送','','近期歌姬反馈此录音不可用');return log('近期无可用录音 · 已停止','注意')}
   r.selection={...r.selection,track:alternative}
   cmd=(r.prefix==='wn'?'!wn ':'!w ')+'https://music.163.com/song?id='+alternative.id
   log('已跳过近期不可用录音 · #'+alternative.id,'点歌')
  }
  if(!control(r)){
   const ms=Math.max((gate.global||0)+1250,(gate.last.get(job.uid)||0)+5050)-Date.now()
   if(ms>0)await pause(ms,job.signal)
   if(!valid())return
  }
  if(control(r)&&Date.now()-(gate.repeat.get(cmd)||0)<1200){record('未发送',cmd,'忽略重复控制');return log('忽略重复控制')}
  if(control(r))gate.repeat.set(cmd,Date.now())
  else if(!gate.permit(job.uid,cmd)){record('未发送',cmd,'忽略重复或过快的请求');return log('忽略重复或过快的请求')}
  if(mode==='dry'){record('试运行',cmd);book.commit(r);commitSong(cmd,r);return log('试运行 · '+cmd)}
  if(internal){
   const id=songId(cmd),list=playlistId(cmd),label=member?.name||job.label
   const targetText=id?'内置 #'+id:'内置控制'
   if(id||list)record(list?'正在加载歌单':'正在处理点歌',targetText)
   try{
    const delivery=id?queueDelivery(r.preempt&&!request.when?{when:'now'}:request,cmd):{}
    if(id)cmd=delivery.cmd
    const result=await local.run(cmd==='!stop'&&/停止播放|别放了/.test(text)?'stop':cmd,{cmd,key,uid:job.uid,label,selection:r.selection,previous:r.previous,replay:r.replay,preempt:delivery.preempt,tail:delivery.tail,playlist:r.playlist},valid)
    if(id||list){book.commit(r);if(list||result.startsWith('已加入'))emit('receipt',{key,state:list?'歌单已加载':'已加入队列'})}
    else record('已处理',targetText)
    log(result,'点歌')
    if(cmd==='!now')notice(job,result)
   }catch(e){
    const error=String(e.message).slice(0,100)
    if(id||list)emit('receipt',{key,state:'播放失败'})
    else record('未执行',targetText,error)
    log('内置播放 · '+error,'注意')
    if(fresh())notice(job,error)
   }
   return
  }
  try{
   songs.cancel()
   if(cmd!=='!now')revision++
   const meta={key,revision,bot:music,start:Date.now(),attempt:0,label:member?.name,
    job:{uid:job.uid,id:job.id,epoch:job.epoch,time:Date.now(),generation:job.generation,source:job.source,label:job.label},
    request:{...r,spoken:text},remaining:backups(r)}
   await sendTracked(cmd,()=>{
    record("已发至频道",cmd)
    if(!valid())return
    book.commit(r);commitSong(cmd,r,meta)
    })
    if(!fresh()||!musicOnline)return
 
    log('已发至频道 · '+cmd,'点歌')
    if(r.change){
     log('换版已请求插队 · 未确认播放顺序时请说“切歌”')
     try{await ts.sendChannelMessage(client,'!now')}catch{songs.cancel();log('未取得播放状态，请确认队列后切歌')}
    }
   }
   catch(e){record('发送失败',cmd,'检查频道文字权限');log('发送失败，请检查频道文字权限 · '+(e.code||e.name),'注意')}
  }
  if(mode!=='list'){
   if(mode!=='check'&&mode!=='probe'&&!cfg.key)throw Error('请在本机输入 DeepSeek API Key')
   if(['live','dry'].includes(mode)&&cfg.chat!==false)log('频道文字 · 响应 @DeepSpeak 或 @大肥鱼 加空格和问题')
   if(qa)log('频道共享记忆 · 最近 20 轮 · 30 分钟无问答后清空 · 每次仍需唤醒')
   log('加载本地唤醒模型 · 1.1.0 · 唤醒词「'+wakeWord+'」 · 15 秒指令窗口')
   worker=new Worker(new URL('./ds-worker.mjs',import.meta.url),{workerData:{wakeWord}})
   worker.on('error',fail)
   worker.on('exit',()=>{if(!stopping)fail(Error('语音模块已退出'))})
   await new Promise(resolve=>worker.once('message',resolve))
   if(mode==='check'){
    await new Promise((resolve,reject)=>{
     worker.once('message',m=>m.error?reject(Error('语音自检失败')):resolve())
     worker.postMessage({frames:Array.from({length:30},()=>Uint8Array.of(248,255,254))})
    })
    log('TS 模块和语音组件已加载。');return stop()
   }
   if(!target)throw Error('请选择频道')
   worker.on('message',m=>{
    const job=jobs.shift();busy=false;
    if(job&&current(job)&&m.levels)emit("meter",{levels:m.levels})
    if(job&&current(job)&&m.tooShort&&job.command)armed.set(job.uid,job.armed)
    if(job&&current(job)&&m.awake){
     if(mode!=='probe')armed.set(job.uid,{until:Date.now()+WINDOW_MS,segment:job.segment})
     state(mode==='probe'?'probe':'wake',(mode==='probe'?'本地检测 · 命中「'+wakeWord+'」':(job.command?'已再次唤醒':'已唤醒')+' · 15 秒内开始说指令')+(m.retry?'（本地复检）':''),job.generation)
     if(cfg.chime!==false&&!queue.voicing())reader?.hold(700)
     if(!queue.voicing())playChime(job.segment,()=>current(job)&&!queue.voicing(),(packet,codec)=>client.sendVoice(packet,codec))
    }else if(mode==='probe'&&job&&!job.partial&&current(job)){
     log('收到语音 · '+((m.ms||0)/1000).toFixed(2)+' 秒 · '+(m.db??'-')+' dBFS · '+(m.tooShort?'太短或无有效声音':m.db<-50?'音量偏低':'未命中唤醒词'))
    }
    pump()
    // Only count the completed utterance. Rolling wake checks overlap.
    if(job&&!job.partial&&current(job)&&m.packets){
     const now=Date.now()
     const tailOnly=isolatedTail(m)
     if(!tailOnly)tails.delete(job.uid)
     if(tailOnly){
      const state=tails.get(job.uid)??{}
      const note=tailReport(state,m)
      tails.set(job.uid,state)
      if(note&&(mode==='probe'||state.count===3||state.count%30===0))log(note)
     }else if(mode==='probe'){
      const note=packetNote(m,true)
      if(note)log(note)
     }else if(m.bad&&(m.bad>=3||m.bad/m.packets>=.10)){
      if(now-lastWarning>=8000){lastWarning=now;log(packetNote(m))}
     }else{
      minorIssues+=m.bad||0
      if(now-lastSummary>=60000){
       if(minorIssues>=3)log('音频汇总 · 累计 '+minorIssues+' 个包未能解码，已保留其余语音')
       minorIssues=0;lastSummary=now
      }
     }
    }
    if(m.error)log('音频解码或识别失败','注意')
    else if(mode!=='probe'&&job&&job.command&&m.wav&&current(job)&&Date.now()-job.time<15000){
     state('heard','指令已接收 · 正在转写',job.generation)
     submit(job,{source:'voice',wav:m.wav})
    }
  })
  log('唤醒灵敏度 · '+({standard:'标准',boost:'增强',high:'高灵敏'})[level])
  if(qa)log('语音问答 · '+voiceName(cfg)+(mode==='live'?' · 频道播报':' · 本机播放'))
  log('唤醒提示音 · '+(cfg.chime===false?'关闭':mode==='live'?'发送至当前频道':'仅本机播放'))
  log(mode==='probe'?'只测唤醒 · 不上传语音、不点歌':mode==='dry'?'试运行 · 仅本机预览，云端服务可能计费':'正式点歌 · 优先原唱，找不到时按红心数或热度选歌')
 }
 const home=path.join(process.env.LOCALAPPDATA,'BigFatFish')
 fs.mkdirSync(home,{recursive:true})
 const file=path.join(home,'bot.identity')
 const identity=fs.existsSync(file)?api.parseIdentity(fs.readFileSync(file,'utf8')):await api.generateIdentity(12,{signal:AbortSignal.timeout(20000)})
 if(!fs.existsSync(file))fs.writeFileSync(file,identity.export(),{flag:'wx',mode:0o600})
 client=new api.Client(identity,cfg.server,'DeepSpeak',{
  serverPassword:cfg.pass||undefined,
  reconnect:mode==='list'?undefined:{backoff:{initialDelayMs:3000,maxDelayMs:60000,factor:2,jitter:0.2,maxAttempts:0}},
  trace:{reconnectScheduled:({attempt,delayMs})=>{if(!stopping)log('TS 断线 · 第 '+attempt+' 次重连将在 '+Math.ceil(delayMs/1000)+' 秒后进行','注意')}}
 })
 musicConnection=musicLink({target,allowed:()=>mode==='live'&&active&&!stopping&&client.channelID===target,
  async create(signal){
   const musicFile=path.join(home,'music.identity')
   const mid=fs.existsSync(musicFile)?api.parseIdentity(fs.readFileSync(musicFile,'utf8')):await api.generateIdentity(12,{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
   signal.throwIfAborted()
   if(!fs.existsSync(musicFile))fs.writeFileSync(musicFile,mid.export(),{flag:'wx',mode:0o600})
   return new api.Client(mid,cfg.server,MUSIC_NAME,{serverPassword:cfg.pass||undefined})
  },async join(mc,signal){
   await mc.connect({signal:AbortSignal.any([signal,AbortSignal.timeout(25000)])})
   signal.throwIfAborted()
   if(mc.channelID!==target)await ts.moveClient(mc,mc.clientID,target,{password:cfg.cp||undefined,signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])})
   for(let i=0;i<30&&mc.channelID!==target;i++){signal.throwIfAborted();await new Promise(r=>setTimeout(r,100))}
  },onReady(){updates?.reset();refresh();local?.resume();log('独立音乐客户端已加入频道 · '+MUSIC_NAME+' · 问答与音乐同时发送','连接')},onLost(){
   if(local)local.suspend();else player.stop()
   refresh();if(!stopping)log('独立音乐客户端已断开或离开频道 · 退避重连','注意')
  }
 })
 connectMusic=()=>{musicWanted=true;return musicConnection.ensure()}
 const retryMusic=()=>musicConnection.retry()?.catch(()=>log('独立音乐客户端连接失败 · 请检查频道空位、密码与权限','注意'))
 const retryTimer=setInterval(()=>{if(mode==='live'&&active&&!stopping&&(internal||musicWanted))void retryMusic()},5000)
 retryTimer.unref()
 let mutedId=null,sequence=0
 function reset(){
  manualTicket++
  local?.stop();player.stop()
  if(active||musicConnection.connecting||musicConnection.ready)void musicConnection.detach()
  reader?.reset();queue.drop();book.reset();rosterTag="";packet('peers',{items:[]},'PEERS W10=')
  songs.clear();options.clear()
  panel.reset();picker?.clearCache?.();rules.reset();answers.reset()
  musicOnline=false
  mutedId=null;ownMusicUID='';ownMusicClientID=null;pending.clear();tails.clear();minorIssues=0;lastSummary=Date.now()
  active=false;epoch++;peers.clear();segments.clear();gate.wait.clear();armed.clear();jobs.splice(busy?1:0)
 }
 let status=''
 function refresh(){
  if(!active)return
  if(client.channelID!==target){reset();state('left','已离开目标频道，处理已停止。请重新连接。');return}
  const roster=new Map()
  for(const p of client.view.clientsIn(target)){
   const raw=p.raw||{}
   const uid=p.uniqueIdentifier||p.uniqueID||p.uniqueId||p.uid||raw.client_unique_identifier
   const id=Number(p.id??p.clientID??p.clientId??raw.clid)
   if(uid&&Number.isInteger(id))roster.set(id,{name:p.nickname??p.name??raw.client_nickname,uid:String(uid)})
  }
  for(const p of peers.values())if(![...roster.values()].some(x=>x.uid===p.uid)){emit('state',{state:'release',slot:pending.get(p.uid)});reader?.drop(p.uid);queue.drop(p.uid);options.clear(p.uid);segments.drop(p.uid);gate.wait.delete(p.uid);armed.delete(p.uid);pending.delete(p.uid);tails.delete(p.uid)}
  peers=roster
  for(const p of roster.values())if(!pending.has(p.uid))pending.set(p.uid,++sequence)
  const matches=[...peers.values()].filter(p=>p.name==='超级歌姬')
  if(!music&&matches.length===1)music=matches[0].uid
  const found=music&&[...peers.values()].some(p=>p.uid===music)
  if(!internal&&!found&&musicOnline){revision++;songs.clear();options.clear();answers.music.offline();music=''}
  if(!internal&&mode==='live')tracker.online(Boolean(found))
  musicOnline=internal?(mode==='dry'||musicConnection.ready):Boolean(found)
  const own=[...roster].find(([id])=>musicConnection.ready&&id===Number(musicConnection.client?.clientID))
  if(own&&(own[1].uid!==ownMusicUID||own[0]!==ownMusicClientID)){
   ownMusicUID=own[1].uid;ownMusicClientID=own[0]
   api.muteClients?.(client,[own[0]]).catch(()=>log('独立音乐接收静音未成功 · 仍按 UID 排除','注意'))
  }
  if(!own){ownMusicUID='';ownMusicClientID=null}
  const snapshot=JSON.stringify([...roster].filter(([id,p])=>id!==client.clientID&&p.uid!==music&&p.uid!==ownMusicUID&&p.name!==MUSIC_NAME&&p.name!=='超级歌姬'&&p.name!=='大肥鱼'&&p.name!=='DeepSpeak').map(([,p])=>({uid:p.uid,name:String(p.name||'')})))
  if(snapshot!==rosterTag){rosterTag=snapshot;packet('peers',{items:JSON.parse(snapshot)},'PEERS '+Buffer.from(snapshot).toString('base64'))}
  if(!found&&cfg.music?.trim())music=cfg.music.trim()
  const musicId=found?[...peers].find(([,p])=>p.uid===music)?.[0]:null
  if(musicId!=null&&musicId!==mutedId&&api.muteClients){
   mutedId=musicId
   api.muteClients(client,[musicId]).then(()=>log('已关闭大肥鱼自身的音乐接收 · 不影响频道听歌'),()=>log('未能单独静音，继续按 UID 排除音乐'))
  }
  if(!found)mutedId=null
  const next=internal?(musicOnline?'独立音乐客户端已就绪 · 等待「'+wakeWord+'」':'独立音乐客户端连接中 · 问答仍可用'):found?'已排除超级歌姬 · 等待「'+wakeWord+'」':qa?'仅问答 · 超级歌姬未在线或 UID 不匹配':'未匹配到音乐机器人，请核对昵称或 UID。已暂停语音处理。'
  if(status!==next)state(internal?'internal':found?'ready':qa?'qa':'paused',status=next)
 }
 let wakeAnnounced=false
 async function enter(signal){
  reset();status='';music=cfg.music?.trim()||''
  if(client.channelID!==target)await ts.moveClient(client,client.clientID,target,{password:cfg.cp||undefined})
  for(let i=0;i<30&&!signal.aborted&&client.channelID!==target;i++)await new Promise(r=>setTimeout(r,100))
  if(signal.aborted)return
  if(client.channelID!==target)throw Error('进入频道失败')
  state('joined','已加入频道 #'+target);active=true;refresh()
  if(mode==='live'&&cfg.wakeNotice===true&&!wakeAnnounced){
   wakeAnnounced=true
   const hint='DeepSpeak 已就绪。语音唤醒词：「'+wakeWord+'」。先说唤醒词，'+(cfg.chime===false?'唤醒后':'听到提示音后')+' 15 秒内开始说指令。'+(cfg.chat===false?'':' 也可发送 @DeepSpeak 加空格和问题。')
   Promise.resolve().then(()=>{if(!signal.aborted&&active&&!stopping&&client.channelID===target)return ts.sendChannelMessage(client,hint)}).catch(()=>log('未能发送频道唤醒提示，请检查文字权限','注意'))
  }
  if(mode==='live'&&(internal||musicWanted))void retryMusic()
  if(internal)emit('playback',{state:'等待内置点歌',title:'暂无播放',artist:'内置播放器',...local.snapshot()})
 }
 const canRetry=e=>!(e instanceof TypeError)&&api.defaultClientShouldRetry(e)&&
  ![ts.ErrorCode.ChannelInvalidID,ts.ErrorCode.ChannelIsPrivateChannel,ts.ErrorCode.PermissionsInsufficientGroupPower].includes(e.code)
 const report=stage=>(n,sec,e)=>state('disconnected','TS '+stage+'失败 · '+(e.code||e.name)+' · '+sec+' 秒后第 '+n+' 次重试')
 log('连接 '+cfg.server+' …')
 await retryTS(signal=>client.connect({signal:AbortSignal.any([signal,AbortSignal.timeout(25000)])}),
  {signal:shutdown.signal,canRetry:e=>mode!=='list'&&canRetry(e),report:report('连接')})
 if(stopping)return
 if(mode==='list'){
  const walk=(parent,depth=0)=>{
   for(const ch of (parent===undefined?client.view.children():client.view.children(parent))){
    const item=ch.id+' '+String(ch.name).replace(/[\r\n]/g,' ');packet('channel',{item},'CHANNEL '+item)
    if(depth<40)walk(ch.id,depth+1)
   }
  }
  walk(undefined);log('已读取频道，正在断开。');return stop()
 }
 const join=channelRecovery({client,signal:shutdown.signal,enter,canRetry,report:report('进入频道'),fail,
  reset:()=>{reset();state('disconnected','TS 已断开，等待恢复…')}})
 client.on('viewChanged',refresh)
 client.on('textMessage',event=>{
  if(!active||!['live','dry'].includes(mode)||client.channelID!==target||stopping)return
  const sender=channelSender(event,peers,client.clientID,[music,ownMusicUID])
  if(sender&&peers.get(event.invokerID)?.name!==MUSIC_NAME&&reader?.receive(sender,event.message))return
  if(cfg.chat!==false){
   if(String(event.invokerUID)===ownMusicUID||peers.get(event.invokerID)?.name===MUSIC_NAME)return
   const msg=mention(event,peers,client.clientID,music)
   if(msg){
    submit({uid:msg.uid,epoch,generation:pending.get(msg.uid)},{source:'text',text:msg.text})
    return
   }
  }
  if(internal||!active||mode!=='live'||!musicOnline||client.channelID!==target||stopping)return
  if(String(event.invokerUID)!==music&&event.targetMode===2&&event.invokerID!==client.clientID&&/^!/.test(event.message)){revision++;songs.cancel()}
  if(event.targetMode!==2||String(event.invokerUID)!==music)return
  if(pendingSends){if(early.length<20)early.push({event,epoch,bot:music});return}
  receive(event)
 })
 function receive(event){
  const rows=answers.music.feedback(event,music)
  for(const row of rows){
   if(row.kind==='playing'&&row.title&&!row.entry)log('歌姬回执 · 正在播放《'+row.title+'》'+(row.artists?.length?' · '+row.artists.join(' / '):''),'点歌')
   if(row.kind==='loaded')log('歌姬回执 · 歌单已加载 '+row.value+' 首','点歌')
   if(row.kind==='mode')log('歌姬回执 · '+row.value,'点歌')
  }
  if(!rows.length&&event.targetMode===2&&String(event.invokerUID)===music&&unknown++<10){
   const sample=String(event.message).slice(0,180).replace(/https?:\/\/\S+/gi,'[链接]').replace(/《[^》]*》/g,'[歌名]').replace(/[^播放歌曲当前下一首入队列表成功失败暂停模式已加入正在无法版权恢复随机顺序循环满重复添加音源VIP：:，。！【】\s]/gu,'·').replace(/·+/g,'…')
   log('未识别歌姬回执 · '+sample,'点歌')
  }
  if(!songs.confirm(event,music)||queue.isPaused())return
  revision++
  ts.sendChannelMessage(client,'!x').then(()=>log('已核对当前歌曲和下一首 · 已请求切换版本'),()=>log('自动切换失败，请手动切歌'))
 }
 client.on('voiceData',v=>{
   if(!active||queue.isPaused()||(!musicOnline&&!qa)||![4,5].includes(v.codec)&&v.data.length)return
   const peer=peers.get(v.clientID)
   if(peer?.name===MUSIC_NAME||peer?.uid===ownMusicUID||(musicConnection.ready&&v.clientID===musicConnection.client?.clientID))return
   if(eligible(v,client.clientID,peer,music,client.channelID,target,qa||internal))segments.feed(peer.uid,v)
 })
 await join()
}



