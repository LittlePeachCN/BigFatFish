import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {probe,inspect,routes} from './tsbot-check.mjs'
const paths={}
for(const [method,path] of routes)(paths['/external/'+path]??={})[method]={responses:{}}
const schema={openapi:'3.1.0',paths}
test('TSBot checks method and path separately',()=>{
 assert.equal(inspect(schema).length,0)
 const copy=structuredClone(schema)
 delete copy.paths['/external/queue'].post
 copy.paths['/external/play']={post:{}}
 assert.match(inspect(copy).join(''),/POST .external.queue/)
 assert.throws(()=>inspect({paths}))
})
test('TSBot rejects non-port input',()=>{
 for(const port of ['8009/path','http://example.com',0,65536,'-1'])assert.throws(()=>probe(port))
})
for(const [code,body,pattern] of [[200,JSON.stringify(schema),null],[401,'',/认证/],[302,'',/302/],[200,'<html>',/JSON/],[200,'x'.repeat(2100000),/MiB/],[200,null,/超时/]]){
 test('TSBot local GET '+code+' '+(pattern||'ok'),async t=>{
  const calls=[]
  const srv=http.createServer((req,res)=>{
    calls.push([req.method,req.url,req.headers.authorization,req.headers.cookie])
    if(body!==null){res.writeHead(code,{Location:'/other'});res.end(body)}
  })
  await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve))
  t.after(()=>{srv.closeAllConnections();srv.close()})
  const task=probe(srv.address().port,body===null?250:3000)
  if(pattern)await assert.rejects(task,pattern)
  else assert.deepEqual(await task,[])
  assert.deepEqual(calls,[['GET','/openapi.json',undefined,undefined]])
 })
}
