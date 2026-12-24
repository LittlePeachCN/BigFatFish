// Offline reproducible fixture. No TS connection, HTTP calls, or personal data.
import {performance} from 'node:perf_hooks'
import assert from 'node:assert/strict'
import {createPicker,row} from './original.mjs'
import {musicContext} from './music-context.mjs'
const wait=()=>new Promise(done=>setTimeout(done,20))
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]
const rows=Array.from({length:8},(_,i)=>row({id:120+i,name:'晴天',artists:[{name:'周杰伦'}],album:{name:'叶惠美'}}))
const samples=[]
for(let run=0;run<5;run++){
 let requests=0,models=0
 const picker=createPicker({},()=>{},{
  search:async()=>structuredClone(rows),
  think:async(k,s,d)=>{models++;return d.candidates?{index:0}:{title:'晴天',artist:'周杰伦'}},
  popularity:async ids=>{requests++;await wait();return new Map(ids.map(id=>[id,{pop:75}]))},
  commentTotal:async id=>{requests++;await wait();return Number(id)},
  redCount:async id=>{requests++;await wait();return Number(id)}
 })
 const times=[]
 for(let i=0;i<6;i++){
  const t=performance.now()
  const cmd=await picker({query:'播放周杰伦的晴天'})
  assert.match(cmd,/id=127$/)
  times.push(performance.now()-t)
 }
 assert.equal(models,12)
 samples.push({cold:times[0],repeat:median(times.slice(1)),requests})
}
const m=musicContext()
for(let i=0;i<80;i++)m.submit('u'+i,{track:rows[i%8]},'成员'+i)
const t=performance.now()
for(let i=0;i<2000;i++){
 m.tracker.tick()
 if(m.changed?m.changed():true)JSON.stringify(m.overview())
}
console.log(JSON.stringify({coldMs:median(samples.map(x=>x.cold)),repeatMs:median(samples.map(x=>x.repeat)),readsPerSix:samples[0].requests,idle2000ms:performance.now()-t}))
