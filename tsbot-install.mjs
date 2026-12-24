import {createHash,randomUUID} from 'node:crypto'
import {createReadStream,createWriteStream,existsSync} from 'node:fs'
import {mkdir,rename,rm,writeFile,readFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

export const name='tsbot-v1.4.5-windows-x64-full'
const digest='ee47218c5ce0c1681a040fc896aca99f38e37d4d2591921a5a34ff1f07d7a5e8'
const url='https://github.com/yichen11818/NeteaseTSBot/releases/download/v1.4.5/'+name+'.zip'
const dir=dirname(fileURLToPath(import.meta.url))
const files=['bin/ffmpeg.exe','runtime/ncm-api/node_modules/@mf-creations/neteasecloudmusicapi/main.js']
export async function valid(root){
 return files.every(f=>existsSync(join(root,f))) && await readFile(join(root,'.fish-ready'),'utf8').catch(()=>'')===digest
}
export async function verify(file){
 const hash=createHash('sha256')
 for await(const data of createReadStream(file))hash.update(data)
 if(hash.digest('hex')!==digest)throw Error('压缩包 SHA-256 不匹配，已取消部署。')
}
export async function install(base,zip=join(dir,name+'.zip'),log=console.log){
 const root=join(base,name)
 if(await valid(root))return log('已部署 v1.4.5，保留现有设置。')
 if(existsSync(root))throw Error('已有同名目录但组件不完整。请先备份并移走该目录。')
 const stage=join(base,'tmp-'+randomUUID().slice(0,10))
 await mkdir(stage,{recursive:true})
 try{
   const path=join(stage,'package.zip')
   if(existsSync(zip)){
     log('正在复制离线包…')
     await pipeline(createReadStream(zip),createWriteStream(path))
   }else{
     log('正在下载官方完整包，约 182 MiB…')
     const response=await fetch(url,{signal:AbortSignal.timeout(900000)})
     if(!response.ok)throw Error('下载失败 HTTP '+response.status)
     let bytes=0,bucket=0
     await pipeline(response.body,async function*(chunks){
       for await(const chunk of chunks){
         bytes+=chunk.length
         if(bytes>190414467)throw Error('下载大小异常。')
         if(bytes>=bucket+10485760){bucket=bytes;log('已下载 '+Math.floor(bytes/1048576)+' / 182 MiB')}
         yield chunk
       }
     },createWriteStream(path))
   }
   log('正在核对 SHA-256…')
   await verify(path)
   log('正在解压并检查运行组件…')
   await promisify(execFile)(join(process.env.SystemRoot,'System32','tar.exe'),['-xf',path,'-C',stage,name+'/LICENSE',name+'/runtime/ncm-api',name+'/bin/ffmpeg.exe'],{windowsHide:true,timeout:300000})
   const folder=join(stage,name)
   await writeFile(join(folder,'.fish-ready'),digest)
   if(!await valid(folder))throw Error('组件缺失，检查磁盘空间和安全软件隔离记录。')
   for(let i=0;;i++){
     try{await rename(folder,root);break}
     catch(e){
       if(!['EPERM','EBUSY','EACCES'].includes(e.code)||i===15||existsSync(root))throw e
       await new Promise(done=>setTimeout(done,500))
     }
   }
   log('内置播放组件已就绪，请扫码登录。')
 }finally{await rm(stage,{recursive:true,force:true,maxRetries:3})}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
 try{await install(join(process.env.LOCALAPPDATA,'BigFatFish','player'))}
 catch(e){console.log(/^[\u4e00-\u9fff]/.test(e.message)?e.message:'部署失败 '+(e.code||e.cause?.code||'')+'，请检查网络、磁盘或使用离线包。');process.exitCode=1}
}
