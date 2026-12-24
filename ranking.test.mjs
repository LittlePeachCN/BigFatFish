import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createPicker,row} from './original.mjs'
import {route} from './answers.mjs'
function song(id,artist,redCount,playCount,pop=80){
 return row({id,name:'晴天',artists:[{name:artist}],redCount,playCount,pop,album:{playCount:999999}})
}
const tracks=[song(1,'周杰伦',800,500),song(2,'翻唱者',200,8000),song(3,'其他人',9000,90000)]
async function run(q,rows=tracks,index=0){
 const inputs=[]
 const picker=createPicker({key:'mock',ai:false},()=>{},{
  think:async(k,p,data)=>{
   inputs.push(data)
   if(data.versions)return {unrelated:rows.length===3?[2]:[]}
   if(data.ranking||data.candidates)return {index}
   return {title:'晴天',artist:'周杰伦'}
  },search:async()=>rows,redCount:async()=>null,popularity:async()=>new Map()})
 return {url:await picker(route(q)),inputs}
}
test('原唱优先，热门翻唱不会抢走原版',async()=>{
 assert.match((await run('放晴天')).url,/id=1$/)
})
test('播放偏好不当成作品名，保留插队，排除同名曲，阻止模型选低播放',async()=>{
 const {url,inputs}=await run('下一首放晴天播放量最高的版本')
 assert.equal(inputs[0].clue,undefined)
 assert.equal(url,'!wn https://music.163.com/song?id=2')
 assert.deepEqual(inputs.at(-1).ranking.map(x=>[x.plays,x.hearts,x.pop]),[[500,800,80],[8000,200,80]])
})
test('多个原唱录音向模型传递指标',async()=>{
 const result=await run('播放晴天',[tracks[0],song(4,'周杰伦',900,2000)],1)
 assert.equal(result.inputs.at(-1).candidates[1].plays,2000)
 assert.match(result.url,/id=4$/)
})
test('红心优先与播放优先分开',async()=>{
 assert.match((await run('放晴天红心最多的版本',tracks,1)).url,/id=1$/)
})
test('缺失播放量不冒用专辑播放数',async()=>{
 const result=await run('播放晴天听得最多的版本',[tracks[0],song(4,'乙',2000,null)])
 assert.equal(result.inputs.at(-1).ranking[1].plays,null)
 assert.match(result.url,/id=4$/)
})
