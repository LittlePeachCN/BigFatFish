import http from 'node:http'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export const routes = [
 ['get','status','播放状态'],['get','queue','查看队列'],['post','queue','按 ID 点歌'],
 ['post','player/action','播放控制'],['post','player/shuffle','随机播放'],
 ['post','player/repeat','循环模式'],['put','player/volume','音量'],
 ['get','search','搜索'],['get','history','播放历史']
]
export function inspect(schema) {
 if (!/^3\./.test(schema?.openapi) || !schema.paths || typeof schema.paths!=='object' || Array.isArray(schema.paths))
   throw Error('未读到 OpenAPI 3 接口说明，请检查端口。')
 const missing=[]
 for (const [method,name,label] of routes) {
   const path='/external/'+name, op=schema.paths[path]?.[method]
   if (!op || typeof op!=='object' || Array.isArray(op)) missing.push(label+'  '+method.toUpperCase()+' '+path)
 }
 return missing
}
export function probe(port,limit=3500) {
 if (!/^[1-9]\d{0,4}$/.test(String(port)) || +port>65535) throw Error('端口应为 1 到 65535。')
 return new Promise((resolve,reject)=>{
   const req=http.get({hostname:'127.0.0.1',port:+port,path:'/openapi.json',agent:false},res=>{
     if(res.statusCode!==200){
       res.destroy()
       return reject(Error([401,403].includes(res.statusCode)?'接口说明需要认证，本次未发送凭据。':'接口说明返回 HTTP '+res.statusCode+'，请核对端口及路径。'))
     }
     const chunks=[]
     let size=0
     res.on('error',()=>reject(Error('读取接口说明中断。')))
     res.on('data',chunk=>{
       size+=chunk.length
       if(size>2097152){reject(Error('接口说明超过 2 MiB。'));res.destroy();return}
       chunks.push(chunk)
     })
     res.on('end',()=>{
       let schema
       try{schema=JSON.parse(Buffer.concat(chunks).toString())}catch{return reject(Error('响应不是 JSON，请确认服务端口。'))}
       try{resolve(inspect(schema))}catch(e){reject(e)}
     })
   })
   const timer=setTimeout(()=>{reject(Error('本机检查超时。'));req.destroy()},limit)
   req.on('error',()=>reject(Error('无法连接本机服务，请确认 TSBot 已启动并核对端口。')))
   req.on('close',()=>clearTimeout(timer))
 })
}
export function source(root) {
 const code=readFileSync(join(root,'backend','main.py'),'utf8')
 const paths={}
 for(const [,method,path] of code.matchAll(/^@app\.(get|post|put)\(["'](\/external\/[^"']+)["']/gm)){
   (paths[path]??={})[method]={}
 }
 return inspect({openapi:'3.0',paths})
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   const offline=process.argv[2]==='--source'
   const missing=offline?source(process.argv[3]):await probe(process.argv[2]??8080)
   console.log((offline?'源码':'本机')+'路由匹配 '+(routes.length-missing.length)+' / '+routes.length+
     (missing.length?'\n未检测到以下接口\n'+missing.join('\n'):'\n仅核对路径和方法，尚未验证账号、权限或播放。'))
   if(missing.length)process.exitCode=2
 }catch(e){console.log(process.argv[2]==='--source'?'无法读取源码目录下的 backend/main.py。':e.message);process.exitCode=1}
}
