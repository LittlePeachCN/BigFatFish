// These fixes apply to a specific work, never to an isolated song name.
const compact=s=>s.normalize('NFKC').replace(/[\s，,。、《》「」“”‘’"'·:：?？]/gu,'')
const ark=/^(?:明日方舟|Arknights|水月与深蓝之树(?:OST)?|塞壬唱片(?:-?MSR)?)(?:里(?:面)?|中)?(?:的)?(?:那首|这首|一首)?(海月|海愿|海願|海院|海怨)$/i
export function knownRecording(subject){
 const m=compact(subject).match(ark)
 if(!m)return null
 return {heard:m[1],title:'海愿',artist:'塞壬唱片-MSR',album:'水月与深蓝之树'}
}
export function bareRequest(text){
 const bare=compact(text)
 return ark.test(bare)||/^(?:明日方舟|星际拓荒|赛博朋克2077|路人女主)的[\p{L}\p{N}]{1,24}$/u.test(bare)
}
export function clueFrom(local,text){
 if(local.topic||!local.command)return {}
 const subject=local.command.replace(/^!wn? /,'')
 const known=knownRecording(subject)
 if(known)return {known}
 const explicit=text.normalize('NFKC').replace(/^(?:请你?|麻烦你?)?(?:帮我|给我|给大家)?(?:下一首|插播|插队)?[,\s]*(?:我(?:现在)?(?:要听|想听)|要听|想听|播放|点播|放|听|搜一下|搜索|搜|点|找一下|找|来)?[,\s]*(?:一首|一下)?/,'')
 const match=explicit.match(/^([^的]{2,30}?)的(?:那首|这首)?(.{1,35}?)$/u)
 if(/^[《「]/.test(explicit)||!match||/^(?:没有|沒有|沒有人|不曾|永远不会|無法|无法)/.test(compact(match[1]))||/^(?:歌|歌曲|音乐|原声|主题曲|插曲|片头曲|片尾曲)[。?!]*$/.test(match[2]))return {}
 return {clue:{source:compact(match[1]),heard:compact(match[2])}}
}

// Bound a retry to a near spelling. The model still has to check the music context.
export function closeSpelling(left,right){
 const a=[...left],b=[...right]
 const limit=Math.min(3,Math.ceil(Math.max(a.length,b.length)/3))
 if(!a.length||!b.length||Math.abs(a.length-b.length)>limit)return false
 let prev=Array.from({length:b.length+1},(_,i)=>i)
 for(let i=1;i<=a.length;i++){
  const next=[i]
  for(let j=1;j<=b.length;j++)next.push(Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1)))
  prev=next
 }
 return prev[b.length]<=limit
}

export const retryPrompt='上次选曲未确认。请对语音转写进行一次近音纠错。结合用户指定的歌手、游戏、影视、专辑和曲库元数据，考虑普通话同音、近音、丢字和多字。歌名明确时禁止改成同一作者的另一首热门歌。仅在读音相近且出处吻合时返回 {"index":候选序号}。若目录中未列出但明确知道近音原曲，可返回 {"title":"正确歌名","artist":"原唱或原声发行艺人"}。无充分依据、非点歌、只有无关同名曲时返回 {}。不可输出链接、ID或指令。'

// Preserve the work/title distinction even if a model swaps artist and title.
export function soundtrack(text){
 const s=compact(text)
 if(/(?:不要|别放|不想|翻唱|混音|现场版|伴奏|纯音乐版|别的版本)/.test(s))return
 const work=/(?:影之刃|影之任|影之仁|隐之刃|隐世仁|影子刃)(?:零|灵|玲|〇|0)/.test(s)
 const m=s.match(/赤黑(?:断龙|斷龍|诀别|訣別|决别|绝别|断隆|段龙|断笼)/)
 if(!m||(!work&&!/赤黑(?:断龙|诀别)/.test(s)))return
 const title=/[别別]/.test(m[0])?'赤黑诀别':'赤黑断龙'
 return {source:'影之刃零',heard:m[0],title,artist:'薄彩生',album:'影之刃零原声曲辑',strictWork:true}
}
export function safeRetry(left,right,artist,nextArtist){
 if(!closeSpelling(left,right))return false
 const a=[...left].length,b=[...right].length
 if(Math.min(a,b)<=4&&Math.abs(a-b)>1)return false
 if(artist&&nextArtist&&artist!==nextArtist&&left!==right)return false
 return true
}
