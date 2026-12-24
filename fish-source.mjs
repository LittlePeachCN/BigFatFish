import {preset} from './fish-quality.mjs'
import {mkdir,readFile,writeFile,rename,rm,stat} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

async function bounded(task,ms){
 let timer
 try{
  return await Promise.race([task,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Object.assign(Error(),{code:'ETIMEDOUT'})),ms)
  })])
 }finally{clearTimeout(timer)}
}

// The embedded SDK reads this cache synchronously before its first v1 request.
export async function prepareKey(getKey,dir=tmpdir()){
 const path=join(dir,'xeapi_public_key')
 let saved
 try{
   saved=JSON.parse(await readFile(path,'utf8'))
   if(saved?.sk&&Date.now()-(await stat(path)).mtimeMs<6*3600000)return
 }catch{}
 const key=await bounded(getKey(saved?.sk?saved:{},global.deviceId||''),6000)
 if(!key?.sk)throw Error('xeapi public key is missing')
 await mkdir(dir,{recursive:true})
 const tmp=path+'.'+randomUUID()
 try{
   await writeFile(tmp,JSON.stringify(key),{flag:'wx',mode:0o600})
   await rename(tmp,path)
 }finally{await rm(tmp,{force:true})}
}

const blocked=new Set([301,302,401,403,404,406,429,-460,460,512])
function status(e){return Number(e?.body?.code??e?.response?.status??e?.status)}
export function reason(e){
 const n=status(e)
 if([301,302,401].includes(n))return '登录已失效，请重新扫码（'+n+'）'
 if(n===403||n===512)return '访问受限，请核对账号与歌曲权限（'+n+'）'
 if(n===404)return '歌曲或接口不存在（404）'
 if(blocked.has(n))return '网易云限制了请求，请稍后重试（'+n+'）'
 const msg=[e?.code,e?.cause?.code,e?.body?.msg,e?.message].join(' ')
 const code=msg.match(/\b(EACCES|EPERM|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNABORTED|ECONNRESET|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK|CERT_HAS_EXPIRED|UNABLE_TO_VERIFY_LEAF_SIGNATURE)\b/)?.[0]
 if(code)return '连接失败（'+code+'），请检查网络、代理或防火墙'
 if(/MODULE_NOT_FOUND|Cannot find module/.test(msg))return '组件缺失，请检查网易云组件安装'
 if(/xeapi public key/.test(msg))return '播放接口初始化失败'
 if(Number.isInteger(n)&&n!==200)return '网易云响应码 '+n
 return '接口响应异常，请稍后重试'
}
async function request(api,method,cmd){
 const {level,br}=preset(cmd.kbps)
 const res=await bounded(api[method]({id:cmd.id,cookie:cmd.cookie,timeout:8500,...(method==='song_url_v1'?{level}:{br})}),9500)
 if(res?.body?.code!=null&&Number(res.body.code)!==200)throw res
 if(!Array.isArray(res?.body?.data))throw Error()
 return res.body.data[0]
}
export function sourceQuality(row){
 const levels=new Map([['standard','标准'],['higher','较高'],['exhigh','极高'],['lossless','无损'],['hires','Hi-Res']])
 const label=levels.get(row.level)
 const br=Number(row.br)
 const rate=Number.isFinite(br)&&br>=1000&&br<50000000?Math.round(br/1000)+' kbps':''
 return [label,rate].filter(Boolean).join(' ')||'音质未知'
}
export async function resolveSong(api,cmd,emit){
 let row,stage='初始化'
 try{
   await api.prepare?.()
   stage='主接口'
   row=await request(api,'song_url_v1',cmd)
 }catch(e){
   if(blocked.has(status(e))||typeof api.song_url!=='function')return emit({message:stage+' · '+reason(e)})
   emit({message:stage+'未完成，正在用网易云兼容接口核对同一首歌…'})
   try{row=await request(api,'song_url',cmd)}
   catch(second){return emit({message:stage+' · '+reason(e)+'。兼容接口 · '+reason(second)})}
 }
 if(!row||String(row.id)!==cmd.id)return emit({message:'未返回指定歌曲 #'+cmd.id+'，已取消播放。'})
 if(row.freeTrialInfo&&row.freeTrialInfo!=='null')return emit({message:'当前账号只能试听这首歌，未发送至频道。'})
 if(blocked.has(Number(row.code)))return emit({message:reason({status:row.code})})
 if(!row.url||Number(row.code)!==200)return emit({message:'没有完整可播音源，请检查歌曲 ID、会员权限或地区限制。'})
 let url
 try{url=new URL(row.url)}catch{return emit({message:'网易云返回的播放地址无效。'})}
 if(url.protocol==='http:')url.protocol='https:'
 emit({message:'已获取音源，正在缓冲…',url:url.href,id:cmd.id,quality:sourceQuality(row)})
}
