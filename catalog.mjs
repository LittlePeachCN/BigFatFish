// Compare only recordings that passed song identity and edition checks.
const weights={plays:40,hearts:35,pop:15,comments:10}
const keys=Object.keys(weights)
const labels={plays:'播放量',hearts:'红心',pop:'热度',comments:'评论量'}
const known=v=>Number.isSafeInteger(v)&&v>=0
export function orderTracks(rows,want,request,log=()=>{}){
 if(!rows.length)return []
 const n=rows.length
 const coverage=Object.fromEntries(keys.map(k=>[k,rows.filter(x=>known(x[k])).length]))
 const full=keys.filter(k=>coverage[k]===n)
 const specified=/红心(?:数)?最[多高]/.test(want)?'hearts':/热度最高/.test(want)?'pop':
  /评论(?:数|量)?最[多高]/.test(want)?'comments':/(?:播放(?:量|次数)|收听量)最[高多]|最多人听|听众最多|听的人最多|听得最多/.test(want)?'plays':null
 // An incomplete play count cannot establish a winner. For explicitly requested
 // hearts / comments / platform popularity, show the best observed value.
 let used=specified&&coverage[specified]&&(specified!=='plays'||coverage.plays===n)?[specified]:full
 if(!specified&&used.length&&used.every(k=>new Set(rows.map(x=>x[k])).size===1)){
  const useful=keys.find(k=>new Set(rows.filter(x=>known(x[k])).map(x=>x[k])).size>1)
  if(useful)used=[useful]
 }
 if(!used.length)used=keys.filter(k=>coverage[k]).sort((a,b)=>coverage[b]-coverage[a]||weights[b]-weights[a]).slice(0,1)
 if(!used.length)return []
 const metric=used.length===1?used[0]:'weighted'
 const comparable=rows.filter(row=>used.every(k=>known(row[k])))
 const max=Object.fromEntries(used.map(k=>[k,Math.max(...comparable.map(row=>row[k]))]))
 const total=used.reduce((s,k)=>s+weights[k],0)
 for(const x of rows)delete x.score
 for(const x of comparable){
  x.score=used.reduce((s,k)=>s+weights[k]*(max[k]?Math.log1p(x[k])/Math.log1p(max[k]):0),0)*100/total
 }
 request.metric=metric
 const fallback=specified&&(!used.includes(specified)||coverage[specified]<n)
 const note=(fallback?labels[specified]+'不全，':'')+(comparable.length<n?'仅比较有数据的版本 · ':'')+
  used.map(k=>labels[k]+' '+coverage[k]+'/'+n).join(' · ')
 request.comparison=note
 log('人气比较 · '+note)
 return comparable.sort((a,b)=>b.score-a.score||used.reduce((v,k)=>v||b[k]-a[k],0))
}

export function cachedSearch(load,clock=Date.now){
 const entries=new Map(),inflight=new Map()
 let generation=0
 const cached=async query=>{
  const key=query.trim().toLowerCase().replace(/\s+/g,' ')
  const hit=entries.get(key)
  if(hit&&hit.until>clock())return structuredClone(hit.rows)
  const epoch=generation
  let pending=inflight.get(key)
  if(!pending||pending.epoch!==epoch){
   const promise=Promise.resolve().then(()=>load(query)).finally(()=>{
    if(inflight.get(key)?.promise===promise)inflight.delete(key)
   })
   pending={epoch,promise}
   inflight.set(key,pending)
  }
  const rows=await pending.promise
  if(!rows.length)return []
  if(epoch===generation){
   entries.delete(key)
   entries.set(key,{rows,until:clock()+120000})
   if(entries.size>80)entries.delete(entries.keys().next().value)
  }
  return structuredClone(rows)
 }
 cached.clear=()=>{generation++;entries.clear();inflight.clear()}
 return cached
}
export function moreQueries(goal,clue,edition){
 const {title,artist,album,source}=goal
 const terms=title.split(/\s+/).filter(s=>!/^(?:a|an|the|in|of|on|to|and|for)$/i.test(s))
 return [...new Set([
  edition&&title+' '+edition,
  source&&title+' '+source,
  album&&title+' '+album,
  clue?.source&&title+' '+clue.source,
  artist&&artist+' '+title,
  terms.length>=2&&terms.join(' ')!==title&&terms.join(' '),
  artist
 ].filter(q=>q&&q.length<=115&&!/https?:|[!！]/i.test(q)))]
}
export function remixLabel(s){
 return /混音|混录版|重混|混剪版|リミックス|remix|re[ -]mix|(?:^|[^a-z])(?:rmx|dj)(?:$|[^a-z])/i.test(String(s).normalize('NFKC'))
}
export function versionOf(track){
 const text=[track.title,track.more,track.album].join(' ')
 if(/AI\s*(?:翻唱|版|cover)|片段|铃声|试听版|加速版|减速版|sped.?up|slowed|nightcore/i.test(text))return '片段或变速'
 if(/伴奏|karaoke/i.test(text))return '伴奏'
 if(/纯音乐版|钢琴版|演奏版|instrumental/i.test(text))return '纯音乐'
 if(remixLabel(text))return '混音'
 if(/现场版|演唱会|\blive\b/i.test(text))return '现场'
 if(/翻唱|翻自|\bcover(?:ed)?\b/i.test(text))return '翻唱'
 return '未标注改编'
}
export function requestedEdition(q){
 if(/不要|别放|不想听|不用/.test(q))return ''
 if(/(?:原版|原唱|原始录音|录音室版)/.test(q))return '原唱'
 if(/(?:live版|现场版|演唱会版)/i.test(q))return '现场'
 if(/(?:翻唱版|cover版)/i.test(q))return '翻唱'
 if(remixLabel(q))return '混音'
 if(/伴奏版/.test(q))return '伴奏'
 if(/纯音乐版/.test(q))return '纯音乐'
 return ''
}
