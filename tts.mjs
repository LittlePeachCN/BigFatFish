import {randomUUID} from 'node:crypto'
import {taskSignal,externalTtsStart,errorCode} from './services.mjs'

const labels={qwen:'千问',volc:'火山引擎'}
const audio={format:'pcm',sample_rate:24000}
const maxBytes=48000*35
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,255}$/.test(s)
const fallback=cfg=>cfg.voice==='tide'?'tide':'stella'
export function choice(cfg,voice){
 const selected=voice&&voice!=='default'?voice:cfg.tts?.provider
 return !selected||selected==='ds'?fallback(cfg):selected
}
function resolve(cfg,id){
 const tts=cfg.tts||{}
 if(Array.isArray(tts.profiles)){
  const profile=tts.profiles.find(p=>p?.id===id)
  if(!profile||!Object.hasOwn(labels,profile.provider))return
  const provider=profile.provider
  const account=tts[provider]
  if(!account)return
  return {provider,account:{key:account.key,workspace:account.workspace,region:account.region,model:profile.model,voice:profile.voice}}
 }
 // Preserve configurations serialized by the first multi-platform build.
 if(Object.hasOwn(labels,id))return {provider:id,account:tts[id]}
}
export function voiceName(cfg){
 const id=choice(cfg)
 const selected=resolve(cfg,id)
 return selected?labels[selected.provider]+' · 音色档案':'DeepSeek '+((id==='tide'||id!=='stella'&&fallback(cfg)==='tide')?'Tide':'Stella')
}
function requestFor(provider,cfg,text){
 const {key,voice,model,workspace,region}=cfg||{}
 if(!key||/\s/.test(key)||!validId(voice)||!validId(model))return
 const headers={'Content-Type':'application/json',Connection:'close'}
 if(provider==='qwen'){
  if(/^qwen-audio-.*-bailian-/.test(voice)&&!voice.startsWith(model+'-bailian-'))return
  if(!/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/i.test(workspace||'')||!['cn-beijing','ap-southeast-1','eu-central-1'].includes(region))return
  return {url:'https://'+workspace+'.'+region+'.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer',
   headers:{...headers,Authorization:'Bearer '+key,'X-DashScope-SSE':'enable'},
   body:{model,input:{text,voice,...audio}},kind:'qwen'}
 }
 headers['X-Api-Key']=key
 if(model==='doubao-seed-tts-3.0'){
  headers['X-Request-Id']=randomUUID()
  return {url:'https://voice.cn-beijing.volces.com/api/v3/text-to-speech/'+encodeURIComponent(voice)+'/streaming',
   headers,body:{text,model_id:model,output_format:audio},kind:'v3'}
 }
 if(!['seed-icl-2.0','seed-tts-2.0'].includes(model))return
 headers['X-Api-Resource-Id']=model
 headers['X-Api-Request-Id']=randomUUID()
 return {url:'https://openspeech.bytedance.com/api/v3/tts/unidirectional',headers,
  body:{user:{uid:'BigFatFish'},req_params:{text,speaker:voice,audio_params:audio}},kind:'v2'}
}
async function decode(response,kind,signal){
 // Collect a bounded utterance before playback so a failed stream cannot speak twice.
 const parts=[]
 let received=0,bytes=0,tail='',complete=false
 const decoder=new TextDecoder()
 function consume(raw){
  let line=raw.trim()
  if(!line||/^(event:|id:|retry:|:)/.test(line))return
  line=line.replace(/^data:\s*/,'')
  if(line==='[DONE]')return
  const msg=JSON.parse(line)
  let data
  if(kind==='qwen'){
   if(msg.code||msg.error||!msg.output)throw Error()
   data=msg.output.audio?.data
   if(msg.output.finish_reason==='stop')complete=true
  }else if(kind==='v3'){
   if(msg.event==='error'||msg.error)throw Error()
   if(msg.event==='audio')data=msg.audio
   if(msg.event==='final'&&msg.is_final===true&&msg.reason==='TTS_STREAM_FINAL_REASON_CLOSED')complete=true
  }else{
   if(msg.code===20000000){complete=true;return}
   if(msg.code!==0)throw Error()
   data=msg.data
  }
  if(!data)return
  if(typeof data!=='string'||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data)||data.length%4===1)throw Error()
  const chunk=Buffer.from(data,'base64')
  bytes+=chunk.length
  if(bytes>maxBytes)throw Error()
  parts.push(chunk)
 }
 for await(const chunk of response.body){
  signal.throwIfAborted()
  received+=chunk.length
  if(received>6*1024*1024)throw Error()
  const lines=(tail+decoder.decode(chunk,{stream:true})).split('\n')
  tail=lines.pop()
  for(const line of lines)consume(line)
 }
 consume(tail+decoder.decode())
 if(!bytes||bytes%2||(kind!=='v2'&&!complete))throw Error()
 const pcm=Buffer.concat(parts)
 if(['RIFF','OggS','ID3'].some(x=>pcm.subarray(0,x.length).toString()===x))throw Error()
 let peak=0
 for(let i=0;i<bytes;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)))
 if(peak<16)throw Error()
 return pcm
}

export async function speech(cfg,voice,text,signal,log,deepseekTts,send=fetch){
 const parent=taskSignal(signal)
 parent.throwIfAborted()
 const id=choice(cfg,voice)
 const ds=()=>deepseekTts(cfg.key,id==='stella'||id==='tide'?id:fallback(cfg),text,parent)
 if(id==='stella'||id==='tide')return ds()
 const selected=resolve(cfg,id)
 if(!selected){
  log('TTS 音色档案不存在，使用 DeepSeek','注意')
  return ds()
 }
 const {provider,account}=selected
 const name=labels[provider]
 const req=requestFor(provider,account,text)
 if(!req){
  log(name+' TTS 配置不完整或格式错误，使用 DeepSeek','注意')
  return ds()
 }
 const end=externalTtsStart(provider)
 const limit=taskSignal(parent,AbortSignal.timeout(18000))
 let status=0,code=''
 try{
  const res=await send(req.url,{method:'POST',headers:req.headers,body:JSON.stringify(req.body),signal:limit,redirect:'error'})
  status=res.status
  if(!res.ok){
   code=errorCode(status)
   await res.body?.cancel()
   throw Error()
  }
  const pcm=await decode(res,req.kind,limit)
  limit.throwIfAborted()
  log(name+' TTS · 合成成功')
  return pcm
 }catch{
  if(parent.aborted){code='CANCELLED';parent.throwIfAborted()}
  code=code||(limit.aborted?'TIMEOUT':status?'FORMAT':'NETWORK')
  const reason=code==='TIMEOUT'?'超时':code==='FORMAT'?'响应异常，请检查模型、音色和权限':status?'HTTP '+status:'网络异常'
  log(name+' TTS · '+reason+'，本次改用 DeepSeek','注意')
 }finally{end(code,status)}
 parent.throwIfAborted()
 return ds()
}
