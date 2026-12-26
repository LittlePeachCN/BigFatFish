using System;
using System.Linq;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

public class RuntimeEvent {
 public string quality;public int kbps,buffered,late,underruns,maxGap,recentGap;public double meanGap,fps;
 public string album,artwork,cover,next,playMode,total;public string[] queueTitles,queueKeys;public RuntimeEvent[] context;public bool online;
 public SongRule rule;public string action;
 public int[] levels;
 public int v,id,slot,count,attempt,ms,status;
 public long? tokens;
 public string source,type,state,message,label,data,item,kind,code,key,text;
 public Peer[] items;
 public string input,reason,artist,title,command,detail,time,metric,lane;
 public string[] queries;
 public SongInfo[] candidates;
 public long started;
 public bool paused;
}
public class LogRow {
 public string Time{get;set;}
 public string Label{get;set;}
 public string Message{get;set;}
 public Brush Ink{get;set;}
 public Brush Tint{get;set;}
}
partial class Fish {
 readonly Dictionary<int,DateTime> listening=new Dictionary<int,DateTime>();
 readonly Dictionary<int,string> phases=new Dictionary<int,string>();
 readonly Dictionary<int,string> jobs=new Dictionary<int,string>();
 readonly ObservableCollection<LogRow> rows=new ObservableCollection<LogRow>();
 static readonly Dictionary<string,Brush> palette=new Dictionary<string,Brush>();
 static Brush ColorOf(string hex){
  Brush b;if(!palette.TryGetValue(hex,out b)){b=(Brush)new BrushConverter().ConvertFromString(hex);b.Freeze();palette[hex]=b;}return b;
 }
 bool scrollQueued;
 void Log(string line,string label="系统"){
  if(String.IsNullOrWhiteSpace(line))return;
  string time=DateTime.Now.ToString("HH:mm:ss");
  bool warn=label=="注意"||label=="错误";
  if(rows.Count>=160){rows.RemoveAt(0);history.RemoveAt(0);}
  history.Add(time+"   "+label+"   "+line);
  rows.Add(new LogRow{Time=time,Label=label,Message=line,Ink=ColorOf(warn?"#A04D1E":label=="唤醒"?"#007879":"#265FCC"),Tint=ColorOf(warn?"#FFE9D7":label=="唤醒"?"#D6F3F2":"#E2ECFF")});
  if(scrollQueued)return;
  scrollQueued=true;
  Dispatcher.BeginInvoke(DispatcherPriority.Background,new Action(()=>{
   scrollQueued=false;if(!closing&&rows.Count>0)N<ListBox>("Events").ScrollIntoView(rows[rows.Count-1]);
  }));
 }
 void Tick(){
  var now=DateTime.UtcNow;
  foreach(var id in listening.Where(p=>p.Value<=now).Select(p=>p.Key).ToArray())listening.Remove(id);
  int n=listening.Count;TextAt("JobsValue",jobs.Count.ToString());
  string title=headline,detail=hint;
  if(jobs.Count>0){
   title=jobs.ContainsValue("voice")?"正在播报":jobs.ContainsValue("music")?"正在点歌":jobs.ContainsValue("asr")?"正在转写":"正在处理";
   if(!jobs.ContainsValue("voice")&&!jobs.ContainsValue("music")){
    if(phases.ContainsValue("search")||phases.ContainsValue("planner"))title="正在联网查询";
    else if(phases.ContainsValue("tts"))title="正在合成语音";
    else if(phases.ContainsValue("chat"))title="正在思考";
   }
   detail="当前 "+jobs.Count+" 个请求 · 可继续唤醒或提问";
  }
  if(n>0){
   int sec=(int)Math.Ceiling((listening.Values.Max()-now).TotalSeconds);
   title=(n>1?n+" 人已唤醒":"我在听")+" · "+sec+" 秒";
   detail=n>1?"各自独立计时，显示最长剩余时间":"请说出歌名或问题，其他人的回答会继续";
  }
  if(paused){detail="暂停接收新请求 · 已接收的任务继续处理";if(jobs.Count==0)title="已暂停接收";}
  TextAt("Badge",badge);TextAt("Headline",title);TextAt("Hint",detail);RefreshCompact();
  if(n==0)clock.Stop();else if(!clock.IsEnabled)clock.Start();
 }
 void ResetRuntime(){
  ResetMusicPanel();ShowLevels(new int[20]);tasks.Clear();queueDirty=true;listening.Clear();jobs.Clear();phases.Clear();clock.Stop();}
 void Receive(string line){
  if(String.IsNullOrWhiteSpace(line))return;
  if(!line.StartsWith("{")){Log(line,"注意");return;}
  try{
   var e=json.Deserialize<RuntimeEvent>(line);
   if(e!=null&&e.v==1)DispatchEvent(e);
  }catch{Log("无法读取后台事件，请检查程序与脚本版本。","注意");}
 }
 void DispatchEvent(RuntimeEvent e){
  if(e.type=="resolve_audio"||e.type=="resolve_playlist"){AutoResolve(e);return;}
  if(e.type=="local_audio"){ShowAudio(e);return;}
  if(e.type=="meter"){ShowLevels(e.levels);return;}
  RecordEvent(e);Stats(e);
  switch(e.type){
   case "conversation":Conversation(e);return;
   case "peers":online=e.items??new Peer[0];return;
   case "song_edit":EditSongRule(e);return;
   case "note":AddNote(e.key,e.text);return;
   case "reader_voice":SaveReaderVoice(e.key,e.text);return;
   case "reader_stop":StopAnswer();return;
   case "reader_audio":if(requestedStop)return;LocalAudio(e.state,e.data,true);return;
   case "audio":LocalAudio(e.state,e.data);return;
   case "cue":if(On("Chime")&&(mode=="dry"||mode=="probe")&&DateTime.UtcNow>=localUntil)PlayCue();return;
   case "channel":if(mode=="list"&&e.item!=null)channels.Add(e.item);return;
   case "api_start":if(jobs.ContainsKey(e.id)){phases[e.id]=e.kind;Tick();}return;
   case "api_end":if(phases.Remove(e.id))Tick();ApiResult(e);return;
   case "task":
    if(e.state=="done"){jobs.Remove(e.id);phases.Remove(e.id);}else jobs[e.id]=e.state;
    Tick();Log(e.message,"队列");return;
   case "log":Log(e.message,e.label??"系统");return;
   case "state":break;
   default:return;
  }
  switch(e.state){
   case "wake":listening[e.slot]=DateTime.UtcNow.AddSeconds(15);Tick();break;
   case "release":case "heard":listening.Remove(e.slot);Tick();break;
   case "joined":ResetRuntime();fishJoined=true;Status(ModeText()+"  /  #"+Id(),"已加入语音频道","正在确认超级歌姬是否在线…",true);break;
   case "qa":Status(ModeText()+" / 语音问答","等待「"+runWakeWord+"」","超级歌姬离线，可在本地播放页手动点歌",true);break;
   case "internal":Status(ModeText()+" / 内置点歌","等待「"+runWakeWord+"」",mode=="dry"?"试运行只预览":"语音与频道 @ 点歌使用内置播放器",true);break;
   case "ready":Status(ModeText()+"  /  #"+Id(),"等待「"+runWakeWord+"」",mode=="probe"?"仅在本机检测，不上传语音":mode=="dry"?"点歌仅预览，回答仅在本机播放":"唤醒后，15 秒内开始点歌或提问",true);break;
   case "paused":Status("等待歌姬","语音检测已暂停","请核对超级歌姬的昵称或 UID");break;
   case "left":ResetRuntime();StopAnswer();Status("频道已变更","语音检测已暂停","请停止后重新连接");break;
   case "disconnected":ResetRuntime();StopAnswer();Status("连接中断","正在重新连接","等待 TeamSpeak 服务器响应…");break;
  }
  Log(e.message,e.state=="wake"||e.state=="probe"?"唤醒":"连接");
 }
 static readonly Dictionary<string,string> apiNames=new Dictionary<string,string>{{"chat","问答"},{"music","选曲"},{"planner","网页规划"},{"asr","转写"},{"search","搜索"},{"tts","合成"}};
 static readonly Dictionary<string,string> errors=new Dictionary<string,string>{{"AUTH","密钥无效"},{"BALANCE","余额不足"},{"FORBIDDEN","权限不足"},{"RATE_LIMIT","请求限流"},{"NETWORK","网络异常"},{"UPSTREAM","服务异常"},{"FORMAT","返回格式异常"},{"TIMEOUT","超时"},{"TLS","安全连接失败"}};
 void ApiResult(RuntimeEvent e){
  if(e.code=="CANCELLED")return;
  string name,reason;
  if(!apiNames.TryGetValue(e.kind,out name))return;
  var text=(e.id>0?"#"+e.id+" · ":"")+name+" "+e.ms+" ms"+(e.tokens.HasValue?" · "+e.tokens+" tokens":"")+(e.attempt>1?" · 已重试":"");
  if(String.IsNullOrEmpty(e.code))Log(text,"统计");
  else Log(text+" · "+(errors.TryGetValue(e.code,out reason)?reason:(!String.IsNullOrEmpty(e.code)?"连接异常 ("+e.code+")":"请求失败"))+(e.status>=400?" HTTP "+e.status:""),"注意");
 }
 // One dispatcher call per batch. Flush unread events before releasing a process.
 sealed class Inbox {
  readonly Queue<string> pending=new Queue<string>();
  readonly Fish owner;
  readonly Process process;
  bool scheduled;
  int skipped;
  public Inbox(Fish f,Process p){owner=f;process=p;}
  public void Push(string line){
   if(line==null)return;
   lock(pending){if(pending.Count>=512&&line.StartsWith("{\"v\":1,\"type\":\"log\"")){skipped++;return;}pending.Enqueue(line);if(scheduled)return;scheduled=true;}
   Post();
  }
  void Post(){owner.Dispatcher.BeginInvoke(DispatcherPriority.Background,new Action(()=>Drain(64)));}
  public void Drain(int limit){
   while(limit-->0){
    string line;
    lock(pending){if(pending.Count==0){scheduled=false;if(skipped>0&&owner.proc==process&&!owner.closing)owner.Log("日志繁忙，已略过 "+skipped+" 条普通消息。","注意");skipped=0;return;}line=pending.Dequeue();}
    if(!owner.closing&&owner.proc==process)owner.Receive(line);
   }
   Post();
  }
 }
}
