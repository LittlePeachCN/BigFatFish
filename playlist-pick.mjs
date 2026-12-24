import {taskSignal,inFlight} from './services.mjs'
import {sameSound} from './phonetic.mjs'
import {closeSpelling} from './correction.mjs'

const ID=/^[1-9]\d{0,14}$/
const music='https://music.163.com'
const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\p{S}\s]/gu,'')
const tidy=s=>typeof s==='string'?s.replace(/[\p{C}]/gu,' ').trim().slice(0,160):''

function baseTitle(value){
 let title=String(value??'').normalize('NFKC').trim()
 for(let i=0;i<4;i++){
  const m=title.match(/^(.+?)\s*[\[(（【]((?:feat(?:uring)?\.?|ft\.?|from|original (?:score|soundtrack)|OST)(?:\s+[^()[\]（）【】]+)?)[\])）】]$/i)
  if(!m)break
  title=m[1].trim()
 }
 return title
}

export function aliasPlaylistId(aliases,name){
 if(!aliases||typeof aliases!=='object')return null
 const key=String(name??'').replace(/歌单$/,'')
 for(const candidate of [name,key,key+'歌单']){
  if(!candidate||!Object.hasOwn(aliases,candidate))continue
  const line=aliases[candidate]
  const m=typeof line==='string'&&/^!gd https:\/\/(?:[a-z0-9-]+\.)*music\.163\.com\/playlist\?id=([1-9]\d{0,14})(?:[&#/?]|$)/i.exec(line.trim())
  if(m)return {id:m[1],name:candidate}
 }
 return null
}

function normalizeSong(x){
 const id=String(x?.id??'')
 const title=tidy(x?.name??x?.title)
 if(!ID.test(id)||!title||x?.status===-1)return null
 const rawArtists=x?.artists??x?.ar??[]
 const artists=Array.isArray(rawArtists)?rawArtists.map(a=>tidy(typeof a==='string'?a:a?.name)).filter(Boolean).slice(0,8):[]
 const album=tidy(typeof x?.album==='string'?x.album:(x?.album??x?.al)?.name)
 return {id,title,artists,album,...(x?.al?.picUrl||x?.album?.picUrl?{cover:x.al?.picUrl||x.album.picUrl}:{})}
}

const publicCache=new Map()
export function clearPublicPlaylistCache(){publicCache.clear()}

export async function fetchPublicPlaylist(id,fetchImpl=fetch,clock=Date.now){
 const target=String(id??'')
 if(!ID.test(target))throw Error('歌单 ID 无效')
 const cached=publicCache.get(target)
 if(cached&&clock()-cached.time<600000)return {id:target,name:cached.name,tracks:cached.tracks}
 return inFlight('public-playlist:'+target,async()=>{
  const headers={Referer:music+'/',Accept:'application/json'}
  let res
  try{
   res=await fetchImpl(music+'/api/playlist/detail?id='+target,{headers,redirect:'error',signal:taskSignal(AbortSignal.timeout(6500))})
  }catch(e){throw Error('读取歌单'+(e?.name==='TimeoutError'?'超时':'连接失败'))}
  if(!res.ok)throw Error('读取歌单 HTTP '+res.status)
  let data
  try{data=await res.json()}catch{throw Error('歌单返回格式异常')}
  const list=data?.playlist??data?.result
  if(Number(data?.code)!==200||String(list?.id)!==target)throw Error('歌单不可访问，请检查是否公开或已登录网易云组件')
  const byId=new Map()
  for(const item of list.tracks||[]){
   const track=normalizeSong(item)
   if(track)byId.set(track.id,track)
  }
  const allIds=Array.isArray(list.trackIds)?list.trackIds.map(x=>String(x?.id??'')).filter(x=>ID.test(x)).slice(0,500):[]
  const missing=allIds.filter(x=>!byId.has(x))
  for(let i=0;i<missing.length;i+=200){
   const batch=missing.slice(i,i+200)
   try{
    const detailRes=await fetchImpl(music+'/api/song/detail?ids='+encodeURIComponent('['+batch.join(',')+']'),{headers,redirect:'error',signal:taskSignal(AbortSignal.timeout(4500))})
    if(!detailRes.ok)continue
    const detailData=await detailRes.json()
    if(Number(detailData?.code)===200&&Array.isArray(detailData.songs)){
     for(const item of detailData.songs){
      const track=normalizeSong(item)
      if(track)byId.set(track.id,track)
     }
    }
   }catch{/* Keep already resolved tracks if supplemental batch fails */}
  }
  const ordered=allIds.length?allIds.map(x=>byId.get(x)).filter(Boolean):[...byId.values()].slice(0,500)
  if(!ordered.length)throw Error('歌单中没有可播放的歌曲')
  const name=tidy(list.name)||('歌单 #'+target)
  if(publicCache.size>=24)publicCache.delete(publicCache.keys().next().value)
  publicCache.set(target,{time:clock(),name,tracks:ordered})
  return {id:target,name,tracks:ordered}
 })
}

export const playlistMatchPrompt=
 '你是歌单选曲比对助手。必须在给定的 tracks 歌单列表内挑选最匹配用户点歌要求的一首歌。'+
 'tracks 每项格式为 [序号, 曲名, 歌手, 专辑(可选)]。'+
 '比对规则：1. 结合 query 和 spoken 原始语音转写，自动纠正语音同音字、近音字、漏字或错别字；'+
 '2. 支持中文译名、日文/英文原名、罗马音、副标题及动漫/游戏/影视 OST 作品名跨语言匹配（例如用户说中文译名或作品名，匹配歌单中对应的原名曲目）；'+
 '3. 若用户按歌手、作品或特征点歌而歌单中有多首符合，直接选其中最贴切的一首，不要追问；'+
 '4. 严格限定在 tracks 序号范围内返回 JSON {"index":整数序号,"reason":"简短命中依据"}；若歌单中确实没有任何相关歌曲，必须返回 {"index":-1,"reason":"歌单中无匹配曲目"}。严禁选择无关歌曲，严禁输出链接或命令。'

export function localMatchTrack(query,tracks,strictOnly=false){
 const raw=String(query??'').normalize('NFKC').trim()
 const q=norm(raw)
 if(!q||!Array.isArray(tracks)||!tracks.length)return null
 const split=raw.match(/^([\u4e00-\u9fffA-Za-z0-9\s.'-]{2,24}?)(?:的|唱的|演唱的|\s+)《?(.+?)》?$/u)
 const wantedArtist=split?norm(split[1]):''
 const wantedTitle=split?norm(baseTitle(split[2])):''
 const partsOf=title=>[norm(baseTitle(title)),...baseTitle(title).split(/[~〜～／/()-]/u).map(norm)].filter(Boolean)

 if(wantedArtist&&wantedTitle){
  const i=tracks.findIndex(t=>partsOf(t.title).includes(wantedTitle)&&(t.artists||[]).some(a=>norm(a).includes(wantedArtist)||wantedArtist.includes(norm(a))))
  if(i>=0)return {index:i,track:tracks[i],reason:'歌手与曲名精确匹配'}
 }
 const exact=tracks.findIndex(t=>partsOf(t.title).includes(q))
 if(exact>=0)return {index:exact,track:tracks[exact],reason:'曲名精确匹配'}
 if(strictOnly)return null

 if(q.length>=2){
  const byArtistAndPhonetic=wantedArtist&&wantedTitle?tracks.findIndex(t=>(t.artists||[]).some(a=>norm(a)===wantedArtist||sameSound(norm(a),wantedArtist))&&partsOf(t.title).some(p=>sameSound(p,wantedTitle)||closeSpelling(p,wantedTitle))):-1
  if(byArtistAndPhonetic>=0)return {index:byArtistAndPhonetic,track:tracks[byArtistAndPhonetic],reason:'歌手与曲名读音匹配'}
  const phonetic=tracks.findIndex(t=>partsOf(t.title).some(p=>p.length>=2&&(sameSound(p,q)||closeSpelling(p,q))))
  if(phonetic>=0)return {index:phonetic,track:tracks[phonetic],reason:'曲名读音相近匹配'}
  const artistHit=tracks.findIndex(t=>(t.artists||[]).some(a=>norm(a)===q))
  if(artistHit>=0)return {index:artistHit,track:tracks[artistHit],reason:'歌手匹配'}
 }
 return null
}

export async function pickTrackFromPlaylist({key,ds,query,spoken,tracks,listName='',log=()=>{},valid=()=>true}){
 if(!Array.isArray(tracks)||!tracks.length)throw Error('歌单中没有可播放的歌曲')
 const targetQuery=tidy(query)
 if(!targetQuery)throw Error('请说出想听歌单里的哪首歌')
 const slice=tracks.slice(0,500)
 const catalog=slice.map((t,i)=>{
  const entry=[i,String(t.title||'').slice(0,80),(t.artists||[]).slice(0,3).join('/').slice(0,48)]
  if(t.album&&norm(t.album)!==norm(t.title))entry.push(String(t.album).slice(0,48))
  return entry
 })
 let reply
 try{
  reply=await ds(key,playlistMatchPrompt,{query:targetQuery,spoken:tidy(spoken||targetQuery),playlist:tidy(listName)||undefined,tracks:catalog})
 }catch(e){
  if(!valid())return null
  const fallback=localMatchTrack(targetQuery,slice,false)
  if(fallback){
   log('DeepSeek 暂不可用 · 本地比对命中《'+fallback.track.title+'》')
   return {track:fallback.track,index:fallback.index,basis:'歌单本地比对 · '+fallback.reason}
  }
  throw e
 }
 if(!valid())return null
 if(Number.isInteger(reply?.index)&&reply.index>=0&&reply.index<slice.length){
  const track=slice[reply.index]
  const reason=tidy(reply.reason||'').replace(/[!！<>|[\]]/g,'').slice(0,60)
  return {track,index:reply.index,basis:'歌单内 DS 比对'+(reason?' · '+reason:'')}
 }
 if(reply?.index===-1){
  const exact=localMatchTrack(targetQuery,slice,true)
  if(exact)return {track:exact.track,index:exact.index,basis:'歌单内曲名核对 · '+exact.reason}
  throw Error((listName?'歌单《'+tidy(listName).slice(0,24)+'》':'当前歌单')+'中没有找到与“'+targetQuery.slice(0,24)+'”匹配的歌曲')
 }
 const fallback=localMatchTrack(targetQuery,slice,false)
 if(fallback)return {track:fallback.track,index:fallback.index,basis:'歌单本地比对 · '+fallback.reason}
 throw Error('DeepSeek 歌单比对未返回有效结果')
}
