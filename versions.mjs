import {parseReceipt} from './receipts.mjs'
const styles=[
 ['原唱',/^(?:原唱|原版|原唱版|原声版|原曲|原来的版本|原唱唱的|原唱的版本)$/],
 ['录音室',/^(?:录音室|专辑|正式|普通|非现场)(?:版|版本)?$/],
 ['现场',/^(?:现场|演唱会|live)(?:版|版本)?$/i],
 ['翻唱',/^(?:翻唱|别人唱的)(?:版|版本)?$/],
 ['纯音乐',/^(?:纯音乐|无人声|器乐)(?:版|版本)?$/],
 ['伴奏',/^(?:伴奏|卡拉ok)(?:版|版本)?$/i],
 ['混音',/^(?:混音|remix|dj)(?:版|版本)?$/i],
 ['热门',/^(?:最火|最热门|最受欢迎|最多人听|听得最多|听的人最多|播放量最高|红心最多|热度最高)(?:的)?(?:版|版本)?$/],
 ['其他',/^(?:版本|其他版本|其他的版本|别的版本|别的|另一个版本|不一样的版本|其他版)$/]
]
export function changeRequest(text){
 const s=text.normalize('NFKC').replace(/[，,。！？?!、\s]/g,'').replace(/^(?:请你?|麻烦你?)?(?:帮我|给我)?/,'').replace(/(?:吧|好吗|谢谢|可以吗|吗)$/,'')
 if(!s||s.length>55||/取消|别换|不要换|不换|不想换|不用换|不要切|为什么|怎么换/.test(s))return
 const make=(kind,artist='')=>({query:text,change:{kind,artist},prefix:'wn'})
 if(/^(?:不要这个版本|不是这版|这版不对|换个别的版本|换一下版本|换一个版本的|换版本|换个版)$/.test(s))return make('其他')
 if(/^(再换一个|再换个|再换个版本|再换一个版本|再换一版|再换一个试试)$/.test(s))return make('沿用')
 if(/^(?:这首歌?|这个|这|刚才的|刚才这首歌?)?(?:歌的?)?(?:版本不对|版不对|不是这个版本|不是我要的版本|放错版本了|版本错了|换个版本|换一个版本|换一版|再换一版|再换一个版本|换个别的版本)$/.test(s))return make('其他')
 if(/^(?:这首歌?|这个)?(?:不要|别放|不想听)(?:现场|live|翻唱|混音|伴奏)(?:版)?$/i.test(s))return make('原唱')
 const body=s.replace(/^(?:(?:这首歌?|这个|刚才这首歌?)?(?:版本不对|版不对|不是这个版本)|不要(?:现场|翻唱|伴奏|混音)版?)?/,'')
 const m=body.match(/^(?:这首歌?|这首歌的|刚才那首歌?)?(?:再?换(?:成|回|为|到|个|一个|一下)?|切换(?:成|回|为|到)?|切成|改成|改为|我要听|我想听|我要|来个|来一个|有没有|播放|放个|放)(.+)$/)
 if(!m)return
 const target=m[1].replace(/^(?:这首歌?的|刚才那首歌?的)/,'')
 for(const [kind,re] of styles)if(re.test(target))return make(kind)
 if(/^(?:国语|粤语|日语|英文|英语|中文|韩语)版$/.test(target))return make(target)
 const singer=target.match(/^([\p{L}\p{N}·.]{1,20}?)(?:唱的(?:版本)?|的版本|版)$/u)
 if(singer&&(/换|改成|切成/.test(body)||/唱的/.test(target))&&!/(现场|录音室|翻唱|原唱|演唱会|混音|伴奏|纯音乐|live|国语|粤语|日语|英文)$/i.test(singer[1])&&!/^(?:别的|其他|原|另一个|这|那|一个|上一|下一)$/.test(singer[1])&&!/的|首|版本/.test(singer[1]))return make('指定歌手',singer[1])
}
export function songMemory(clock=Date.now){
 let last,pending
 function clear(){last=pending=undefined}
 function read(){
  if(last&&clock()-last.time>=1800000)clear()
  return last
 }
 function commit(cmd,selection,prior){
  pending=undefined
  if(cmd==='!x'&&last?.awaiting){last.awaiting=false;return}
  if(selection?.track){
   const goal=selection.goal?.title?selection.goal:{title:selection.track.title||('网易云 #'+selection.track.id),artist:selection.track.artists?.[0]||''}
   last={...selection,goal,awaiting:Boolean(prior),time:clock(),used:[...new Set([...(prior?.used||[]),selection.track.id])].slice(-30)}
   if(prior?.track?.id)pending={old:prior.track.id,next:selection.track.id,until:clock()+6000}
  }else if(/^!(?:x|s|fm|w|wn|b|bn|gd|zj|scj)(?: |$)/.test(cmd))clear()
 }
 function confirm(event,uid){
  if(!pending||!uid||event.targetMode!==2||String(event.invokerUID)!==uid)return false
  if(clock()>pending.until){pending=undefined;return false}
  const rows=parseReceipt(event,uid)
  const current=rows.filter(r=>r.kind==='playing'),upcoming=rows.filter(r=>r.kind==='next')
  if(current.length!==1||upcoming.length!==1||rows.some(r=>['stop','empty','reject','blocked','pause'].includes(r.kind)))return false
  const now=current[0].id,next=upcoming[0].id
  if(!now||!next)return false
  const ok=now===pending.old&&next===pending.next
  if(last&&ok)last.awaiting=false
  pending=undefined
  return ok
 }
 return {clear,read,commit,confirm,cancel:()=>{pending=undefined}}
}
