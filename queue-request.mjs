// Internal player only. Preserve the external bot's command grammar.
export function queueRequest(raw){
 if(typeof raw!=='string'||raw.length>180||/[\p{C}]/u.test(raw))return {}
 const s=raw.trim().replace(/^大\s*肥\s*鱼[，,、\s]*/,'').replace(/^(?:请你?|麻烦你?|帮我|给我)+/,'').replace(/[。！!，,\s]+$/,'').replace(/(?:一下|吧|谢谢)$/,'').trim()
 const k=s.replace(/[，,、\s]/g,'')
 const clear=/^(?:清空(?:一下)?(?:当前的?|现在的|本地)?(?:歌单|播放列表|播放队列|待播队列|队列)|把(?:当前的?|现在的|本地)?(?:歌单|播放列表|播放队列|队列)(?:清掉|清空)|把所有歌都删了)$/
 if(clear.test(k)||/^(后面的歌都不要了|这首歌?放完就别放了|播完这首就停)$/.test(k))return {command:'clear'}
 const tail=k.replace(/^停止播放(?:并且|并|然后|再)?/,'')
 if(tail!==k&&(clear.test(tail)||tail==='清空'))return {command:'stop'}
 if(/^(重新洗牌|重新打乱(?:播放顺序|歌单|播放列表|队列))$/.test(k))return {command:'reshuffle'}
 const next=s.match(/^(?:下一首(?:歌)?[，,\s]*(?:播放|放|播|点播|我想听|听)|插队(?:播放)?)[，,\s]*(.+)$/)
 if(next)return {when:'next',text:'播放'+next[1]}
 const add=s.match(/^(?:把|将)?(.+?)(?:加入|添加到|加到)(?:播放列表|待播队列|队列)(?:末尾)?$/)
 if(add)return {when:'tail',text:'播放'+add[1]}
 if(/^(?:播放|点播|放一首|我想听|想听|我要听).+/.test(s))return {when:'now'}
 const now=s.match(/^插播(?:一首)?(.+)$/)
 if(now)return {when:'now',text:'播放'+now[1]}
 return {}
}
export function queueDelivery(req,cmd){
 const next=req.when==='next'||(!req.when&&cmd.startsWith('!wn '))
 return {cmd:next?cmd.replace(/^!w /,'!wn '):cmd.replace(/^!wn /,'!w '),preempt:!next&&req.when!=='tail',tail:req.when==='tail'}
}