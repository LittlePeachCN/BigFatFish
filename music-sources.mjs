import {readFile,realpath,stat} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'

export const sourceLabels=Object.freeze({netease:'网易云音乐',qq:'QQ 音乐',kugou:'酷狗音乐'})
const ncm=/^[1-9]\d{0,14}$/
const local=/^(qq|kugou):([A-Za-z0-9_-]{1,80})$/
const audio=/\.(?:mp3|flac|wav|m4a|aac|ogg|opus)$/i
const clean=v=>typeof v==='string'?v.replace(/[\p{C}]/gu,' ').trim().slice(0,160):''
const norm=v=>clean(v).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')
const alternate=/翻唱|混音|伴奏|现场|加速|减速|试听|片段|remix|cover|karaoke|instrumental|\blive\b/i
export function trackRef(id){
 if(typeof id!=='string')return null
 if(ncm.test(id))return {provider:'netease',id}
 const m=local.exec(id);return m?{provider:m[1],id:m[2]}:null
}
export function songCommand(id,next=false){
 const ref=trackRef(id)
 if(!ref)throw Error('歌曲标识无效')
 return (next?'!wn ':'!w ')+(ref.provider==='netease'?'https://music.163.com/song?id='+ref.id:'source:'+id)
}
export function sourceCommand(cmd){
 return /^!wn? source:((?:qq|kugou):[A-Za-z0-9_-]{1,80})$/.exec(cmd)?.[1]
}
export function sourceRequest(text){
 const m=String(text||'').trim().match(/^(?:请|帮我|给我|麻烦你)?(?:用|在|从)?\s*(QQ\s*音乐|酷狗(?:音乐)?|网易云(?:音乐)?)\s*(?:里)?\s*(?:播放|点播|放|听)\s*(?:一首)?\s*(.+)$/i)
 if(!m)return null
 return {provider:/qq/i.test(m[1])?'qq':m[1].includes('酷狗')?'kugou':'netease',query:m[2].trim()}
}
function inside(root,file){
 const r=path.relative(root,file)
 return r!==''&&!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r)
}
export async function localAudio(url,root){
 const u=new URL(url)
 if(u.protocol!=='file:'||u.host||u.search||u.hash||!root)throw Error('本地音源路径无效')
 const base=await realpath(root),file=await realpath(fileURLToPath(u))
 if(!inside(base,file)||!audio.test(file))throw Error('文件不在授权音乐目录')
 const info=await stat(file)
 if(!info.isFile()||!info.size||info.size>96*1024*1024)throw Error('本地音源文件不可用或超过 96 MiB')
 return file
}
// Each manifest belongs to a local directory explicitly selected by the operator.
// The catalogue contains only metadata for already authorized, ordinary audio files.
export function createSources({catalogPath='',preferred='auto',load=readFile}={}){
 const allowed=['auto','netease','qq','kugou']
 const preference=allowed.includes(preferred)?preferred:'auto'
 let rows=[],root='',error=''
 async function refresh(){
  rows=[];root='';error=''
  if(!catalogPath)return {count:0,error:'尚未导入本地音源清单'}
  try{
   const manifest=await realpath(catalogPath)
   if((await stat(manifest)).size>2*1024*1024)throw Error()
   root=path.dirname(manifest)
   const data=JSON.parse((await load(manifest,'utf8')).replace(/^\uFEFF/,''))
   if(data.version!==1||!Array.isArray(data.tracks)||data.tracks.length>5000)throw Error()
   const seen=new Set()
   for(const item of data.tracks){
    const id=item?.provider+':'+item?.id
    if(!local.test(id)||seen.has(id)||typeof item.file!=='string'||path.isAbsolute(item.file)||!audio.test(item.file))continue
    const title=clean(item.title),artists=Array.isArray(item.artists)?item.artists.map(clean).filter(Boolean).slice(0,8):[]
    if(!title||!artists.length)continue
    const url=pathToFileURL(path.resolve(root,item.file)).href
    try{await localAudio(url,root)}catch{continue}
    seen.add(id)
    rows.push({track:{id,title,artists,album:clean(item.album),provider:item.provider,source:sourceLabels[item.provider]},url})
   }
  }catch{rows=[];root='';error='音源清单格式或路径无效'}
  return {count:rows.length,error}
 }
 function match(query,provider='auto',goal){
  const q=norm(query)
  if(!q&&!goal?.title)return null
  const candidates=rows.filter(({track:t})=>{
   if(provider!=='auto'&&t.provider!==provider)return false
   if(goal?.title){
    return norm(t.title)===norm(goal.title)&&goal.artist&&t.artists.some(a=>norm(a)===norm(goal.artist))&&!alternate.test(t.title+' '+t.album)
   }
   const title=norm(t.title)
   return title===q||t.artists.some(a=>norm(a)+title===q||title+norm(a)===q||norm(a+'的'+t.title)===q)
  })
  // Never silently select an ambiguous recording from different artists/editions.
  if(!candidates.length)return null
  const first=candidates[0].track
  if(candidates.some(({track:t})=>norm(t.title)!==norm(first.title)||norm(t.artists.join('/'))!==norm(first.artists.join('/'))||norm(t.album)!==norm(first.album)))return null
  return structuredClone(first)
 }
 async function resolve(id){
  const row=rows.find(x=>x.track.id===id)
  if(!row)throw Error('该本地音源未导入或已移除')
  await localAudio(row.url,root)
  return {id,url:row.url,root,quality:sourceLabels[row.track.provider]+' · 授权本地文件'}
 }
 return {refresh,match,resolve,preference,status:()=>({count:rows.length,error})}
}
