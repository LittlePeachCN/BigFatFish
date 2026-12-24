import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {musicLink} from './music-link.mjs'

class MockClient extends EventEmitter{
 channelID=0n;disconnects=0
 async disconnect(){this.disconnects++;this.channelID=0n;this.emit('disconnected')}
}
const turn=()=>new Promise(r=>setImmediate(r))

test('concurrent requests share one independent connection; only the live client can report loss',async()=>{
 const clients=[];let ready=0,lost=0,now=0
 const link=musicLink({target:7n,allowed:()=>true,now:()=>now,create:()=>{const c=new MockClient();clients.push(c);return c},
  join:async c=>{c.channelID=7n},onReady:()=>ready++,onLost:()=>lost++})
 const a=link.ensure(),b=link.ensure();assert.equal(a,b)
 await a;assert.equal(ready,1);assert.equal(link.ready,true)
 clients[0].emit('disconnected');assert.equal(lost,1);assert.equal(link.ready,false)
 assert.equal(link.retry(),undefined);now=5000;await link.retry()
 assert.equal(ready,2);assert.equal(clients.length,2)
 clients[0].emit('disconnected');assert.equal(lost,1);assert.equal(link.client,clients[1])
 await link.detach();assert.equal(link.ready,false);assert.equal(lost,1)
})

test('detach during identity generation cannot publish a stale connection',async()=>{
 let release;const old=new MockClient(),fresh=new MockClient();let n=0,ready=0
 const link=musicLink({target:5n,allowed:()=>true,create:()=>++n===1?new Promise(r=>{release=r}):fresh,
  join:async c=>{c.channelID=5n},onReady:()=>ready++})
 const first=link.ensure();const rejected=assert.rejects(first,/取消/);await turn()
 const closing=link.detach();const second=link.ensure();release(old)
 await rejected;await closing;await second
 assert.equal(old.disconnects,1);assert.equal(link.client,fresh);assert.equal(ready,1)
 await link.detach()
})

test('connection errors back off, while manual ensure can retry immediately',async()=>{
 let now=0,tries=0,allowed=true
 const link=musicLink({target:5n,allowed:()=>allowed,now:()=>now,create:()=>{tries++;return new MockClient()},join:async()=>{throw Error('server full')}})
 await assert.rejects(link.ensure(),/server full/)
 assert.equal(link.retry(),undefined);now=5000
 await assert.rejects(link.retry(),/server full/)
 now=14999;assert.equal(link.retry(),undefined)
 await assert.rejects(link.ensure(),/server full/);assert.equal(tries,3)
 allowed=false;assert.equal(link.retry(),undefined);await assert.rejects(link.ensure(),/取消/)
 await link.detach()
})

test('disconnect before join completes is not reported as ready',async()=>{
 const mc=new MockClient();let ready=0,lost=0
 const link=musicLink({target:5n,allowed:()=>true,create:()=>mc,join:async c=>{c.channelID=5n;c.emit('disconnected')},onReady:()=>ready++,onLost:()=>lost++})
 await assert.rejects(link.ensure(),/未进入/)
 assert.equal(ready,0);assert.equal(lost,0);assert.equal(link.ready,false)
})

test('ensure disposes stale client when channelID drifts without viewChanged',async()=>{
 const clients=[];let ready=0
 const link=musicLink({target:7n,allowed:()=>true,create:()=>{const c=new MockClient();clients.push(c);return c},
  join:async c=>{c.channelID=7n},onReady:()=>ready++})
 await link.ensure()
 assert.equal(clients.length,1);assert.equal(ready,1)
 // Simulate silent channel drift before viewChanged fires
 clients[0].channelID=99n
 assert.equal(link.ready,false)
 await link.ensure()
 assert.equal(clients[0].disconnects,1)
 assert.equal(clients.length,2)
 assert.equal(link.client,clients[1])
 assert.equal(link.ready,true)
 assert.equal(ready,2)
 await link.detach()
})
