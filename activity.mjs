import {versionOf,requestedEdition} from './catalog.mjs'
const norm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/[\s《》]/g,'')
function breakdown(req,x,chosen){
 const goal=req.selection?.goal||req.panelGoal
 const edition=versionOf(x),wanted=requestedEdition(req.spoken||req.query||'')
 const artist=goal?.artist&&x.artists?.some(a=>norm(a)===norm(goal.artist))
 const title=goal?.title&&norm(goal.title)===norm(x.title)
 const identity=goal?.title?(title?70:0)+(artist?30:0):null
 const fit=(wanted&&wanted!=='原唱'?edition===wanted:edition==='未标注改编')?100:0
 const popularity=Number.isFinite(x.score)?x.score:null
 const total=identity==null?null:Math.round((identity*0.55+fit*0.3+(popularity||0)*0.15)/(popularity==null?0.85:1))
 return {identity,fit,total,blocked:!!x.blocked,explain:x.blocked?'不可用':chosen?.id===x.id?'选中 · '+(req.basis||'已选录音'):!fit?'版本标签与请求不符':goal?.artist&&!artist?'署名与目标艺人不同':!chosen?'待核对':'其他候选'}
}
const text=x=>String(x??'').replace(/[\p{C}]/gu,' ').trim().slice(0,180)
const metric=x=>Number.isSafeInteger(x)&&x>=0?x:null
export function musicRecord(req,job,status,command='',error=''){
 const chosen=req.selection?.track
 const pool=[...(chosen?[chosen]:[]),...(req.candidates||[])]
 const unique=[...new Map(pool.map(x=>[String(x.id),x])).values()]
 const candidates=unique.slice(0,30).map(x=>({
  ...breakdown(req,x,chosen),songId:text(x.id),title:text(x.title),artist:text(x.artists?.join(' / ')),album:text(x.album),
  edition:text(x.edition||versionOf(x)),comments:metric(x.comments),score:Number.isFinite(x.score)?Math.round(x.score*10)/10:null,plays:metric(x.plays),hearts:metric(x.hearts),pop:metric(x.pop),chosen:!!chosen&&String(x.id)===String(chosen.id)
 }))
 const input=text(req.spoken||req.query||req.playlist?.name)
 const title=chosen?.title||req.selection?.goal?.title||req.playlist?.name||req.query||command||'点歌请求'
 return {id:job?.id||0,label:job?.label||'本机',source:job?.source||'test',state:status,
  title:text(title),artist:text(chosen?.artists?.join(' / ')),command:text(command),input:/密码|验证码|密钥|token|https?:/i.test(input)?'已隐藏':input,
  metric:({weighted:"综合人气",comments:"评论量",plays:"播放量",hearts:"红心",pop:"热度"})[req.metric]||"",reason:text((req.analysis?req.analysis+' · ':'')+(req.review?req.review+' · ':'')+(error||(req.comparison?[req.basis,req.comparison].filter(Boolean).join(" · "):req.basis)||(req.replay?'重播上次录音':req.playlist?'成员歌单':chosen?'已选中录音':'播放控制或直接指令'))),
  queries:(req.queries||[]).slice(0,8).map(text),candidates,count:unique.length}
}
