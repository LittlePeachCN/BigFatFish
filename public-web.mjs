import {lookup} from 'node:dns/promises'
import {isIP,BlockList} from 'node:net'
import http from 'node:http'
import https from 'node:https'
const deny=new BlockList()
for(const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3','168.63.129.16/32','2001::/23','2001:db8::/32','2002::/16','3fff::/20']){
 const [a,n]=cidr.split('/')
 deny.addSubnet(a,+n,isIP(a)===4?'ipv4':'ipv6')
}
export function publicIP(a){
 const f=isIP(a)
 return f===4?!deny.check(a):f===6&&/^[23][a-f0-9]{3}:/i.test(a)&&!a.includes('%')&&!deny.check(a,'ipv6')
}
function blocked(){throw Error('地址受限')}
export function webURL(value,base){
 if(typeof value!=='string'||value.length>1800||/[\u0000-\u0020\\]/.test(value))blocked()
 const u=new URL(value,base)
 if(!['http:','https:'].includes(u.protocol)||u.port||u.username||u.password)blocked()
 const h=u.hostname.replace(/^\[|\]$/g,'')
 if(isIP(h)?!publicIP(h):!h.includes('.')||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(h)||/\.(localhost|local|internal|lan|home|arpa|onion|corp|invalid|test)$/.test(h))blocked()
 for(const k of u.searchParams.keys())if(/token|password|secret|signature|credential|api.?key|auth|session|^key$|^code$|^sig$|ticket/i.test(k))blocked()
 u.hash=''
 return u
}
export async function pin(u,resolve=lookup){
 const h=u.hostname.replace(/^\[|\]$/g,'')
 const rows=isIP(h)?[{address:h,family:isIP(h)}]:await resolve(h,{all:true,verbatim:false})
 if(!rows.length||rows.some(r=>!publicIP(r.address)))blocked()
 return rows[0]
}
async function request(u,signal,limit){
 const {address,family}=await pin(u)
 signal.throwIfAborted()
 const net=u.protocol==='https:'?https:http
 return new Promise((ok,fail)=>{
  const req=net.get(u,{signal,agent:false,family,autoSelectFamily:false,lookup:(_h,_o,cb)=>cb(null,address,family),
   headers:{'User-Agent':'BigFatFish/0.15 PublicPageReader','Accept-Encoding':'identity','Accept':'text/html, text/plain, application/json, application/javascript'}},res=>{
   const type=res.headers['content-type']||''
   if([301,302,303,307,308].includes(res.statusCode)&&res.headers.location){
    res.destroy();return ok({redirect:res.headers.location})
   }
   if(res.statusCode!==200||Number(res.headers['content-length'])>limit||res.headers['content-encoding']&&!/^identity$/i.test(res.headers['content-encoding'])){
    res.destroy();return fail(Error('网页不可用'))
   }
   const chunks=[]
   let n=0
   res.on('error',fail)
   res.on('data',b=>{n+=b.length;if(n>limit)res.destroy(Error('网页过大'));else chunks.push(b)})
   res.on('end',()=>ok({type,body:Buffer.concat(chunks)}))
  })
  req.on('error',fail)
 })
}
export async function download(value,signal,send=request,origin=null){
 let u=webURL(value)
 for(let i=0;i<4;i++){
  signal.throwIfAborted()
  if(origin&&origin!==u.origin)blocked()
  const result=await send(u,signal,origin?650000:2000000)
  if(result.redirect){
   const next=webURL(result.redirect,u)
   if(u.protocol==='https:'&&next.protocol==='http:')blocked()
   u=next;continue
  }
  if(!origin&&!/^(text\/(html|plain)|application\/xhtml\+xml)(\s*;|$)/i.test(result.type))throw Error('不支持的格式')
  return {...result,url:u.href}
 }
 throw Error('跳转过多')
}
export function decode({type,body}){
 const enc=(type+' '+body.subarray(0,1600).toString('latin1')).match(/charset\s*=\s*['"]?([\w-]+)/i)?.[1]||'utf-8'
 try{return new TextDecoder(enc).decode(body)}catch{return body.toString('utf8')}
}

