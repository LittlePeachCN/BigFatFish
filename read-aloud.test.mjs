import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {channelSender,createReader,readable} from './read-aloud.mjs'
import {mention} from './queue.mjs'

const config=()=>({enabled:true,volume:50,items:[{uid:'one',enabled:true,voice:'stella'},{uid:'two',enabled:true,voice:'default'}]})
function setup(extra={}){
 const calls=[],plays=[],saves=[],logs=[]
 const r=createReader({settings:config(),defaultVoice:'tide',ready:()=>true,busy:()=>false,mergeMs:5,
  async synthesize(voice,text){calls.push([voice,text]);return text},
  play:(data,signal,valid,volume)=>plays.push([data,volume]),save:(...x)=>saves.push(x),log:s=>logs.push(s),...extra})
 return {r,calls,plays,saves,logs}
}
test('仅允许频道内身份一致的普通用户，不拦截原有问答',()=>{
 const peers=new Map([[4,{uid:'one',name:'A'}]])
 const event={targetMode:2,invokerID:4,invokerUID:'one',message:'@大肥鱼 今天怎么样'}
 const sender=fields=>channelSender({...event,...fields},peers,5,[])
 assert.equal(sender({}),'one')
 for(const fields of [{targetMode:1},{targetMode:3},{invokerID:5},{invokerUID:'two'}])assert.equal(sender(fields),undefined)
 assert.equal(channelSender(event,peers,5,['one']),undefined)
 assert.equal(readable(event.message),undefined)
 assert.equal(mention(event,peers,5,'bot').text,'今天怎么样')
})
test('过滤 @、TS 富文本、机器人命令和网址，字数按 Unicode 计',()=>{
 for(const s of ['@A hi','收到 ＠阿伟','[URL=client://4/foo]A[/URL] hi','！w 晴天','/help','!voice 3','https://example.org','www.a.cn','a.com','[url]foo[/url]','\u200b!now','   ','字'.repeat(151)])assert.ok(!readable(s),s)
 assert.equal(readable('  [b]你好[/b]！  '),'你好！')
 assert.equal(readable('🐟',1),'🐟')
})
test('按 UID 选音色，连续合并，跨用户保持 FIFO，忽略未授权切换',async()=>{
 const {r,calls,plays,saves}=setup()
 r.receive('unknown','!voice 1');r.receive('unknown','坏消息')
 r.receive('one','等我');r.receive('one','马上来');r.receive('two','好的');r.receive('one','来了')
 await delay(60)
 assert.deepEqual(calls,[['stella','等我，马上来'],['tide','好的'],['stella','来了']])
 assert.equal(plays[0][1],.5)
 r.receive('one','!voice 2');r.receive('one','测试')
 await delay(30)
 assert.deepEqual(saves,[['one','tide']]);assert.deepEqual(calls.at(-1),['tide','测试'])
})
test('默认关闭、热更新、停用、离开、清空和重连',async()=>{
 const {r,plays}=setup({settings:undefined})
 r.receive('one','关闭')
 await r.manage({action:'update',settings:config()})
 r.receive('one','离开');r.drop('one')
 r.receive('two','清空');await r.manage({action:'clear'})
 r.receive('one','取消');r.reset()
 const settings=config();settings.items[0].enabled=false
 await r.manage({action:'update',settings})
 r.receive('one','停用');r.receive('two','有效')
 await delay(40);assert.deepEqual(plays,[['有效',.5]])
})
test('合成中关闭不发送，后续重新启用仍可使用',async()=>{
 let done
 const {r,plays}=setup({synthesize:()=>new Promise(resolve=>done=resolve)})
 r.receive('one','消息');await delay(25)
 await r.manage({action:'update',settings:{enabled:false}})
 done('过期');await delay(5);assert.deepEqual(plays,[])
 await r.manage({action:'update',settings:config()})
 r.receive('one','消息');await delay(25);done('成功');await delay(5)
 assert.deepEqual(plays,[['成功',.5]])
})
test('高优先级任务占用时等待，合成异常跳过并且日志不含原文',async()=>{
 let busy=true
 const {r,plays,logs}=setup({busy:()=>busy,async synthesize(v,t){if(t==='隐私')throw Error(t);return t}})
 r.receive('one','隐私');r.receive('two','下一条');await delay(30)
 assert.equal(logs.length,0);busy=false;await delay(170)
 assert.deepEqual(plays,[['下一条',.5]]);assert.equal(logs.length,1);assert.ok(!logs[0].includes('隐私'))
})
test('试听仅在本机，问答抢占能停止在播消息',async()=>{
 let aborted=false,local
 const {r,calls}=setup({preview:x=>local=x,play:(x,signal)=>new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve()}))})
 await r.manage({action:'preview',voice:'stella'})
 assert.equal(calls[0][0],'stella');assert.ok(local)
 r.receive('one','打断');await delay(30);r.hold();assert.ok(aborted)
})
import {speechRate} from './read-aloud.mjs'
test('语速仅调整代读 PCM，原始数据保持不变',()=>{
 const buffer=Buffer.alloc(48000)
 for(const rate of [50,75,100,125,150,175,200]){
  assert.equal(speechRate(buffer,rate).length,2*Math.round(24000*100/rate))
 }
 assert.equal(speechRate(buffer,100),buffer)
 assert.equal(speechRate(buffer,0),buffer)
})
