export const WINDOW_MS=15000
// Only completed bursts with a single isolated malformed header at their very end qualify.
// Never reclassify an interior error, real gap, or failed recognition as a clean packet.
export function isolatedTail(m){
 return !m.error&&!m.tooShort&&m.packets>10&&m.bad===1&&m.tail===1&&
  m.shortBad===1&&Number.isInteger(m.shortHeader)&&(m.shortHeader&3)>=2
}
export function tailReport(state,m){
 const repeat=state.byte===m.shortHeader
 state.byte=m.shortHeader
 state.count=repeat?state.count+1:1
 if(state.count!==1&&state.count!==3&&state.count%30!==0)return ''
 const code=m.shortHeader.toString(16).toUpperCase().padStart(2,'0')
 return '单字节尾包 0x'+code+' 无法解码 · '+(state.count===1?'已保留前 '+(m.packets-1)+' 包':'相同尾包连续出现 '+state.count+' 次')+' · 未补静音'
}
export function packetNote(m,probe=false){
 if(!m.packets)return ''
 const notes=[]
 if(probe&&m.shortOk)notes.push('单字节包正常解码 '+m.shortOk+' 个')
 if(m.bad){
   const where=[['开头',m.head],['中间',m.middle],['末尾',m.tail]].filter(([,n])=>n).map(([k,n])=>k+' '+n).join('、')
   notes.push('解码失败 '+m.bad+'/'+m.packets+' 包（'+where+'）')
   if(m.shortBad)notes.push('其中单字节 '+m.shortBad+' 个')
   if(m.bad>m.packets*.30)notes.push('本段未送识别')
 }
 return notes.join(' · ')
}
export function routeSegment(slot,job){
 if(!slot)return 'wake'
 if(slot.segment===job.segment)return 'skip'
 if(job.started>=slot.until)return 'wake'
 return job.partial?'skip':'command'
}
export class Segments {
  active=new Map()
  constructor(emit,isCommand=()=>false){this.emit=emit;this.isCommand=isCommand}
  feed(uid,v){
    let a=this.active.get(uid)
    // A TS end marker can be followed by a new PTT burst before the jitter timer.
    if(a?.ended && v.data.length && ((v.seq-a.endSeq)<<16>>16)>0){
      this.finish(uid);a=undefined
    }
    if(!a){
      if(!v.data.length||this.active.size>=12)return
      a={frames:new Map(),segment:Symbol(),started:Date.now(),seen:0};this.active.set(uid,a)
    }
    clearTimeout(a.timer)
    if(a.spent){
      if(!v.data.length)this.drop(uid)
      else a.timer=setTimeout(()=>this.drop(uid),370)
      return
    }
    if(v.data.length && v.data.length<=512)a.frames.set(v.seq,v.data)
    if(Date.now()-a.started>=WINDOW_MS&&this.isCommand(uid,a)&&a.frames.size>=5){
      a.spent=true
      const frames=[...a.frames].sort(([x],[y])=>((x-y)<<16)>>16).map(x=>x[1])
      a.frames.clear()
      this.emit(uid,frames,{segment:a.segment,started:a.started,partial:false})
      a.timer=setTimeout(()=>this.drop(uid),370)
      return
    }
    if(v.data.length&&a.frames.size>=90&&(a.frames.size-90)%50===0&&a.frames.size!==a.seen){
      a.seen=a.frames.size
      const sorted=[...a.frames].sort(([x],[y])=>((x-y)<<16)>>16)
      this.emit(uid,sorted.slice(-105).map(f=>f[1]),{segment:a.segment,started:a.started,partial:true})
    }
    // Never let a synthetic split in continuous audio become consent for a command.
    if(a.frames.size>=1600){
      const remain=[...a.frames].slice(-100)
      a.frames=new Map(remain);a.seen=0;a.long=true
    }
    if(!v.data.length){a.ended=true;a.endSeq=v.seq}
    a.timer=setTimeout(()=>this.finish(uid),a.ended?65:370)
  }
  finish(uid){
    const a=this.active.get(uid)
    if(!a)return
    this.active.delete(uid);clearTimeout(a.timer)
    if(a.frames.size<5)return
    const ordered=[...a.frames].sort(([x],[y])=>((x-y)<<16)>>16)
    this.emit(uid,ordered.map(f=>f[1]),{segment:a.segment,started:a.started,partial:!!a.long})
  }
  drop(uid){clearTimeout(this.active.get(uid)?.timer);this.active.delete(uid)}
  clear(){for(const a of this.active.values())clearTimeout(a.timer);this.active.clear()}
}
