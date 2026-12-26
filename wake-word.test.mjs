import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {compileWakeWord,normalizeWakeWord,stripWakePrefix,MODEL_DIR} from './wake-word.mjs'
test('默认关键词保持原有模型，中文自定义词正确映射，拒绝非法输入',()=>{
 assert.equal(compileWakeWord(),readFileSync('fish.txt','utf8').trim())
 assert.equal(compileWakeWord('小助手'),'x iǎo zh ù sh ǒu @小助手')
 assert.equal(compileWakeWord('深海之声'),'sh ēn h ǎi zh ī sh ēng @深海之声')
 assert.equal(compileWakeWord('小爱'),'x iǎo ài @小爱')
 assert.equal(normalizeWakeWord(' 小助手 '),'小助手')
 for(const invalid of ['','鱼','DeepSpeak','鱼鱼!','一二三四五六',null])assert.throws(()=>normalizeWakeWord(invalid))
 assert.throws(()=>compileWakeWord('㐂㐂'))
 assert.equal(stripWakePrefix('小助手，切歌','小助手'),'切歌')
 assert.equal(stripWakePrefix('大肥鱼，切歌','小助手'),'大肥鱼，切歌')
})
function pcm(file){
 const b=readFileSync(file)
 for(let i=12;i+8<b.length;){const n=b.readUInt32LE(i+4);if(b.toString('ascii',i,i+4)==='data')return Float32Array.from({length:n/2},(_,j)=>b.readInt16LE(i+8+j*2)/32768);i+=8+n+(n%2)}
 throw Error('missing PCM')
}
async function run(word,audio){
 const script="import {parentPort,workerData} from 'node:worker_threads';import {wake} from "+JSON.stringify(new URL('./ds-worker.mjs',import.meta.url).href)+";parentPort.postMessage({result:wake(workerData.audio,'high')})"
 const worker=new Worker(script,{eval:true,workerData:{wakeWord:word,audio}})
 try{return await new Promise((resolve,reject)=>{worker.on('error',reject);worker.on('message',m=>{if(m.result)resolve(m.result)})})}
 finally{await worker.terminate()}
}
test('实际离线模型：原生中文样本可命中自定义词，默认词不误唤醒',async()=>{
 const audio=pcm(MODEL_DIR+'test_wavs/4.wav').subarray(0,40000)
 assert.equal((await run('蒋友伯',audio)).awake,true)
 assert.notEqual((await run('大肥鱼',audio)).awake,true)
})
