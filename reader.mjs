import {webURL,download,decode} from './public-web.mjs'
const entities={nbsp:' ',amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',mdash:'—',hellip:'…'}
function unescape(s){
 return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,12});/gi,(a,k)=>{
  if(k[0]!=='#')return entities[k]??a
  const n=k[1]==='x'||k[1]==='X'?parseInt(k.slice(2),16):Number(k.slice(1))
  return n>0&&n<=0x10ffff?String.fromCodePoint(n):''
 })
}
const clean=s=>unescape(s).replace(/[\p{C}\s]+/gu,' ').trim()
const skip=new Set('script style nav footer aside template iframe svg noscript form object canvas button select textarea'.split(' '))
const blocks=new Set('p br div tr td th h1 h2 h3 h4 h5 h6 section article pre li main hr'.split(' '))
export function extract(html,url,plain=false){
 if(plain)return {url,title:'',text:clean(html).slice(0,8000),links:[]}
 const all=[],main=[],links=[],seen=new Set()
 let ignore='',focus=0,title='',inTitle=false,a=null
 html=html.replace(/<!--[\s\S]*?(?:-->|$)/g,' ')
 for(const part of html.matchAll(/<[^<>]{0,4096}>|[^<]+/g)){
  const token=part[0]
  if(token.startsWith('<')){
   const m=token.match(/^<(\/?)([a-z0-9]+)/i)
   if(!m)continue
   const tag=m[2].toLowerCase(),end=!!m[1]
   if(ignore){if(end&&tag===ignore)ignore='';continue}
   if(!end&&(skip.has(tag)||/\s(?:hidden(?:\s|=|>)|aria-hidden=["']true["']|class=["'][^"']*\b(?:advertisement|sidebar|cookie-banner|comments|breadcrumb)\b)/i.test(token))&&!/\/>$/.test(token)&&!['input','img','meta','link','br'].includes(tag)){ignore=tag;continue}
   if(tag==='title')inTitle=!end
   if(tag==='article'||tag==='main')focus=Math.max(0,focus+(end?-1:1))
   if(blocks.has(tag)){all.push(' ');if(focus)main.push(' ')}
   if(tag==='a'){
    if(!end){
     const href=token.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
     a=null
     if(href&&links.length<35)try{
      const dest=webURL(unescape(href[1]||href[2]||href[3]||''),url)
      if(dest.href!==url&&!seen.has(dest.href))a={url:dest.href,label:''}
     }catch{}
    }else if(a){
     a.label=clean(a.label).slice(0,90)
     if(a.label){links.push(a);seen.add(a.url)}
     a=null
    }
   }
  }else if(!ignore){
   if(inTitle){title+=token;continue}
   if(a)a.label+=token
   all.push(token);if(focus)main.push(token)
  }
 }
 const primary=clean(main.join(''))
 return {url,title:clean(title).slice(0,150),text:(primary||clean(all.join(''))).slice(0,8000),links}
}
export function findInPage(p,q){
 const i=p.text.toLowerCase().indexOf(q.toLowerCase())
 return i<0?'未命中':p.text.slice(Math.max(0,i-240),i+q.length+500)
}
export function reader({dynamic=false,send,render,clock=Date.now,log=()=>{}}={}){
 const cache=new Map(),waiting=[]
 let active=0,generation=0
 async function open(value,signal){
  const url=webURL(value).href,gen=generation
  signal.throwIfAborted()
  const hit=cache.get(url)
  if(hit&&clock()-hit.at<600000){log('浏览 · 使用本次频道缓存');return hit.page}
  if(active>=3)await new Promise(r=>waiting.push(r))
  active++
  try{
   signal.throwIfAborted()
   const stop=AbortSignal.any([signal,AbortSignal.timeout(10500)])
   const file=await download(url,stop,send)
   const html=decode(file)
   let page=extract(html,file.url,/^text\/plain/i.test(file.type))
   if(/安全验证|请输入验证码|登录后(?:才能|方可)查看|verify you are human|just a moment\.\.\./i.test(page.title+' '+page.text.slice(0,160)))throw Error('页面需要验证')
   if(dynamic&&page.text.length<130&&/<script\b/i.test(html)){
    log('浏览 · 尝试后台渲染')
    try{
     const run=render??(await import('./render.mjs')).render
     const result=await run(file,stop)
     const second=extract(result,file.url)
     if(second.text.length>page.text.length)page=second
    }catch{log('浏览 · 动态渲染不可用，保留静态结果')}
   }
   signal.throwIfAborted()
   if(!page.text||page.text.length<160&&/enable javascript|请启用.*脚本|请开启.*javascript|^加载中/i.test(page.text))throw Error('无可读正文')
   if(gen===generation){
    if(cache.size>=32)cache.delete(cache.keys().next().value)
    cache.set(url,{at:clock(),page})
   }
   log('浏览 · 正文 '+page.text.length+' 字')
   return page
  }finally{active--;waiting.shift()?.()}
 }
 return {open,clear(){generation++;cache.clear()}}
}

