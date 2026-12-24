import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {preferenceCommand,songPrefs,preferenceBridge} from './song-prefs.mjs'
import {createPicker} from './original.mjs'
const goal={title:'归途',artist:'南风'}
const track=(id,artist='南风')=>({id:String(id),title:'归途',artists:[artist],album:'暮色',more:''})
const rule=(owner,songId)=>({owner,songId:String(songId),title:'归途',artist:'南风',album:'暮色',song:'归途',work:'',avoid:false})
const entry={uid:'a',item:{goal,track:track(10)}}
test('明确口令才写入，疑问句、否定句和普通点歌不误触发',()=>{
 for(const [text,expected] of [['以后这首歌都放这个版本','pin'],['记住这个原版','original'],['以后不要放刚才那个翻唱','avoid'],['取消版本偏好','clear'],['重新搜索','fresh'],['以后不要放这个版本','avoid']])assert.equal(preferenceCommand(text),expected)
 for(const text of ['能不能记住这个版本','不要记住这个原版','播放归途','重新搜索天气','你会取消版本偏好吗'])assert.equal(preferenceCommand(text),undefined)
})
test('个人、频道、近期确认、实时搜索依序生效，UID 与频道独立',()=>{
 let t=0
 const cfg={songPrefs:[rule('*',11),rule('a',12)]},p=songPrefs(cfg,()=>t)
 const get=uid=>p.lookup(uid,goal,'播放归途').rule?.songId
 p.confirmed(entry)
 assert.equal(get('a'),'12');assert.equal(get('b'),'11')
 assert.ok(!songPrefs({}).lookup('a',goal,'播放归途').rule)
 cfg.songPrefs=[]
 assert.equal(get('a'),'10');assert.equal(get('b'),undefined)
 t=1800000;assert.equal(get('a'),undefined)
})
test('临时原唱、现场、热门、重新搜索、指定歌手和不同出处不套用旧偏好',()=>{
 const p=songPrefs({songPrefs:[rule('a',10)]})
 for(const q of ['播放归途原唱','播放归途现场版','播放归途最热门的'])assert.ok(!p.lookup('a',goal,q).rule)
 assert.ok(!p.lookup('a',goal,'播放归途',{fresh:true}).rule)
 assert.ok(!p.lookup('a',{...goal,artist:'北海'},'播放北海的归途').rule)
 assert.ok(!p.lookup('a',{...goal,source:'晨曦'},'播放晨曦的归途').rule)
})
test('不跨用户修改，试运行不写入，保存失败不谎报',async()=>{
 let calls=0
 const p=songPrefs({saveSong:async()=>{calls++;return false}})
 assert.match((await p.command('pin','b',entry,'',true)).localAnswer,/本人/)
 assert.match((await p.command('pin','a',entry,'',false)).localAnswer,/试运行/)
 assert.match((await p.command('avoid','a',entry,'刚才那个翻唱',true)).localAnswer,/不符/)
 assert.equal(calls,0)
 assert.match((await p.command('pin','a',entry,'',true)).localAnswer,/未能/)
 assert.equal(calls,1)
})
test('桌面同步回执后生效，重新载入后按歌名取消',async()=>{
 const input=new EventEmitter(),cfg={}
 cfg.saveSong=preferenceBridge(input,(type,{key,rule,action})=>{
  assert.equal(type,'song_edit')
  input.emit('line',JSON.stringify({v:1,type:'song_sync',key,ok:true,items:action==='set'?[rule]:[]}))
 },cfg)
 const p=songPrefs(cfg)
 assert.match((await p.command('pin','a',entry,'',true)).localAnswer,/已记住/)
 const again=songPrefs(cfg)
 assert.equal(again.lookup('a',goal,'播放归途').rule.songId,'10')
 assert.match((await again.command('clear','a',null,'取消《归途》的版本偏好',true)).localAnswer,/已清除/)
 assert.deepEqual(cfg.songPrefs,[])
})
test('先分析再验证指定录音，不向 DS 传 UID，保留插队',async()=>{
 const p=songPrefs({songPrefs:[rule('private-uid',10)]}),events=[]
 const picker=createPicker({},()=>{},{think:async(k,s,d)=>{assert.ok(!JSON.stringify(d).includes('private-uid'));events.push('ds');return goal},lookupRecording:async id=>{events.push(id);return [track(id)]},search:async()=>assert.fail()})
 const r={query:'播放归途',prefix:'wn',lookupPreference:(g,q)=>p.lookup('private-uid',g,q)}
 assert.equal(await picker(r),'!wn https://music.163.com/song?id=10')
 assert.deepEqual(events,['ds','10']);assert.match(r.basis,/个人/)
})
test('错录音详情回退实时搜索，已排除的录音不能作为候选',async()=>{
 const p=songPrefs({songPrefs:[rule('a',10),{...rule('a',11),avoid:true}]})
 const picker=createPicker({},()=>{},{think:async(k,s,d)=>d.candidates?{index:0}:goal,lookupRecording:async()=>[track(10,'其他')],search:async()=>[track(11),track(12)]})
 const r={query:'播放归途',lookupPreference:(g,q)=>p.lookup('a',g,q)}
 assert.equal(await picker(r),'!w https://music.163.com/song?id=12')
 assert.deepEqual(r.candidates.map(x=>x.id),['12'])
})
