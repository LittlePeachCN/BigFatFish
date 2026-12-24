import {readFileSync} from 'node:fs'
const table=readFileSync(new URL('./han.txt',import.meta.url),'utf8').trim().split(' ')
if(table.length!==27648)throw Error('本地拼音表损坏')
const surnames={单:'shan',解:'xie',区:'ou',仇:'qiu',曾:'zeng',查:'zha',翟:'zhai',尉:'wei',缪:'miao',朴:'piao',乐:'yue'}
function sound(c,i){
 const s=(i===0&&surnames[c])||table[c.codePointAt(0)-0x3400]||c
 return s.normalize('NFD').replace(/u\u0308/g,'v').replace(/\p{M}/gu,'')
}
const fold=s=>s.replace(/^([zcs])h/,'$1').replace(/^l/,'n').replace(/([aei])ng$/,'$1n')
function rank(a,b){
 if(a===b)return 0
 if(a.length!==b.length||!/^\p{Script=Han}+$/u.test(a+b))return Infinity
 let near=0
 for(let i=0;i<a.length;i++){
  if(a[i]===b[i])continue
  const x=sound(a[i],i),y=sound(b[i],i)
  if(x===y)continue
  if(a.length<2||fold(x)!==fold(y)||++near>1)return Infinity
 }
 return 1+near
}
export function matchMember(people,names,subject){
 const hits=[]
 for(const m of people){
  for(const n of names(m)){
   if(subject.length!==n.length&&subject[n.length]!=='的')continue
   const score=rank(subject.slice(0,n.length),n)
   if(Number.isFinite(score))hits.push({m,n,score})
  }
 }
 const best=hits.sort((a,b)=>a.score-b.score||b.n.length-a.n.length)[0]
 if(!best)return {}
 if(hits.some(x=>x.m.uid!==best.m.uid&&x.score<=Math.max(1,best.score)))return {ambiguous:true}
 return best
}

// Only a hint for a verified artist's correction shortlist.
function englishKey(s){
 return s.replace(/ph/g,'f').replace(/ck/g,'k').replace(/c(?=[aou])/g,'k').replace(/qu/g,'kw').replace(/ght/g,'t').replace(/(.)\1+/g,'$1').replace(/[aeiouy]+/g,'a').replace(/a$/,'')
}
export function sameSound(a,b){
 if(a.length<3||b.length<3)return false
 if(/^[a-z]+$/.test(a+b))return Math.min(a.length,b.length)>=6&&Math.abs(a.length-b.length)<=2&&englishKey(a)===englishKey(b)
 return rank(a,b)<=2
}
