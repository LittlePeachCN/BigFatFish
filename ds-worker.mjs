import {parentPort,workerData} from 'node:worker_threads'
import {createRequire} from 'node:module'
import {OpusDecoder} from 'opus-decoder'
import {wave} from './cloud.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {DEFAULT_WAKE_WORD,normalizeWakeWord,compileWakeWord} from './wake-word.mjs'
const wakeWord=normalizeWakeWord(workerData?.wakeWord)
const keywordLine=compileWakeWord(wakeWord)
const dir='./sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01/'
if(!fs.existsSync(dir+'tokens.txt'))throw Error('请先安装小型唤醒词组件')
const {KeywordSpotter}=createRequire(import.meta.url)('sherpa-onnx-node')
const names=fs.readdirSync(dir)
function file(t){
 const files=names.filter(n=>n.startsWith(t+'-')&&n.endsWith('.onnx'))
 return dir+(files.find(n=>n.includes('.int8.'))||files[0])
}
const models=new Map()
function detector(level){
 if(models.has(level))return models.get(level)
 const [threshold,score,paths]=({standard:[.32,1.5,4],boost:[.255,1.55,4],high:[.18,1.9,12]})[level]
 let temp,kws
 try{
  if(wakeWord!==DEFAULT_WAKE_WORD){temp=fs.mkdtempSync(path.join(os.tmpdir(),'deepspeak-kws-'));fs.writeFileSync(path.join(temp,'keyword.txt'),keywordLine+'\n','utf8')}
  kws=new KeywordSpotter({featConfig:{sampleRate:16000,featureDim:80},modelConfig:{
 transducer:{encoder:file('encoder'),decoder:file('decoder'),joiner:file('joiner')},
 tokens:dir+'tokens.txt',numThreads:1,provider:'cpu',debug:0},keywordsFile:temp?path.join(temp,'keyword.txt'):'./fish.txt',keywordsThreshold:threshold,keywordsScore:score,numTrailingBlanks:1,maxActivePaths:paths})
 }finally{if(temp)fs.rmSync(temp,{recursive:true,force:true})}
 models.set(level,kws);return kws
}
detector('standard')
function match(audio,lead,gain,level='standard'){
 const kws=detector(level)
 const samples=new Float32Array(lead+audio.length+12800)
 for(let i=0;i<audio.length;i++)samples[lead+i]=audio[i]*gain
 const stream=kws.createStream()
 stream.acceptWaveform({samples,sampleRate:16000})
 while(kws.isReady(stream)){
  kws.decode(stream)
  if(kws.getResult(stream).keyword)return true
 }
 return false
}
import {noisy,reduceMusic} from './denoise.mjs'
export function wake(audio,level='boost'){
 let peak=0
 for(const x of audio)peak=Math.max(peak,Math.abs(x))
 if(peak<0.0005)return {}
 const gain=Math.min(12,Math.max(1,0.38/peak))
 const cut=Math.max(0,audio.findIndex(x=>Math.abs(x)>peak*0.002)-80)
 const clip=audio.subarray(cut)
 if(clip.length>56000)return wake(clip.subarray(clip.length-40000),level)
 if(match(clip,1600,gain))return {awake:true}
 if(clip.length<=35200&&match(clip,2400,gain))return {awake:true,retry:true}
 const denoised=clip.length>=4800&&noisy(clip)?reduceMusic(clip):null
 if(denoised&&match(denoised,1900,gain))return {awake:true,retry:true}
 if(level!=='standard'&&clip.length>=4800){
  const input=denoised||clip
  let peak=0,first=-1,last=0
  for(const a of input)peak=Math.max(peak,Math.abs(a))
  if(peak<.0005)return {}
  for(let i=0;i<input.length;i++)if(Math.abs(input[i])>peak*.047){if(first<0)first=i;last=i}
  const region=input.subarray(Math.max(0,first-960),last+1280)
  const gain2=Math.min(22,Math.max(1,.48/peak))
  if(region.length>=4000&&match(region,1440,gain2,level))return {awake:true,retry:true}
  if(level==='high'&&region.length<34000&&match(clip,2700,gain,'high'))return {awake:true,retry:true}
 }
 return {}
}
// The Opus module also writes errors to stderr. Keep one rate-limited message in the UI.
if(parentPort){
 const report=console.error
 console.error=(...args)=>{if(!/^libopus -4 OPUS_INVALID_PACKET/.test(String(args[0])))report(...args)}
}
export function classify(audio,command,level){
  if(!command)return wake(audio,level)
  // Repeating the name renews the window locally instead of uploading a second wake word.
  if(audio.length<=33600){
   const r=wake(audio,level)
   if(r.awake)return r
  }
  return {wav:wave(audio)}
}
const dec=new OpusDecoder({sampleRate:16000,channels:1})
await dec.ready
export async function decode({frames,command,level='boost'}){
 let bad=0,packets=0,shortOk=0,shortBad=0,head=0,pending=0,filled=0,lastSize=0,shortHeader=null
 try{
  await dec.reset()
  const pcm=new Float32Array(16000*15)
  let used=0
  for(const frame of frames){
   // Empty TS end markers are not Opus data. A one-byte TOC can be valid.
   if(!frame?.length)continue
   if(used>=pcm.length)break
   packets++
   // Opus frame-count codes 2 and 3 need a second header byte (RFC 6716 §3.2).
   // This is not the same as the empty TS end marker. Preserve its position.
   shortHeader=frame.length===1&&(frame[0]&3)>=2?frame[0]:null
   let mono
   try{
    if(shortHeader!==null)throw Error('incomplete Opus header')
    const result=dec.decodeFrame(frame)
    if(result.errors?.length||!result.channelData[0]?.length)throw Error('invalid')
    mono=result.channelData[0]
   }catch{
    bad++
    if(frame.length===1)shortBad++
    if(used===0)head++
    else pending++
    continue
   }
   if(frame.length===1)shortOk++
   // Preserve timing only for internal gaps. Do not extend either end of the utterance.
   if(pending){
    used=Math.min(pcm.length,used+lastSize*pending)
    filled+=pending
    pending=0
   }
   lastSize=mono.length
   if(used+mono.length>pcm.length){pcm.set(mono.subarray(0,pcm.length-used),used);used=pcm.length;break}
   pcm.set(mono,used);used+=mono.length
  }
  const audio=pcm.subarray(0,used)
  let energy=0,peak=0
  for(const x of audio){energy+=x*x;peak=Math.max(peak,Math.abs(x))}
  const info={bad,packets,shortOk,shortBad,head,middle:filled,tail:pending,shortHeader,ms:Math.round(used/16),db:Math.round(10*Math.log10(Math.max(1e-10,energy/(used||1))))}
  if(used<3200||peak<.0005||bad>packets*.30)return {tooShort:true,...info}
  const result=classify(audio,command,level)
  if(command||result.awake)info.levels=envelope(audio)
  return {...result,...info}
 }catch{return {error:true,bad}}
}
export function envelope(samples){
 return Array.from({length:20},(_,i)=>{
  const a=Math.floor(i*samples.length/20),b=Math.floor((i+1)*samples.length/20)
  let power=0
  for(let j=a;j<b;j++)power+=samples[j]*samples[j]
  return Math.max(0,Math.min(20,Math.round(20+4*Math.log10(Math.max(1e-8,power/(b-a||1))))))
 })
}
parentPort?.on('message',async job=>parentPort.postMessage(await decode(job)))
parentPort?.postMessage({ready:true})

