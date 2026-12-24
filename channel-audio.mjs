import Opus from './vendor/opusscript/index.js'
import {setTimeout as delay} from 'node:timers/promises'

const frameSamples=960
const frameMs=20

// DeepSeek PCM is signed 16-bit mono at 24 kHz. TeamSpeak gets 48 kHz mono.
export function encodeAnswer(pcm,volume=1,maxSeconds=35){
 if(!pcm.length||pcm.length%2||pcm.length>48000*maxSeconds)throw Error('回答音频长度异常')
 let peak=0
 for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)))
 if(peak<16)throw Error('合成音频接近静音，请在在线测试中检查音色')
 const gain=Math.min(12,14000/peak)*volume
 const codec=new Opus(48000,1,Opus.Application.AUDIO)
 const frame=Buffer.alloc(frameSamples*2)
 const packets=[]
 let decodedPeak=0
 try{
  codec.setBitrate(48000)
  codec.encoderCTL(4006,0) // OPUS_SET_VBR: 120 bytes per 20 ms
  // One zero-padded frame drains the encoder's lookahead.
  const frames=Math.ceil(pcm.length/frameSamples)+1
  for(let n=0;n<frames;n++){
   frame.fill(0)
   for(let j=0;j<frameSamples;j+=2){
    const offset=n*frameSamples+j
    if(offset>=pcm.length)break
    const a=pcm.readInt16LE(offset)
    const b=offset+2<pcm.length?pcm.readInt16LE(offset+2):0
    frame.writeInt16LE(Math.round(a*gain),j*2)
    frame.writeInt16LE(Math.round((a+b)*gain/2),j*2+2)
   }
   const packet=codec.encode(frame,frameSamples)
   if(!packet.length||packet.length>484)throw Error('TS 音频帧大小异常')
   const samples=codec.decode(packet)
   if(samples.length!==frameSamples*2)throw Error('TS 音频帧时长异常')
   for(let i=0;i<samples.length;i+=2)decodedPeak=Math.max(decodedPeak,Math.abs(samples.readInt16LE(i)))
   packets.push(packet)
  }
 }finally{codec.delete()}
 if(decodedPeak<64*volume)throw Error('频道语音回解后接近静音')
 return {packets,db:Math.round(20*Math.log10(decodedPeak/32768))}
}

export async function sendAnswer(pcm,signal,valid,send,log,volume=1,maxSeconds=35){
 const {packets,db}=encodeAnswer(pcm,volume,maxSeconds)
 log('频道语音 · '+packets.length+' 帧 · 48 kHz · 回解峰值 '+db+' dBFS')
 let sent=0
 let deadline=performance.now()
 function endVoice(){
  if(!sent||!valid())return
  sent=0
  try{send(new Uint8Array(0),4)}catch{log('发送语音结束包失败')}
 }
 // End the old stream synchronously before a new wake cue starts.
 signal.addEventListener('abort',endVoice,{once:true})
 try{
  for(const packet of packets){
   signal.throwIfAborted()
   if(!valid())return
   try{send(packet,4)}catch{throw Error('TS 频道语音发送失败')}
   sent++
   deadline=Math.max(deadline+frameMs,performance.now()+10)
   await delay(Math.max(1,deadline-performance.now()),undefined,{signal})
  }
  log('回答已提交至频道 · '+(sent*frameMs/1000).toFixed(2)+' 秒')
 }finally{
  signal.removeEventListener('abort',endVoice)
  endVoice()
 }
}
