import {WINDOW_MS} from './voice.mjs'
const clean=s=>s.normalize('NFKC').trim().replace(/^[，,。.!！?？、:：\s]+|[，,。.!！?？、\s]+$/gu,'')
const controls=[
 [/^(切歌|切了吧?|切一下|下一首歌?|切下一首|换一首歌?|跳过这首歌?|跳过|这首不好听换一首)$/,'!x'],
 [/^(上一首歌?|切上一首|回到上一首)$/,'!s'],
 [/^(暂停(一下|播放)?|别放了|停一下|停止播放)$/,'!stop'],
 [/^(继续(播放)?|恢复播放)$/,'!go'],
 [/^(现在放的是什么歌|这是什么歌|现在什么歌|当前播放信息|当前歌曲|歌名)$/,'!now'],
 [/^(随机漫游|随便放点歌|随便放一首|私人漫游)$/,'!fm']
]
const modes=['单曲循环','顺序播放','循环播放','随机播放','随机循环']
export function playbackMode(text){
 if(typeof text!=='string'||text.length>180||/[\p{C}]/u.test(text))return
 let s=text.normalize('NFKC').replace(/[，,。.!！?？、：:\s]/gu,'').replace(/^大肥鱼/,'')
 s=s.replace(/^(?:请你?|麻烦你?|你能不能|你可以|能不能|可不可以|能否|可以|帮我|给我|给大家|现在|我想要?|我要|让超级歌姬|把|将)+/,'')
   .replace(/(?:一下)?(?:好吗|可以吗|行吗|吧|吗|啊|呀|谢谢)?$/,'')
 const action=/^(?:切换|切|更改|改|调整|调|换|设置|设|开启|打开|启用|使用|变|转|开|用)(?:一下)?(?:成|为|到|回|下)?/
 const target=/^(?:当前的?|现在的?|这个|正在播放的|我的)?(?:播放列表|列表|歌单|队列|歌曲)?(?:的)?(?:播放模式|播放方式|播放顺序|循环模式|模式)?/
 const explicit=action.test(s)||target.exec(s)[0].length>0||s.endsWith('模式')
 s=s.replace(action,'').replace(target,'').replace(action,'').replace(/^(?:为|成|到)/,'').replace(/模式$/,'').replace(/^列表(?=随机|顺序)/,'')
 const aliases=new Map([['列表循环','循环播放'],['列表循环播放','循环播放'],['循环列表','循环播放'],['单曲循环播放','单曲循环'],['这首歌一直循环','单曲循环'],['随机循环播放','随机循环'],['随机顺序播放','随机播放'],['按顺序播放','顺序播放'],['依次播放','顺序播放'],['打乱播放','随机播放'],['打乱顺序播放','随机播放']])
 if(explicit){aliases.set('随机','随机播放');aliases.set('顺序','顺序播放');aliases.set('循环','循环播放')}
 const mode=aliases.get(s)||s
 if(modes.includes(mode))return {command:'!mode '+mode}
}

const tags=['开车','下雨','睡觉','深夜','打游戏','学习','动漫','明日方舟','星际拓荒','赛博朋克2077','赛博朋克边缘行者','路人女主','放松','摇滚','粤语','日语','英文','钢琴','主题曲','片头曲','片尾曲','插曲','伤感','欢快','经典','周杰伦','陈奕迅','林俊杰','游戏原声','动漫原声','电子音乐','流行','说唱','轻音乐','随机推荐']
export function song(prefix,value){
 if(!['w','wn','b','bn'].includes(prefix)||typeof value!=='string'||/[\p{C}！!|;；<>[\]\\/]/u.test(value))return ''
 const s=clean(value).replace(/\s+/g,' ')
 return s.length<=70 && /[\p{L}\p{N}]/u.test(s)&& !/https?:|www\./i.test(s)?'!'+prefix+' '+s:''
}
export function parse(input,aliases={}){
 if(typeof input!=='string'||input.length>120||/[\p{C}]/u.test(input))return {}
 let s=clean(input).replace(/^(请你|请|麻烦你|麻烦)?(帮我|给我|给大家)?/,'').replace(/(吧|呀|啊|好吗|谢谢)$/,'').trim()
 const key=s.replace(/[，,\s。]/g,'')
 for(const [re,command] of controls)if(re.test(key))return {command}
 if(/清空|删除|清除/.test(key))return {} // Shared queue is protected in v0.1
 const mode=playbackMode(key)
 if(mode)return mode
 const alias=key.replace(/^(播放|打开|开启|放一下|放)/,'')
 if(Object.hasOwn(aliases,alias)){
   const line=aliases[alias]
   if(typeof line==='string' && /^!(?:(?:gd|zj|w|wn) https:\/\/(?:[a-z0-9-]+\.)*music\.163\.com\/|(?:scj|b|bn) https:\/\/(?:([a-z0-9-]+\.)*bilibili\.com|b23\.tv)\/)[^\s!|<>\p{C}]{1,500}$/u.test(line))return {command:line}
   return {}
 }
 if(/歌单|收藏夹|专辑|不想听|不要|别放|别播|不听|别点|取消|http|!/.test(s))return {}
 s=s.replace(/^(下一首|插播|插队)?[,，\s]*(?:我(?:现在)?要听|我现在想听|要听)[,，\s]*/,'$1想听')
 const next=/^(下一首|插播|插队)/.test(s), bilibili=/[bB哔]\s*站|哔哩哔哩/.test(s)
 const prefix=(bilibili?'b':'w')+(next?'n':'')
 if(!next&&!bilibili&&!/^(放|播|来|点|搜|我?想听|推荐|找|听|在网易云)/.test(s))return {}
 const subject=key.replace(/[《》·:：]/g,'').replace(/赛博朋克(二零七七|二〇七七|两千零七十七)/,'赛博朋克2077')
 const topic=tags.filter(t=>subject.includes(t)).slice(0,4)
 if(/推荐|适合|那首|那个|随便|来点|主题曲|插曲|片头曲|片尾曲|的歌曲?$|赛博朋克2077$/.test(subject)){
   if(topic.length)return {topic,prefix}
   if(!bilibili&&/^(推荐|随机推荐)(一首)?(歌|歌曲)?$/.test(subject))return {topic:['随机推荐'],prefix}
 }
 s=s.replace(/^(下一首|插播|插队)[,，\s]*/,'').replace(/在?(?:[bB哔]\s*站|哔哩哔哩|网易云音乐|网易云)的?/g,'').trim()
 s=s.replace(/^(我?想听|播放|点播|放|播|听|来|搜一下|搜索|搜|点|找一下|找)/,'').replace(/^\s*(一首歌叫|一首|一下|个|首)/,'').trim()
 const whole=/^[《「]|^(?:没有|沒有|不曾|永远不会|無法|无法)/.test(s)
 s=s.replace(/^[《「]|[》」]$/g,'')
 if(!whole)s=s.replace(/^([\u4e00-\u9fff]{2,5})的《?(.+)$/,'$1 $2')
 return {command:song(prefix,s)}
}
export class Gate{
 constructor(aliases={}){this.aliases=aliases;this.wait=new Map();this.last=new Map();this.repeat=new Map()}
 hear(uid,raw,t=Date.now()){
   if(!uid||!raw||/[\r\n]/.test(raw))return {}
   let s=clean(raw),called=/^大\s*肥\s*鱼/.test(s)
   if(!called&&!(this.wait.get(uid)>t))return {}
   this.wait.delete(uid)
   if(called)s=clean(s.replace(/^大\s*肥\s*鱼/,''))
   if(called&&!s){this.wait.set(uid,t+WINDOW_MS);return {waiting:true}}
   return parse(s,this.aliases)
 }
 permit(uid,cmd,t=Date.now()){
   if(!cmd||t-(this.last.get(uid)??-Infinity)<5000||t-(this.repeat.get(cmd)??-Infinity)<8000||t-(this.global??-Infinity)<1200)return false
   this.last.set(uid,t);this.repeat.set(cmd,t);this.global=t
   for(const m of [this.repeat,this.last,this.wait])for(const [k,v] of m)if(t-v>10000)m.delete(k)
   return true
 }
}
export function eligible(v,me,peer,music,channel,target,qa=false){
 return Boolean(target && channel===target && peer && (music||qa) && !v.whisper && v.clientID!==me && peer.uid && peer.uid!==music && peer.name!=='超级歌姬' && !['大肥鱼','大肥鱼·音乐','大肥鱼-音乐','DeepSpeak','DeepSpeak·音乐'].includes(peer.name))
}


