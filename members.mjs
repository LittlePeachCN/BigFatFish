import {taskSignal} from './services.mjs'
import {matchMember} from './phonetic.mjs'
import {playbackMode} from './core.mjs'
import {randomInt} from 'node:crypto'
const norm=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')
const validID=x=>/^[1-9]\d{0,14}$/.test(String(x))
export function chatParts(answer,name=''){
 const text=String(answer).normalize('NFKC').replace(/[\p{C}\s]+/gu,' ').replace(/[\[\]]/g,'').trim()
 const chunks=[]
 let line=''
 for(const c of text){
  if(Buffer.byteLength(line+c)>490){chunks.push(line);line=''}
  line+=c
 }
 if(line)chunks.push(line)
 return chunks.slice(0,4).map(x=>'【DeepSpeak】'+(name?'@'+name+' ':'')+x)
}
export async function randomTrack(id){
 if(!validID(id))throw Error()
 const res=await fetch('https://music.163.com/api/playlist/detail?id='+id,{signal:taskSignal(AbortSignal.timeout(5000)),redirect:'error',headers:{Referer:'https://music.163.com/'}})
 if(!res.ok)throw Error()
 const data=await res.json(),list=data.playlist??data.result
 if(data.code!==200||String(list?.id)!==String(id))throw Error()
 const tracks=(list.tracks||[]).filter(x=>validID(x?.id)&&x.status!==-1&&!x.noCopyrightRcmd&&!(x.privilege?.st<0))
 if(!tracks.length)throw Error()
 return tracks[randomInt(tracks.length)].id
}

const VERB='(?:(?:下一首|插播|插队|抢先|直接|马上|立即)[，,\\s]*)?(?:播放一首|播放一下|播放|放一首|放一下|播一首|播一下|点播|点一首|点首|来一首|来首|(?:我(?:现在)?)?(?:想听|要听)|放|播|听)'
const IN_LIST='(?:歌单(?:里面|当中|里头|中|里|内)的?|歌单的)'
const PAT_VERB_FIRST=new RegExp('^'+VERB+'[，,\\s]*(?:在|从)?(?<scope>.*?)'+IN_LIST+'[，,\\s]*(?<song>.+)$','u')
const PAT_LIST_FIRST=new RegExp('^(?:从|在|去)?(?<scope>.*?)歌单(?:里面|当中|里头|中|里|内)[，,\\s]*(?:(?:请你?|麻烦你?|帮我|给我|给大家)[，,\\s]*)*'+VERB+'[，,\\s]*(?<song>.+)$','u')
const PAT_BA_FIRST=/^(?:把|将)?(?<scope>.*?)(?:歌单(?:里面|当中|里头|中|里|内)的?|歌单的)[，,\s]*(?<song>.+?)[，,\s]*(?:帮我|给我)?(?:抢先|直接|马上|立即)?(?:播放一下|播放出来|播放|放一下|放出来|播一下)(?:吧|呀|啊|呗)?$/u

export function extractPlaylistSong(text){
 if(typeof text!=='string'||/[\p{C}]/u.test(text))return null
 let raw=text.normalize('NFKC').trim().replace(/^大\s*肥\s*鱼[，,。！!、：:\s]*/u,'').trim().replace(/[。！!？?，,、\s]+$/u,'').trim()
 if(!raw||raw.length>160||!raw.includes('歌单'))return null
 if(/^(?:请你?|麻烦你?|帮我|给我)*(?:不要|取消|别放|别播|不播放|不想听?|不用|禁止|不能|什么是|为什么|怎么|如何|假如|如果|介绍|解释)/u.test(raw))return null
 const polite=/^(?:(?:请你?|麻烦你?)[，,\s]*)?(?:你?(?:能不能|可以|能否|可不可以|能)[，,\s]*)?(?:(?:帮我|给我|给大家)[，,\s]*)?(?:(?:现在|马上|立即|立刻|直接|抢先)[，,\s]*)?/u
 const hadPolite=/^(?:请你?|麻烦|你?(?:能不能|可以|能否|可不可以|能))/u.test(raw)
 const s=raw.replace(polite,'').trim()
 if(/^(?:不要|取消|别放|别播|不播放|不想|不用|禁止|不能|什么是|为什么|怎么|如何|随机)/u.test(s))return null
 const m=PAT_VERB_FIRST.exec(s)||PAT_LIST_FIRST.exec(s)||PAT_BA_FIRST.exec(s)
 if(!m)return null
 const scope=(m.groups?.scope||'').trim()
 if(/(?:不要|别放|别播|不播放|不想|随机|什么是|为什么|怎么|如何)/u.test(scope))return null
 let song=(m.groups?.song||'').trim()
 if(hadPolite)song=song.replace(/[，,\s]*(?:可以吗|好吗|行吗|谢谢)$/u,'').trim()
 song=song.replace(/[，,\s]*谢谢$/u,'').trim()
 const stripped=song.replace(/^(?:那首|这首|一首)(?:歌叫|叫做|叫)?\s*/u,'').trim()
 if(stripped)song=stripped
 song=song.replace(/^[《「“”"]|[》」“”"]$/gu,'').trim()
 const key=norm(song)
 if(!key||/^(?:歌|歌曲|音乐|一首|一首歌|首歌|随机|随便|任意|随机一首|随便一首|抽一首|挑一首|什么歌|哪首歌|哪些歌|几首歌|多少首歌|全部|所有歌?)$/u.test(key))return null
 if(/^(?:随机|随便)(?:放|播|来|抽|挑)?(?:一首)?(?:歌|歌曲)?$/u.test(key))return null
 if(/(?:有哪些|有什么|有多少|有几首|是什么歌?|是谁唱的|怎么绑定|怎么打开)$/u.test(key))return null
 return {scope,query:song}
}

export function directory(cfg,random=randomTrack,now=Date.now){
 let lastPerson,lastList
 const read=uid=>(cfg.members||[]).find(m=>m.uid===uid)
 const names=m=>[m.name,...(m.aliases||[])].map(norm).filter(Boolean)
 function reset(){lastPerson=lastList=null}
 function recentPlaylist(){return lastList&&now()-lastList.time<1800000?lastList:null}
 async function resolve(uid,text){
  const mode=playbackMode(text)
  if(mode)return mode
  const q=norm(text).replace(/^大肥鱼/,'')
  const me=read(uid),people=cfg.members||[]
  const recent=lastPerson&&now()-lastPerson.time<120000?read(lastPerson.uid):null
  const identity=/^(?:请问|你知道|你还记得|说说)?我是谁(?:吗|呀|啊)?$|^我叫什么名字$/.test(q)||q==='那我呢'&&recent?.uid!==uid&&lastPerson?.identity&&recent
  const listQuery=/歌单/.test(q)
  const reply=localAnswer=>({localAnswer})
  if(identity){
   lastPerson={uid,time:now(),identity:true}
   return reply(me?'你是'+me.name+'。':'你还没有绑定自定义名称。')
  }
  if(!listQuery)return null
  if(/^(?:这个|当前|刚才的)?歌单(?:一共|总共)?(?:加载了|有)(?:几|多少)首歌?$/.test(q))return null
  const picked=extractPlaylistSong(text)
  if(picked){
   const scopeKey=norm(picked.scope).replace(/^(?:当前|现在|目前|这个|正在播放的|这张|本)/,'').replace(/的$/,'')
   const recentList=recentPlaylist()
   const ownerDefault=me?.lists?.[0]&&validID(me.lists[0].id)?{uid:me.uid,id:String(me.lists[0].id),name:me.lists[0].name}:null
   if(!scopeKey){
    return {playlistSong:{query:picked.query,explicit:false,recent:recentList,ownerDefault},spoken:text,preempt:true}
   }
   let person=null,sub=''
   if(/^我(?:的|$)/.test(scopeKey)||(me?.lists||[]).some(l=>scopeKey.startsWith('我')&&norm(l.name).replace(/歌单$/,'')===scopeKey.slice(1))){
    sub=scopeKey.slice(1).replace(/^的/,'').replace(/^默认$/,'')
    if(!me||!(me.lists||[]).length){
     if(!sub)return {playlistSong:{query:picked.query,explicit:false,preferOwnerFirst:true,aliasKey:'我的歌单',recent:recentList,ownerDefault:null},spoken:text,preempt:true}
     return reply(me?me.name+'还没有绑定歌单。':'请先在成员管理中绑定你的身份。')
    }
    person=me
   }else if(/^[他她](?:的|$)/.test(scopeKey)){
    if(!recent)return reply('你指的是谁？请说成员的自定义名称。')
    person=recent;sub=scopeKey.slice(1).replace(/^的/,'').replace(/^默认$/,'')
   }else{
    let hit=matchMember(people,names,scopeKey)
    if(!hit.m&&!hit.ambiguous){
     for(const cand of people){
      for(const l of cand.lists||[]){
       const lt=norm(l.name).replace(/歌单$/,'')
       if(lt&&scopeKey.length>lt.length&&scopeKey.endsWith(lt)){
        const mHit=matchMember([cand],names,scopeKey.slice(0,-lt.length))
        if(mHit.m){hit={...mHit,sub:lt};break}
       }
      }
      if(hit.m)break
     }
    }
    if(hit.ambiguous)return reply('有几位成员名字读音相近，请用不同的别名再说一次。')
    if(hit.m){
     person=hit.m;sub=hit.sub??scopeKey.slice(hit.n.length).replace(/^的/,'').replace(/的$/,'').replace(/^默认$/,'')
    }else{
     const ownList=me?.lists?.find(l=>norm(l.name).replace(/歌单$/,'')===scopeKey)
     if(ownList&&validID(ownList.id)){
      const pl={uid:me.uid,id:String(ownList.id),name:ownList.name}
      return {playlistSong:{query:picked.query,explicit:true,playlist:pl},playlist:pl,spoken:text,preempt:true}
     }
     return reply('没有匹配的成员，请说绑定的完整名称或别名。')
    }
   }
   const lists=person.lists||[]
   if(!lists.length)return reply(person.name+'还没有绑定歌单。')
   const list=sub?lists.find(l=>norm(l.name).replace(/歌单$/,'')===sub):lists[0]
   if(!list||!validID(list.id))return reply('没找到这个歌单。可以先问有哪些歌单。')
   const pl={uid:person.uid,id:String(list.id),name:list.name}
   return {playlistSong:{query:picked.query,explicit:true,playlist:pl},playlist:pl,spoken:text,preempt:true}
  }
  if(/什么是|为什么|如何|怎么|介绍|解释|推荐/.test(q))return /绑定|填写|设置/.test(q)?reply('在成员与歌单里选择成员，填写名称和网易云歌单链接后保存。'):null
  if(/(?:不要|取消|别放|别播|不播放|不想|不用|怎么|如何|创建|添加|删除|介绍|解释|为什么|假如|如果|推荐|什么是|有没有办法|能否|是否|能不能绑定)/.test(q))return reply('没有操作歌单。绑定和修改请在成员管理里完成。')
  if(/随机播放.*歌单|歌单.*随机播放/.test(q)&&!/一首|抽一|挑一/.test(q))return reply('要随机播放整张歌单，请先点播歌单，再说开启随机播放。只听一首可以说，从歌单里随机放一首。')
  if(/(?:这个|当前|刚才的)歌单是谁的/.test(q))return reply(lastList&&now()-lastList.time<1800000&&read(lastList.uid)?'最近请求的是'+read(lastList.uid).name+'的'+lastList.name+'歌单，实际播放状态未知。':'还没有本次连接的歌单记录。')
  const asking=/有哪些|有什么|有几个|列出|查看|看看|叫什么|有哪些|都有什么|哪几个/.test(q)
  const play=/放|播放|点播|切到|换|听|来一首|随机|整点|整一首|来点|播一下/.test(q)
  if(!asking&&!play)return reply('要播放谁的歌单？可以说，播放我的歌单。')
  const subject=q.replace(/^(?:请你?|麻烦你?|你能不能|能帮我|可以|能不能|给大家|给我|帮我|现在|下一首|播放一下|播放|放一下|放|来一首|点播|整点|整一首|来点|我想听|我要听|听|从|在|切到|换一个|换成|随机|播一下|列出|看看|查看)+/,'').replace(/歌单.*$/,'').replace(/(?:有哪些|有什么|有几个|哪几个|都有什么)$/,'')
  let person,rest=subject
  if(/^我(?:的|$)/.test(subject)){person=me;rest=subject.slice(1)}
  else if(/^[他她](?:的|$)/.test(subject)){
   person=recent;rest=subject.slice(1)
   if(!person)return reply('你指的是谁？请说成员的自定义名称。')
  }else if(!subject||subject==='默认'){person=me;rest=''}
  else{
   const hit=matchMember(people,names,subject)
   if(hit.ambiguous)return reply('有几位成员名字读音相近，请用不同的别名再说一次。')
   if(!hit.m)return reply('没有匹配的成员，请说绑定的完整名称或别名。')
   person=hit.m;rest=subject.slice(hit.n.length)
  }
  if(!person)return reply('请先在成员管理中绑定你的身份。')
  const lists=person.lists||[]
  if(!lists.length)return reply(person.name+'还没有绑定歌单。')
  if(asking){
   lastPerson={uid:person.uid,time:now()}
   return reply(person.name+'有'+lists.length+'个歌单，分别是'+lists.map(l=>l.name).join('、')+'。')
  }
  const title=rest.replace(/^的/,'').replace(/的$/,'').replace(/^默认$/,'')
  let list=title?lists.find(l=>norm(l.name).replace(/歌单$/,'')===title):lists[0]
  if(/换一个/.test(q)&&!title){
   if(lists.length<2)return reply('目前只有一个歌单。')
   list=lists[(lists.findIndex(l=>lastList?.uid===person.uid&&l.id===lastList.id)+1)%lists.length]
  }
  if(!list||!validID(list.id))return reply('没找到这个歌单。可以先问有哪些歌单。')
  let command='!gd https://music.163.com/playlist?id='+list.id
  if(/一首|随机|抽一|挑一/.test(q)){
   try{
    const id=await random(list.id)
    if(!validID(id))throw Error()
    command=(q.includes('下一首')?'!wn ':'!w ')+'https://music.163.com/song?id='+id
   }catch{return reply('读取歌单失败，请检查是否公开、是否有可播放的歌曲。')}
  }
  return {command,playlist:{uid:person.uid,id:list.id,name:list.name}}
 }
 function commit(r){
  if(r.playlist){lastList={...r.playlist,time:now()};if(r.playlist.uid)lastPerson={uid:r.playlist.uid,time:now()}}
 }
 return {read,resolve,reset,commit,recentPlaylist}
}
