import {trackRef,songCommand} from './music-sources.mjs'
import {receipts,sameRecording} from './receipts.mjs'
// Session-only. UID keys never become part of model prompts or network queries.
const clean=x=>String(x??'').replace(/[\p{C}]/gu,' ').trim().slice(0,96)
const titles=s=>[...new Set(Array.from(s.matchAll(/《([^《》\n]{1,64})》/g),m=>clean(m[1])).filter(x=>x&&!/[!！;/\\]|https?:|密码|密钥|验证码/i.test(x)))].slice(0,10)
const name=x=>clean(x?.track?.title||x?.goal?.title)
const artist=x=>x?.track?.artists?.map(clean).join('、')||''
const ordinal=/第([一二三四五六七八九十1-9]|10)首|最后一首/
const refs=/[这那]一?首|刚[才刚].{0,8}(?:歌|点|放|播|唱|曲)|上一首|这歌|那歌|最后点|最近点|谁唱的|换(?:个|一个|成|回|一|版本)|再放|再来一遍|他还.{0,6}歌|她还.{0,6}歌|[他她]唱的|[他她]的歌|作曲是谁|哪张专辑|播放它|放它/
const replay=/^(?:那就|那|请|帮我|给我|麻烦你)*(?:再放|重新播放|播放|再播|放|重播|再来)(?:一下|一遍)?(?:我)?(?:刚才|刚刚|之前)?(?:点的|放的|播的|播放的)?(?:[这那]一?首歌?|它|上一首歌?)?(?:一遍|一次)?(?:吧|谢谢)?$/
const asking=/谁|哪|多少|什么|怎么|为啥|为什么|介绍|查查|讲讲|查一下|推荐|有没有|播放量|是否|什么时候|好听吗|吗$/
export function musicContext(clock=Date.now,internal=false){
 let localQueue,dirty=true,nextExpiry=Infinity
 const tracker=receipts(clock,()=>{dirty=true})
 function changed(){return dirty||clock()>=nextExpiry}
 let entries=[],topics=new Map(),lists=new Map(),playing,prior,gen=0
 function clear(){localQueue=undefined;dirty=true;tracker.clear();entries=[];topics.clear();lists.clear();playing=prior=undefined;gen++}
 function expire(){
  const cutoff=clock()-1800000
  entries=entries.filter(e=>e.time>cutoff)
  for(const map of [topics,lists])for(const [key,e] of map)if(e.time<=cutoff)map.delete(key)
  if(!playing?.internal&&playing?.time<=Math.max(cutoff,clock()-300000))playing=undefined
  if(prior?.time<=cutoff)prior=undefined
 }
 function put(map,uid,data){
  dirty=true
  map.delete(uid);map.set(uid,{...data,time:clock()})
  if(map.size>100)map.delete(map.keys().next().value)
 }
 function submit(uid,item,label,dry=false,meta){
  if(!item?.track?.id||!name(item))return
  if(!item.goal?.title)item={...item,goal:{title:name(item),artist:item.track.artists?.[0]||''}}
  expire()
  const entry={uid,item,label,time:clock(),state:dry?'试运行预览，未发送':'已提交，未确认播放'}
  if(meta?.internal){
   if(playing)prior={...playing,state:'上一首内置播放',time:clock()}
   entry.internal=true;entry.state='内置播放中';playing=entry
  }else if(!dry){entry.meta=meta;tracker.submit(entry)}
  entries.unshift(entry);entries.length=Math.min(entries.length,80)
  put(topics,uid,{entry})
 }
 function feedback(event,bot){
  const updates=tracker.accept(event,bot)
  if(updates.length)dirty=true
  for(const row of updates){
   if(row.kind==='unknown')playing=undefined
   if(row.kind==='stop'){prior=playing&&{...playing,state:'上次确认播放',time:clock()};playing=undefined}
   if(row.kind==='pause'&&playing)playing.state='已暂停'
   if(row.kind==='resume'&&playing)playing.state='最近收到正在播放回执'
   if(row.kind!=='playing')continue
   expire()
   const e=row.entry
   const title=row.title||row.id&&'#'+row.id
   const incoming={title,artists:row.artists||[],album:row.album,id:row.id}
   const same=playing&&sameRecording(playing.item.track,incoming)
   if(playing&&!same)prior={...playing,state:'上次确认播放',time:clock()}
   const known=e||(same&&!row.fromList?playing:null)
   const track=known?.item.track
   const fbArtists=row.artists?.length?row.artists:track?.artists||[];const detail=track?.id?(row.album&&!track.album?{...known,item:{...known.item,track:{...track,album:row.album}}}:known):{item:{goal:{title,artist:fbArtists[0]||''},track:{title,artists:fbArtists,album:row.album||track?.album}}}
   playing={...detail,time:clock(),state:'最近收到正在播放回执'}
  }
  return updates
 }
 function remember(uid,q,a,ref){
  if(ref?.generation!==gen||/密码|密钥|验证码|token|身份证/i.test(q+a))return
  const rec=/推荐.{0,10}(?:首|歌|音乐|曲)|还有.{0,8}歌|好听的歌|列.{0,6}首/.test(q)
  const names=rec?titles(a):/歌|曲|唱|音乐|专辑/.test(q)?titles(q):[]
  if(rec){dirty=true;lists.delete(uid);if(names.length)put(lists,uid,{names})}
  if(names.length===1)put(topics,uid,{entry:discussion(names[0])})
  else if(ref.entry&&!rec)put(topics,uid,{entry:ref.entry})
 }
 function discussion(title){return {item:{goal:{title,artist:''},track:{title,artists:[]}},state:'仅讨论，未核实点播'}}
 function resolve(uid,text){
  expire()
  const q=text.replace(/[\s，,。！？?!、]/g,'').replace(/^大肥鱼/,'')
  const base={generation:gen}
  if(internal){
   if(/^(?:现在|当前)?(?:暂停了吗|在播放吗|播放状态怎么样)$/.test(q))
    return {...base,reply:playing?playing.state+'《'+name(playing.item)+'》。':'内置播放器当前没有播放歌曲。'}
   if(/^(?:我|我的)(?:刚才|刚刚)?点的(?:歌|那首歌?)?(?:怎么样了|成功了吗|放了吗|播放了吗|排上了吗|入队了吗|什么状态)$/.test(q)){
    const e=entries.find(x=>x.uid===uid)
    return {...base,reply:e?'《'+name(e.item)+'》'+e.state+'。':'还没有你的内置点歌记录。'}
   }
  }
  const statusReply=tracker.question(q,uid)
  if(statusReply&&internal){
   const v=localQueue||{queueTitles:[],playMode:'顺序播放',next:'无',total:'0 首待播'}
   const reply=/播放模式/.test(q)?'当前播放模式是'+v.playMode+'。':/下一首/.test(q)?'下一首：'+v.next:/多少|几首/.test(q)?'当前 '+v.total+'。':v.queueTitles.length?'待播歌曲有'+v.queueTitles.slice(0,5).join('、')+'。':'待播队列为空。'
   return {...base,reply}
  }
  if(statusReply)return {...base,reply:statusReply}
  if(/https?:|《/.test(q))return base
  const mine=entries.find(e=>e.uid===uid),last=entries[0],topic=topics.get(uid)?.entry
  const list=lists.get(uid)?.names
  let entry,why,missing
  const index=q.match(ordinal)
  const historic=/^(?:请问|查一下|请|帮我|再放|播放)*(?:他|她|那个人|刚才那个人)(?:刚才|刚刚|之前|最近)?点的/.test(q)
  if(historic)return {...base,reply:'你指哪位成员点的歌？请说一下名字。'}
  const now=/现在(?:正在)?(?:放|播|这首|听的|在放|在播|是什么歌)|当前(?:正在)?(?:放|播|歌|这首)|正在播放|正在放的|现在在听什么歌/.test(q)
  const own=/我(?:刚才|刚刚|之前|最后|最近)?(?:点|让你放|让你播)/.test(q)
  const named=entries.filter(e=>e.label&&q.includes(e.label)&&q.includes('点'))
  const change=/换|改成|再来一遍|版本不对/.test(q)
  if(index&&list&&!/上一首|我点的/.test(q)){
   const i=index[1]?Number(index[1])||'一二三四五六七八九十'.indexOf(index[1])+1:list.length
   if(!list[i-1])return {...base,reply:'刚才的推荐里没有这一首，请说一下歌名。'}
   entry=discussion(list[i-1]);why='个人推荐列表'
  }else if(now){entry=playing;why='播放回执';missing=internal?'内置播放器当前没有播放歌曲。':'还没有能核对的当前播放记录。'}
  else if(/上一首/.test(q)){entry=prior;why='上次播放回执';missing='还没有能核对的上一首播放记录。'}
  else if(own){entry=mine;why='本人点播';missing='我没有找到你最近提交的点歌记录。'}
  else if(named.length){
   if(new Set(named.map(e=>e.uid)).size>1)return {...base,reply:'有多个成员的名字匹配，请说一下歌名。'}
   entry=named[0];why='指定成员点播'
  }else if(/最后点|最近点|频道.{0,4}点|刚才点的/.test(q)){entry=last;why='频道最近点播'}
  else if(playing&&!change&&/^(?:这首歌?|这歌)(?:是?谁唱的|叫什么|是哪张专辑的?|是什么歌|的歌手是谁)$/.test(q)){entry=playing;why='播放回执'}
  else if(refs.test(q)||change){
   if(/刚才|刚刚/.test(q)&&!/说的|提到|推荐/.test(q)&&!change){entry=last;why='频道最近点播'}
   else{entry=topic||mine||last;why='本轮话题'}
  }
  if(!entry){
   if(!missing&&/^(?:请问)?(?:刚才|刚刚)?(?:这|那)一?首歌?(?:是谁唱的|叫什么|的原唱是谁|是谁作曲的|是什么歌)?$/.test(q))base.reply='我没有可核对的歌曲记录，你指的是哪首歌？'
   if(index&&!list&&/^(?:请|帮我|给我)*(?:播放|放|来|点播)(?:刚才推荐的)?(?:第[一二三四五六七八九十\d]+首|最后一首)(?:歌|吧)?$/.test(q))base.reply='我没有可核对的推荐列表，请说一下歌名。'
   if(missing&&(asking.test(q)||replay.test(q))&&!/播放列表|播放模式|播放器|播放功能/.test(q))base.reply=missing
   return base
  }
  const item=entry.item,title=name(item),singer=artist(item),id=item.track.id
  const info={title,artist:singer,album:clean(item.track.album),state:entry.state,source:why,playback:tracker.view()}
  const result={...base,entry,item:id?item:null,info,query:[title,singer].filter(Boolean).join(' ')}
  if(index&&list&&/^(?:那就|请|帮我|给我)*(?:播放|放|来|点播|我要听|我想听)(?:刚才推荐的|刚才的)?(?:第[一二三四五六七八九十\d]+首|最后一首)(?:歌|吧)?$/.test(q))result.action={query:title,prefix:'w'}
  else if(replay.test(q)&&!/^播放$|^放$/.test(q)){
   if(id&&trackRef(String(id))&&(entry.internal||trackRef(String(id)).provider==='netease'))result.action={replay:true,command:songCommand(String(id),true),selection:{goal:item.goal?.title?item.goal:{title:item.track.title||'',artist:item.track.artists?.[0]||''},track:item.track,preference:item.preference}}
   else if(!id)result.action={query:title,prefix:'w'}
  }
  if((asking.test(q)||/的歌手|作曲人|这首歌的背景|歌词含义/.test(q))&&!result.action&&!/帮我放|给我放|我想听|我要听|帮我播放|换成/.test(q))result.question=true
  if((id||why.includes('播放回执'))&&result.question&&!/查|推荐|原唱|作曲|作词|为什么|介绍|讲讲|发行|还有|播放量|歌词|意思|翻唱/.test(q)){
   const simple=/(?:叫什么(?:名字)?|叫什么歌|放什么歌?|播什么歌?|在听什么歌|播放什么歌?|放的啥歌?|是哪首歌?|是什么歌?|是什么曲子|点了什么歌?|点的是啥|谁唱的|谁演唱的|哪张专辑)(?:呀|啊|呢|吗)?$/.test(q)
   if(simple&&(!/专辑/.test(q)||info.album)&&(!/谁/.test(q)||singer)){
    const state=entry.state.startsWith('已提交')?'已提交点歌，还没确认播放':entry.state
    result.reply=state+'。'+(singer?singer+'的':'')+'《'+title+'》'+(/专辑/.test(q)?'，收录于《'+info.album+'》':'')+'。'
   }
  }
  return result
 }
 function overview(){
  expire()
  dirty=false
  nextExpiry=Infinity
  for(const e of entries)nextExpiry=Math.min(nextExpiry,e.time+1800000)
  for(const map of [topics,lists])for(const e of map.values())nextExpiry=Math.min(nextExpiry,e.time+1800000)
  if(playing&&!playing.internal)nextExpiry=Math.min(nextExpiry,playing.time+300000)
  if(prior)nextExpiry=Math.min(nextExpiry,prior.time+1800000)
  const out=[],label=uid=>entries.find(e=>e.uid===uid)?.label||'未绑定成员'
  const push=(kind,e)=>{if(e)out.push({kind,title:name(e.item),artist:artist(e.item),label:e.label||e.meta?.job?.label||'',state:e.state})}
  push('当前播放',playing);push('上一首',prior);push('最近点播',entries[0])
  for(const [uid,t] of [...topics].reverse().slice(0,12))push('个人话题',{...t.entry,label:t.entry.label||t.entry.meta?.job?.label||label(uid)})
  for(const [uid,t] of [...lists].reverse().slice(0,8))out.push({kind:'推荐列表',title:t.names.join('、'),label:label(uid)})
  return out
 }
 function localState(state){
  if(!playing?.internal)return
  dirty=true
  playing.state=state;playing.time=clock()
  if(state==='已停止'){prior=playing;playing=undefined}
 }
 return {changed,overview,resolve,submit,localState,setLocalQueue(v){localQueue=v},remember,feedback,clear,tracker,own(uid){expire();return entries.find(e=>e.uid===uid)},interrupt(){dirty=true;playing=undefined;tracker.interrupt()},offline(){dirty=true;tracker.clear('歌姬离线，状态未知');playing=prior=undefined}}
}
