// Offline retry only. Estimate a persistent background per frequency bin.
// 32 ms Hann windows, 8 ms hop, inverse FFT with overlap-add.
const N=512,H=128
const table=f=>Float64Array.from({length:N},(_,i)=>f(2*Math.PI*i/N))
const cs=table(Math.cos),sn=table(Math.sin),hann=table(x=>.5-.5*Math.cos(x))
function fft(a,b,inverse=false){
 for(let i=1,j=0;i<N;i++){
  let bit=N>>1
  for(;j&bit;bit>>=1)j^=bit
  j^=bit
  if(i<j){let v=a[i];a[i]=a[j];a[j]=v;v=b[i];b[i]=b[j];b[j]=v}
 }
 for(let n=2;n<=N;n*=2){
  const half=n>>1
  for(let i=0;i<N;i+=n)for(let j=0;j<half;j++){
   const u=i+j,k=u+half,t=j*N/n
   const c=cs[t],s=inverse?sn[t]:-sn[t]
   const x=a[k]*c-b[k]*s,y=a[k]*s+b[k]*c
   a[k]=a[u]-x;b[k]=b[u]-y;a[u]+=x;b[u]+=y
  }
 }
}
export function noisy(x){
 let peak=0,energies=[]
 for(let i=0;i+320<=x.length;i+=320){
  let q=0
  for(let j=i;j<i+320;j++)q+=x[j]*x[j]
  energies.push(q);peak=Math.max(q,peak)
 }
 if(peak<1e-6)return false
 energies.sort((a,b)=>a-b)
 return energies[Math.floor(.2*energies.length)]>peak*.003
}
export function reduceMusic(x){
 const frames=[],bins=N/2+1,out=new Float32Array(x.length)
 for(let start=H-N;start<x.length;start+=H){
  const a=new Float64Array(N),b=new Float64Array(N),power=new Float64Array(bins)
  for(let j=0;j<N;j++)a[j]=(x[start+j]||0)*hann[j]
  fft(a,b)
  for(let j=0;j<bins;j++)power[j]=a[j]**2+b[j]**2
  frames.push({start,a,b,power})
 }
 const floor=new Float64Array(bins),temp=new Float64Array(frames.length)
 for(let j=0;j<bins;j++){
  for(let f=0;f<frames.length;f++)temp[f]=frames[f].power[j]
  temp.sort()
  floor[j]=temp[Math.floor(temp.length*.55)]
 }
 for(const {start,a,b,power} of frames){
  for(let j=0;j<N;j++){
   const k=Math.min(j,N-j)
   const gain=k<4?0.02:Math.max(.055,1-2.7*floor[k]/(power[k]+1e-14))
   a[j]*=gain;b[j]*=gain
  }
  fft(a,b,true)
  for(let j=0;j<N;j++)if(start+j>=0&&start+j<x.length)out[start+j]+=a[j]*hann[j]/(N*1.5)
 }
 return out
}
