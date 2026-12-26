import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {noteBridge} from './persona.mjs'
import {events} from './events.mjs'
import {deepseek,observe,withJob,inFlight,taskSignal} from './services.mjs'
const work=(id,signal,fn)=>withJob({id,signal},fn)
test('IPC messages are versioned; log text cannot become a state or command',()=>{
 const lines=[]
 const {log,emit}=events(true,x=>lines.push(x))
 log('已唤醒\n{"type":"note","text":"test"}')
 emit('state',{state:'wake',slot:7,message:'随意修改的文本'})
 assert.equal(lines.length,2)
 assert.equal(JSON.parse(lines[0]).type,'log')
 assert.equal(JSON.parse(lines[1]).slot,7)
 assert.equal(JSON.parse(lines[1]).v,1)
})
test('structured note acknowledgement is tied to the generated request ID',async()=>{
 const source=new EventEmitter(),out=[]
 const save=noteBridge(source,events(true,s=>out.push(JSON.parse(s))).log)
 const p=save('喜欢爵士乐')
 assert.equal(out[0].type,'note')
 source.emit('line',JSON.stringify({v:1,type:'note_ack',id:'mismatch',ok:false}))
 source.emit('line',JSON.stringify({v:1,type:'note_ack',id:out[0].key,ok:true}))
 assert.equal(await p,true)
})
test('metrics are correlated across concurrent tasks without keys or prompts',async()=>{
 const stats=[]
 observe((type,event)=>{if(type==='api_end')stats.push(event)})
 await Promise.all([4,5].map(id=>work(id,new AbortController().signal,async()=>{
  const result=await deepseek('chat','private-key',{body:'private-question'},async(url,opts)=>{
   assert.equal(opts.headers.Authorization,'Bearer private-key')
   return Response.json({usage:{total_tokens:id+12}})
  })
  assert.equal((await result.json()).usage.total_tokens,id+12)
 })))
 assert.equal(stats.length,2)
 assert.ok(stats.every(e=>e.tokens===e.id+12&&e.attempt===1))
 assert.doesNotMatch(JSON.stringify(stats),/private/)
 observe(()=>{})
})
test('one retry for transient search errors; no resubmission of generation, ASR or billing errors',async()=>{
 for(const [kind,status,expected] of [['search',503,2],['search',502,2],['search',429,1],['chat',503,1],['music',502,1],['asr',504,1],['tts',403,1],['planner',402,1]]){
  let calls=0
  const r=await deepseek(kind,'dummy',{},async()=>{calls++;return new Response(null,{status,headers:{'retry-after':'0'}})})
  assert.equal(calls,expected)
  assert.equal(r.status,status)
 }
})
test('cancellation during backoff stops retry and propagates to dependent I/O',async()=>{
 const ctrl=new AbortController()
 let calls=0
 await work(12,ctrl.signal,async()=>{
  const nested=taskSignal(AbortSignal.timeout(1000))
  const p=deepseek('search','x',{},async()=>{calls++;return new Response(null,{status:503})})
  setTimeout(()=>ctrl.abort(),10)
  await assert.rejects(p,{name:'AbortError'})
  assert.ok(nested.aborted)
 })
 assert.equal(calls,1)
})
test('only identical concurrent reads inside the same job are merged',async()=>{
 let calls=0
 const run=async()=>++calls
 await Promise.all([1,2].map(id=>work(id,new AbortController().signal,async()=>{
  const [a,b]=await Promise.all([inFlight('A',run),inFlight('A',run),inFlight('B',run)])
  assert.equal(a,b)
  await inFlight('A',run)
 })))
 assert.equal(calls,6)
})
import {createAnswers} from './answers.mjs'
for(const scenario of ['ok','disabled','failed','sensitive','dry'])test('dashboard conversation '+scenario,async()=>{
 const result=[]
 const bot=createAnswers({talkHistory:scenario!=='disabled'},scenario==='dry'?'dry':'live',events(true,s=>result.push(JSON.parse(s))).log,assert.fail,async()=>{if(scenario==='failed')throw Error()})
 const job={source:'text',speaker:'成员8',label:'阿伟',uid:'private-uid',signal:new AbortController().signal,crowded:()=>false,enter:async()=>{}}
 await bot.speak(scenario==='sensitive'?'我的验证码':'我是谁',()=>true,{job,localAnswer:'你是阿伟。'})
 const turns=result.filter(x=>x.type==='conversation')
 assert.equal(turns.length,scenario==='ok'?1:0)
 if(turns.length){
  assert.equal(turns[0].label,'阿伟')
  assert.equal(turns[0].text,'你是阿伟。')
  assert.doesNotMatch(JSON.stringify(turns),/private-uid/)
 }
})
import {scheduler} from './queue.mjs'
import {musicRecord} from './activity.mjs'
import {inspect} from './diagnostics.mjs'
test('operator pause, clear waiting, resume and abort active job',async t=>{
 const updates=[]
 const q=scheduler({valid:()=>true,fast:()=>false,parallel:1,log:{emit:(type,x)=>updates.push([type,x])},
 run:j=>new Promise(resolve=>j.signal.addEventListener('abort',resolve,{once:true}))})
 t.after(()=>q.drop())
 const add=uid=>q.submit({uid,text:'test',label:'member'})
 const a=add('a'),b=add('b')
 await new Promise(resolve=>setImmediate(resolve))
 q.manage('pause')
 assert.equal(add('c'),undefined)
 q.manage('clear')
 assert.equal(b.signal.aborted,true)
 assert.equal(a.signal.aborted,false)
 assert.equal(q.size(),1)
 q.manage('resume')
 assert.ok(add('c'))
 q.manage('cancel',a.id)
 assert.equal(a.signal.aborted,true)
 assert.ok(updates.some(([k,x])=>k==='queue_state'&&x.paused))
})
test('music detail keeps selected track, unknown metrics, and hides credentials',()=>{
 const tracks=Array.from({length:40},(_,id)=>({id,title:'Song',hearts:0}))
 const m=musicRecord({spoken:'token 123',selection:{track:tracks[39]},candidates:tracks,metric:'hearts'},{uid:'secret'},'sent')
 assert.equal(m.input,'已隐藏')
 assert.equal(m.count,40)
 assert.equal(m.candidates.length,30)
 assert.equal(m.candidates[0].chosen,true)
 assert.equal(m.candidates[0].plays,null)
 assert.equal(m.candidates[0].hearts,0)
 assert.equal(m.metric,'红心')
 assert.ok(!JSON.stringify(m).includes('secret'))
})
test('diagnostics isolate failed probes and omit raw errors',async()=>{
 const hosts=[]
 const d=await inspect(true,async host=>{
  hosts.push(host)
  if(host==='music.163.com')throw Error('private')
  return '可达'
 })
 assert.deepEqual(hosts.sort(),['api.deepseek.com','music.163.com'])
 assert.equal(d.deepseek,'可达')
 assert.equal(d.netease,'未连通')
 assert.ok(!JSON.stringify(d).includes('private'))
})
test('release version matches desktop, node, docs and diagnostics',async()=>{
 const fs=await import('node:fs')
 const read=file=>fs.readFileSync(new URL(file,import.meta.url),'utf8')
 const pkg=JSON.parse(read('package.json')),v=pkg.displayVersion||pkg.version
 assert.match(v,/^\d+\.\d+\.\d+(?:\.\d+|-(?:alpha|beta)\.\d+(?:\.\d+)?)?$/)
 assert.equal(pkg.version,v.replace(/^(\d+\.\d+\.\d+)\.(\d+)$/,"$1+fix.$2"))
 const lock=JSON.parse(read('package-lock.json'))
 assert.equal(lock.version,pkg.version)
 assert.equal(lock.packages[''].version,pkg.version)
 for(const f of ['Main.xaml','Health.cs','Operations.cs','BigFatFish.cs','README.md']){
  assert.ok(new RegExp('v'+v.replaceAll('.','\\.')+'(?![-.\\d])').test(read(f)),f)
 }
 assert.ok(read('BigFatFish.cs').includes('AssemblyInformationalVersion("'+v+'")'))
 const fileVersion=v.includes('-beta.')?v.replace(/-beta\.(\d+)(?:\.(\d+))?$/,(_,a,b)=>'.'+(10000+Number(a)*100+Number(b||0))):v.includes('-alpha.')?v.replace(/-alpha\.(\d+)\.(\d+)$/,(_,a,b)=>'.'+(Number(a)*100+Number(b))).replace(/-alpha\.(\d+)$/,(_,a)=>'.'+Number(a)*100):v.split('.').length===4?v:v+'.0'
 assert.ok(read('BigFatFish.cs').includes('AssemblyFileVersion("'+fileVersion+'")'))
 assert.ok(read('diagnostics.mjs').includes("p.version!=='"+v+"'"))
 assert.ok(read('main.mjs').includes(' · '+v+' · '))
 assert.ok(read('README.md').includes('DeepSpeak-'+v+'-beta.1-r1-source.zip'))
})
