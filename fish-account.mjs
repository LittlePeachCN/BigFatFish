import {prepareKey,resolveSong,reason} from './fish-source.mjs'
import {mkdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createInterface} from 'node:readline'
import {setTimeout as sleep} from 'node:timers/promises'
import {name} from './tsbot-install.mjs'

export function loadApi(root){
 const require=createRequire(join(root,'runtime','ncm-api','package.json'))
 const pkg='@mf-creations/neteasecloudmusicapi'
 const api=require(pkg)
 return {...api,prepare:()=>prepareKey(require(pkg+'/util/xeapiKey.js').getXeapiPublicKey)}
}
export function session(cookies){
 const fields=new Map()
 for(const c of cookies||[]){
   const pair=c.split(';')[0].trim()
   if(/^(MUSIC_U|__csrf|MUSIC_R_T|NMTID)=[^\s;]+$/.test(pair))fields.set(pair.split('=')[0],pair)
 }
 return fields.has('MUSIC_U')?[...fields.values()].join('; '):''
}
export async function profile(api,cookie){
 const account=(await api.login_status({cookie})).body?.data
 const p=account?.profile
 if(!p?.userId||Number(p.userId)<=0)return {message:'未能确认登录状态，请刷新或重新扫码。'}
 const vip=p.vipType
 let plan=vip===0?'普通账号':vip===11?'黑胶 VIP':vip>0?'会员 · 类型 '+vip:'会员状态未知'
 try{
   const info=(await api.vip_info({uid:p.userId,cookie})).body?.data
   const end=Number(info?.associator?.expireTime)
   if(end>Date.now()&&end<4102444800000&&vip>0)plan+=' · 到期 '+new Date(end).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})
 }catch{}
 return {message:'已登录 · '+String(p.nickname||p.userId).replace(/[\r\n]/g,' ').slice(0,40)+' · '+plan}
}
export async function account(api,cmd,emit,wait=sleep){
 if(cmd.action==='login'){
   const key=(await api.login_qr_key({})).body?.data?.unikey
   if(!key)throw Error()
   const img=(await api.login_qr_create({key,qrimg:true})).body?.data?.qrimg
   if(!img?.startsWith('data:image/png;base64,'))throw Error()
   emit({message:'请用网易云音乐 App 扫码',qr:img.split(',')[1]})
   let scanned=false
   for(let i=0;i<60;i++){
     await wait(2000)
     const r=await api.login_qr_check({key})
     const code=r.body?.code
     if(code===800)break
     if(code===801)continue
     if(code===802){
       if(!scanned)emit({message:'已扫码，请在手机确认。'})
       scanned=true;continue
     }
     if(code!==803)throw Error()
     const cookie=session(r.cookie)
     if(!cookie)throw Error()
     emit({message:'扫码已确认，正在读取账号…',cookie})
     return emit(await profile(api,cookie))
   }
   return emit({message:'二维码已过期，请重新扫码。'})
 }
 if(!cmd.cookie)return emit({message:'请先扫码登录。'})
 if(cmd.action==='status')return emit(await profile(api,cmd.cookie))
 if(cmd.action==='playlist'){
   if(!/^[1-9]\d{0,14}$/.test(cmd.id))throw Error()
   const r=await api.playlist_track_all({id:cmd.id,cookie:cmd.cookie,limit:500,offset:0,timeout:8500})
   if(Number(r.body?.code)!==200||!Array.isArray(r.body?.songs))throw r
   const tracks=r.body.songs.slice(0,500).filter(t=>/^[1-9]\d{0,14}$/.test(String(t.id))&&typeof t.name==='string').map(t=>({id:String(t.id),title:t.name.slice(0,160),artists:(t.ar||[]).slice(0,8).map(a=>String(a.name||'').slice(0,80)),...(t.al?.picUrl?{cover:String(t.al.picUrl).slice(0,500)}:{}),album:String(t.al?.name||'').slice(0,160)}))
   return emit({message:'已读取歌单 '+tracks.length+' 首（最多 500 首）',tracks:JSON.stringify(tracks)})
 }
 if(cmd.action!=='play'||!/^[1-9]\d{0,14}$/.test(cmd.id))throw Error()
 return resolveSong(api,cmd,emit)
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const emit=o=>process.stdout.write(JSON.stringify(o)+'\n')
 console.log=console.error=console.warn=console.info=()=>{}
 const kill=setTimeout(()=>{emit({message:'请求超时，请稍后重试。'});process.exit(1)},160000)
 const input=createInterface({input:process.stdin})
 input.once('close',()=>process.exit())
 input.once('line',async line=>{
   try{
     const root=join(process.env.LOCALAPPDATA,'BigFatFish','player',name)
     const cache=join(process.env.LOCALAPPDATA,"BigFatFish","player","ncm-cache")
     mkdirSync(cache,{recursive:true})
     process.env.TMP=process.env.TEMP=cache
     await account(loadApi(root),JSON.parse(line.replace(/^\uFEFF/,'')),emit)
   }catch(e){emit({message:'网易云 · '+reason(e)})}
   clearTimeout(kill)
   process.stdout.write('',()=>process.exit())
 })
}
