using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

// The TS client stays in Node. The only data sent over stdout is a timing pulse.
static class FishClock {
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
 static extern IntPtr CreateWaitableTimerExW(IntPtr attr,string name,uint flags,uint access);
 [DllImport("kernel32.dll")]
 static extern bool SetWaitableTimer(IntPtr handle,ref long due,int period,IntPtr callback,IntPtr context,bool resume);
 [DllImport("kernel32.dll")]
 static extern uint WaitForSingleObject(IntPtr handle,uint timeout);
 [DllImport("kernel32.dll")]
 static extern bool CloseHandle(IntPtr handle);
 [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
 [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);
 static volatile bool stopping;
 static int Main(){
  IntPtr timer=CreateWaitableTimerExW(IntPtr.Zero,null,2,0x100002);
  bool fallback=timer==IntPtr.Zero;
  if(fallback){
   timer=CreateWaitableTimerExW(IntPtr.Zero,null,0,0x100002);
   if(timer==IntPtr.Zero)return 2;
   timeBeginPeriod(1);
  }
  try{
   var output=Console.OpenStandardOutput();
   ThreadPool.QueueUserWorkItem(_=>{
    try{Console.OpenStandardInput().ReadByte();}catch{}
    stopping=true;
    Thread.Sleep(250);
    Environment.Exit(0);
   });
   var watch=Stopwatch.StartNew();
   long step=Stopwatch.Frequency/50, next=step;
   byte[] tick={1};
   while(!stopping){
    long remaining=next-watch.ElapsedTicks;
    if(remaining>0){
     long due=-Math.Max(1,remaining*10000000/Stopwatch.Frequency);
     if(!SetWaitableTimer(timer,ref due,0,IntPtr.Zero,IntPtr.Zero,false)||WaitForSingleObject(timer,2000)!=0)return 3;
    }
    if(stopping)break;
    output.Write(tick,0,1);
    next+=step;
    long now=watch.ElapsedTicks;
    if(next-now<step/2)next=now+step;
   }
   return 0;
  }catch(IOException){return 0;}
  finally{CloseHandle(timer);if(fallback)timeEndPeriod(1);}
 }
}
