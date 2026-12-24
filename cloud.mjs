import {deepseek} from './services.mjs'
export function wave(samples){
 const b=Buffer.alloc(44+samples.length*2)
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28)
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40)
 samples.forEach((x,i)=>b.writeInt16LE(Math.round(Math.max(-1,Math.min(x,1))*32767),44+2*i))
 return b
}
export async function transcribe(key,wav,send=fetch,signal){
 const body=new FormData()
 body.append('file',new Blob([wav],{type:'audio/wav'}),'speech.wav')
 const r=await deepseek('asr',key,{body,signal},send)
 if(!r.ok)throw Error('DeepSeek ASR HTTP '+r.status)
 const data=await r.json()
 return typeof data.text==='string'?data.text.trim():''
}
