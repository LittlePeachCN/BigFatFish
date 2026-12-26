import {readFileSync} from 'node:fs'
export const DEFAULT_WAKE_WORD='大肥鱼'
export const MODEL_DIR='./sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01/'
export function normalizeWakeWord(value=DEFAULT_WAKE_WORD){
 if(typeof value!=='string'||!/^\p{Script=Han}{2,5}$/u.test(value.trim()))throw Error('唤醒词须为 2–5 个中文汉字（推荐 3–4 字）')
 return value.trim()
}
export function compileWakeWord(value){
 const word=normalizeWakeWord(value)
 if(word===DEFAULT_WAKE_WORD)return 'd à f éi y ú @大肥鱼'
 const table=readFileSync(new URL('./han.txt',import.meta.url),'utf8').trim().split(' ')
 const tokens=new Set(readFileSync(new URL(MODEL_DIR+'tokens.txt',import.meta.url),'utf8').trim().split(/\r?\n/).map(line=>line.split(/\s+/)[0]))
 const phones=[]
 for(const c of word){
  const syllable=table[c.codePointAt(0)-0x3400]?.normalize('NFC')
  const parts=syllable?.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])(.+)$/)
  if(parts&&tokens.has(parts[1])&&tokens.has(parts[2]))phones.push(parts[1],parts[2])
  else if(syllable&&tokens.has(syllable)&&/^[a-zà-ǜ]+$/u.test(syllable))phones.push(syllable)
  else throw Error('唤醒词中的「'+c+'」不受本地普通话模型支持，请换一个字')
 }
 return phones.join(' ')+' @'+word
}
export function stripWakePrefix(text,word=DEFAULT_WAKE_WORD){
 if(typeof text!=='string')return text
 const s=text.trim()
 return s.startsWith(word)?s.slice(word.length).replace(/^[，,。！!？?、：:\s]+/u,''):text
}
