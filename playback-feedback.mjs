import {coverUrl} from './music-panel.mjs'
import {readFile,writeFile,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const clean=x=>String(x??'').replace(/[\p{C}\[\]]/gu,' ').trim().slice(0,80)
const cache=new Map()
async function bytes(url,signal,max){
 const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(4000)]),redirect:'error',headers:{Referer:'https://music.163.com/'}})
 if(!r.ok||Number(r.headers.get('content-length'))>max){await r.body?.cancel();throw Error('response')}
 let n=0
 const parts=[]
 for await(const b of r.body){if((n+=b.length)>max)throw Error('size');parts.push(b)}
 return Buffer.concat(parts)
}
export async function artwork(track,signal){
 let url=coverUrl(track.cover)
 const id=String(track.id)
 if(!url&&/^[1-9]\d{0,14}$/.test(id)){
  const raw=await bytes('https://music.163.com/api/song/detail?ids=%5B'+id+'%5D',signal,512000)
  const song=JSON.parse(raw).songs?.find(s=>String(s.id)===id)
  const album=song?.al||song?.album
  url=coverUrl(album?.picUrl)
  if(!track.album&&album?.name)track.album=clean(album.name)
  if(track.title==='网易云 #'+id&&song?.name)track.title=clean(song.name)
  if(!track.artists?.length&&song)track.artists=(song.artists||song.ar||[]).map(a=>clean(a.name))
 }
 if(!url)return null
 if(cache.has(url))return cache.get(url)
 for(const size of [240,128,80]){
  try{
   const img=await bytes(url.replace('240y240',size+'y'+size),signal,256000)
   if(img.length>30000||img.length<16||!(img.readUInt16BE()===0xffd8||img.readUInt32BE()===0x89504e47))continue
   if(cache.size>=32)cache.delete(cache.keys().next().value)
   cache.set(url,img)
   return img
  }catch{if(signal.aborted||size===80)break}
 }
 return null
}

// Keep the pre-existing avatar across reconnects and interrupted shutdowns.
export function avatarWriter(home,api){
 return async(mc,image,valid)=>{
  const useS3=mc.serverCapabilities.extensions.includes('s3')
  const classic=useS3?null:api??await import('@honeybbq/teamspeak/file/classic')
  const s3=useS3?api??await import('@honeybbq/teamspeak/file/s3'):null
  const [get,put,remove]=useS3?[s3.downloadS3Avatar,s3.uploadS3Avatar,s3.removeS3Avatar]:
   [classic.downloadAvatar,classic.uploadAvatar,classic.removeAvatar]
  const options=()=>({signal:AbortSignal.timeout(6000),timeoutMs:5500,maxSize:512000})
  const file=join(home,'music-avatar-'+createHash('sha256').update(mc.serverCapabilities.serverUID+'|'+String(mc.uid)).digest('hex')+'.bak')
  let original
  try{original=await readFile(file)}catch(e){
   if(e.code!=='ENOENT')throw e
   if(!image)return
   original=await get(mc,mc.uid,options())||Buffer.alloc(0)
   if(!valid())return
   await writeFile(file,original,{flag:'wx',mode:0o600})
  }
  if(!valid())return
  if(image)return put(mc,image,options())
  if(original.length)await put(mc,original,options())
  else await remove(mc,options())
  await unlink(file)
 }
}

export function feedback({getMusic,send,show,writeAvatar,load=artwork,log,enabled=()=>true}){
 let current,controller,generation=0,chat=Promise.resolve(),uploads=Promise.resolve(),timer,last,volumeTimer
 function notice(text){
  const mc=getMusic()
  if(!mc||!enabled())return
  chat=chat.then(()=>{if(mc===getMusic())return send('【DeepSpeak·音乐】'+clean(text))})
   .catch(()=>log('频道通知失败，请检查文字权限'))
 }
 function avatar(image,g){
  const mc=getMusic()
  if(!mc)return
  const valid=()=>g===generation&&mc===getMusic()
  uploads=uploads.then(async()=>{
   if(!valid()||image&&last?.mc===mc&&last.image===image)return
   last=null
   await writeAvatar(mc,image,valid)
   if(valid())last={mc,image}
  }).catch(()=>log('音乐头像同步失败，请检查头像权限、大小和文件传输'))
 }
 function reset(){
  clearTimeout(timer);controller?.abort();current=null
  const g=++generation
  timer=setTimeout(()=>avatar(null,g),2500)
  timer.unref?.()
 }
 function start(item){
  if(current===item)return
  reset();clearTimeout(timer)
  current=item
  const g=generation,t={...item.selection.track}
  controller=new AbortController()
  const announce=()=>notice('正在播放 《'+clean(t.title)+'》'+(t.artists?.length?' · '+t.artists.map(clean).join(' / '):'')+(t.album?' · 专辑《'+clean(t.album)+'》':''))
  const manual=t.title==='网易云 #'+item.id
  if(!manual)announce()
  const signal=controller.signal
  Promise.resolve().then(()=>load(t,signal)).catch(()=>null).then(image=>{
   if(g!==generation)return
   item.selection={...item.selection,track:t}
   if(manual)announce()
   if(image)Object.defineProperty(item,'artwork',{value:image.toString('base64'),configurable:true})
   else log('未取得专辑封面，使用默认图')
   avatar(image,g)
   show(item)
  }).catch(()=>log('封面显示失败'))
 }
 function volume(n){
  clearTimeout(volumeTimer)
  if(current&&Number.isInteger(n)&&n>=0&&n<=100){
   const g=generation
   volumeTimer=setTimeout(()=>{if(g===generation)notice('音量已调整至 '+n+'%')},750)
  }
 }
 async function close(){
  reset();clearTimeout(timer);clearTimeout(volumeTimer)
  avatar(null,generation)
  await uploads
 }
 return {notice,start,reset,close,volume,flush:()=>Promise.all([chat,uploads])}
}
