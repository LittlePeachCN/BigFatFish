import {randomUUID} from 'node:crypto'
import {requestedEdition,versionOf} from './catalog.mjs'
const norm=s=>String(s||'').normalize('NFKC').replace(/[\s《》「」]/gu,'').toLowerCase()
const safe=s=>typeof s==='string'&&s.length<=140&&!/[\p{C}<>]|https?:|密码|密钥|验证码/iu.test(s)
const id=s=>/^[1-9]\d{0,14}$/.test(s)
export function preferenceCommand(text){
 const q=text.replace(/[\s，。！!、,]/g,'').replace(/^大肥鱼/,'').replace(/^(?:请|帮我|请帮我)/,'').replace(/吧$/,'')
 if(/^(?:以后|下次)(?:我点|点)?(?:这首歌?|这首曲子)?(?:都|就|都给我|都要)?(?:放|播|播放|用)(?:这|这个|刚才这个)(?:版本|版|原版)$/.test(q)||/^记住(?:这首歌的|这个|这首|刚才这个)(?:版本|原版|录音)$/.test(q))return /原版/.test(q)?'original':'pin'
 if(/^(?:以后|下次)(?:这首歌?)?(?:不要|别|不要再|别再)(?:放|播放|播|用)(?:刚才|刚刚)?(?:这个|那个|这首|这个歌的|这|那)(?:版本|版|翻唱版?|混音版?|现场版?)$/.test(q))return 'avoid'
 const named=q.match(/^(取消|清除|查看|查询)《([^《》]{1,80})》的?版本偏好$/)
 if(named)return /查看|查询/.test(named[1])?'show':'clear'
 if(/^(?:取消|清除|删除|忘掉)(?:这首歌?的?)?版本偏好$/.test(q))return 'clear'
 if(/^(?:查看|查询)(?:这首歌?的?)?版本偏好$/.test(q))return 'show'
 if(/^(?:重新搜索|重新搜一下|重新搜|重新选曲)(?:这首歌?|刚才那首歌?)?$/.test(q))return 'fresh'
}
function record(owner,item){
 const t=item?.track,g=item?.goal
 if(!id(t?.id)||!t.title||!t.artists?.[0])return
 const r={owner,songId:String(t.id),title:t.title,artist:t.artists.join(' / '),album:t.album||'',song:g?.title||t.title,work:g?.source||'',avoid:false}
 if([r.song,r.title,r.artist,r.album,r.work].every(safe))return r
}
export function preferenceBridge(input,emit,cfg){
 const pending=new Map()
 input.on('line',line=>{
  if(!line.startsWith('{'))return
  try{
   const a=JSON.parse(line)
   if(a.v!==1||a.type!=='song_sync')return
   if(Array.isArray(a.items))cfg.songPrefs=a.items
   pending.get(a.key)?.(a.ok===true)
  }catch{}
 })
 return (rule,action)=>new Promise(resolve=>{
  const key=randomUUID(),timer=setTimeout(()=>done(false),5000)
  function done(ok){clearTimeout(timer);pending.delete(key);resolve(ok)}
  pending.set(key,done)
  emit('song_edit',{key,rule,action})
 })
}
export function songPrefs(cfg,clock=Date.now){
 let history=[]
 function confirmed(entry){
  const r=record(entry?.uid,entry?.item)
  if(!r||!entry.uid||versionOf(entry.item.track)!=='未标注改编'||entry.item.preference||entry.meta?.request?.change)return
  history=[{...r,time:clock()},...history.filter(x=>x.owner!==r.owner||x.songId!==r.songId)].slice(0,80)
 }
 function lookup(uid,goal,spoken,request={}){
  const denied=new Set()
  if(!uid||!goal?.title)return {denied}
  const title=norm(goal.title),artist=norm(goal.artist),source=norm(goal.source)
  const match=r=>id(r.songId)&&[r.song,r.title].some(x=>norm(x)===title)&&(!source||source===norm(r.work))&&
    (!artist||!norm(spoken).includes(artist)||r.artist.split(' / ').some(x=>norm(x)===artist))
  const rows=(cfg.songPrefs||[]).filter(r=>r.owner===uid||r.owner==='*')
  for(const r of rows)if(r.avoid&&r.owner===uid)denied.add(r.songId)
  if(request.topic||request.fresh||/随便|随机|推荐|重新搜/.test(spoken))return {denied}
  const explicit=requestedEdition(spoken)||/翻唱|现场|原曲|录音室|伴奏|纯音乐|混音|最火|热门|热度|播放量|红心|最多人听|live版|remix/i.test(spoken)
  if(explicit)return {denied}
  const allowed=r=>!r.avoid&&!denied.has(r.songId)&&match(r)
  const own=rows.filter(x=>x.owner===uid&&allowed(x)),shared=rows.filter(x=>x.owner==='*'&&allowed(x))
  const past=history.filter(x=>x.owner===uid&&clock()-x.time<1800000&&allowed(x))
  for(const [list,basis] of [[own,'个人版本偏好'],[shared,'频道默认版本'],[past,'本人近期确认播放']]){
   if(list.length>1&&new Set(list.map(x=>norm(x.artist))).size>1)return {denied}
   if(list.length)return {denied,rule:list[0],basis}
  }
  return {denied}
 }
 async function command(action,uid,entry,text,live){
  let r=record(uid,entry?.item)
  const reply=localAnswer=>({localAnswer})
  const named=text.match(/《([^《》]{1,80})》/)?.[1]
  if(named&&['clear','show'].includes(action)){
   const hits=(cfg.songPrefs||[]).filter(x=>x.owner===uid&&norm(x.song)===norm(named))
   if(!hits.length)return reply('这首歌没有个人版本偏好。')
   if(new Set(hits.map(x=>norm(x.work))).size>1)return reply('有多条不同出处的同名歌曲，请在版本偏好中选择。')
   r={...hits[0]}
  }
  if(!r||!named&&entry?.uid!==uid)return reply('没有能核对的本人点歌记录，请先点一首歌。')
  const label=r.artist+'的《'+r.title+'》'
  if(action==='fresh')return {query:r.work?'播放《'+r.work+'》的《'+r.song+'》':'播放《'+r.song+'》',prefix:'w',fresh:true}
  if(action==='show'){
   const list=(cfg.songPrefs||[]).filter(x=>x.owner===uid&&norm(x.song)===norm(r.song)&&norm(x.work)===norm(r.work))
   const pin=list.find(x=>!x.avoid)
   return reply(list.length?(pin?'优先播放'+pin.artist+'的《'+pin.title+'》。':'')+'已排除 '+list.filter(x=>x.avoid).length+' 个版本。':'这首歌没有个人版本偏好。')
  }
  if(!live||!cfg.saveSong)return reply('试运行不保存或修改版本偏好。')
  if(action==='original'&&versionOf(entry.item.track)!=='未标注改编')return reply('这条录音带有改编标记，未把它保存为原版。')
  if(action==='avoid'&&/翻唱|混音|现场/.test(text)&&!text.includes(versionOf(entry.item.track)))return reply('最近一次点播与描述的版本不符，未排除。')
  if(action!=='clear'&&action!=='avoid'&&entry?.phase==='failed')return reply('这条录音播放失败，未保存。')
  r.avoid=action==='avoid'
  const ok=await cfg.saveSong(r,action==='clear'?'clear':'set')
  if(!ok)return reply('未能确认保存，请检查音乐中心的版本偏好。')
  history=history.filter(x=>x.owner!==uid||norm(x.song)!==norm(r.song))
  return reply(action==='clear'?'已清除《'+r.song+'》的个人版本偏好。':r.avoid?'以后为你点歌时会排除'+label+'这条录音。':'已记住，以后你点这首歌优先放'+label+'。')
 }
 return {confirmed,command,lookup,reset(){history=[]}}
}
