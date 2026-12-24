import {createRequire} from 'node:module'
import {download} from './public-web.mjs'
const requireEngine=createRequire(new URL('./web-engine/package.json',import.meta.url))
export async function render(file,signal){
 signal.throwIfAborted()
 const {chromium}=requireEngine('playwright-core')
 const origin=new URL(file.url).origin
 const browser=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true,timeout:5500,
  proxy:{server:'http://127.0.0.1:1'},args:['--disable-background-networking','--disable-quic','--disable-extensions','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--proxy-bypass-list=<-loopback>']})
 const close=()=>browser.close().catch(()=>{})
 signal.addEventListener('abort',close,{once:true})
 try{
  signal.throwIfAborted()
  const ctx=await browser.newContext({acceptDownloads:false,serviceWorkers:'block',permissions:[]})
  await ctx.routeWebSocket('**/*',ws=>ws.close())
  const page=await ctx.newPage()
  let used=false,left=12
  const csp="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; sandbox allow-scripts allow-same-origin"
  await ctx.route('**/*',async route=>{
   try{
    const r=route.request()
    if(r.method()!=='GET'||r.frame()!==page.mainFrame()||signal.aborted)return await route.abort()
    if(!used&&r.isNavigationRequest()&&r.url()===file.url){
     used=true
     return await route.fulfill({body:file.body,contentType:file.type,headers:{'Content-Security-Policy':csp,'X-DNS-Prefetch-Control':'off','Referrer-Policy':'no-referrer'}})
    }
    if(!used||r.isNavigationRequest()||!['script','xhr','fetch'].includes(r.resourceType())||--left<0)return await route.abort()
    const data=await download(r.url(),signal,undefined,origin)
    if(!/^(?:application\/(?:javascript|json|x-javascript)|text\/(?:javascript|plain|html))\b/i.test(data.type))return await route.abort()
    await route.fulfill({body:data.body,contentType:data.type})
   }catch{await route.abort().catch(()=>{})}
  })
  await page.goto(file.url,{waitUntil:'domcontentloaded',timeout:4800})
  await page.waitForTimeout(1100)
  return await page.content()
 }finally{signal.removeEventListener('abort',close);await close()}
}
