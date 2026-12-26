import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import https from 'node:https'
export function reach(host){
 return new Promise(resolve=>{
  const req=https.request({host,method:'HEAD',path:'/',agent:false,signal:AbortSignal.timeout(4200)},res=>{
   res.resume();resolve(res.statusCode>=500?'服务异常':'可达')
  })
  req.on('error',()=>resolve('未连通'))
  req.end()
 })
}
export async function inspect(online=false,probe=reach){
 const [major,minor]=process.versions.node.split('.').map(Number)
 const results={node:major>22||major===22&&minor>=12?'正常':'需要升级',files:'正常',audio:'正常',browser:'未安装',deepseek:'未检测',netease:'未检测'}
 try{
  const p=JSON.parse(readFileSync('package.json','utf8'))
  JSON.parse(readFileSync('aliases.json','utf8'));JSON.parse(readFileSync('wake.json','utf8'))
  if(p.version!=='1.1.0'||!['local-music.mjs','music-sources.mjs','music-link.mjs','playback-feedback.mjs','recovery.mjs','playlist-pick.mjs','tsbot-install.mjs','fish-account.mjs','fish-source.mjs','fish-player.mjs','fish-quality.mjs','FishClock.exe','main.mjs','services.mjs','music-context.mjs','receipts.mjs','song-prefs.mjs','music-panel.mjs','music-cache.mjs','music-plan.mjs','catalog.mjs','activity.mjs','wake.wav','wake-word.mjs','fish.txt','han.txt','tts.mjs','read-aloud.mjs','queue.mjs','setup-web.cmd','diagnostics.mjs'].every(x=>existsSync(x)))results.files='缺失或版本不符'
 }catch{results.files='配置异常'}
 try{
  createRequire(new URL('./web-engine/package.json',import.meta.url)).resolve('playwright-core')
  results.browser=['ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA'].some(k=>process.env[k]&&existsSync(join(process.env[k],'Microsoft','Edge','Application','msedge.exe')))?'组件已就位':'未找到 Edge'
 }catch{}
 const checks=[promisify(execFile)(process.execPath,['main.mjs','check'],{timeout:10000,windowsHide:true}).catch(()=>{results.audio='加载失败'})]
 if(online)for(const [key,host] of [['deepseek','api.deepseek.com'],['netease','music.163.com']])checks.push(probe(host).then(x=>{results[key]=x}).catch(()=>{results[key]='未连通'}))
 await Promise.all(checks)
 return results
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 inspect(process.argv.includes('--network')).then(x=>console.log(JSON.stringify(x))).catch(()=>{process.exitCode=1})
}
