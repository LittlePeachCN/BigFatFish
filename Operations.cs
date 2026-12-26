using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
using System.Windows.Media;

public class SongInfo {
 public string songId,title,artist,album;
 public long? hearts,plays,pop,comments;
 public double? score;
 public string edition;
 public bool chosen,blocked;public int? identity,fit,total;public string explain;
}
partial class Fish {
 class Usage {
  public long attempts,ok,errors,cancelled,ms,tokens,reported,peak;
 }
 readonly Dictionary<string,Usage> usage=new Dictionary<string,Usage>();
 readonly Dictionary<int,RuntimeEvent> tasks=new Dictionary<int,RuntimeEvent>();
 readonly List<RuntimeEvent> musicHistory=new List<RuntimeEvent>();
 RuntimeEvent selectedSong;
 readonly DispatcherTimer update=new DispatcherTimer{Interval=TimeSpan.FromSeconds(1)};
 bool paused,statsDirty=true,queueDirty=true;
 readonly Dictionary<int,TextBlock> durations=new Dictionary<int,TextBlock>();
 static string Duration(RuntimeEvent e){return Math.Max(0,(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-e.started)/1000)+" 秒";}
 long spoken,typed,answered,orders;
 string reportText="",statText="";
 TextBlock Line(string text,string color="Ink",double size=14,bool bold=false){
  var x=new TextBlock{Text=text??"",TextWrapping=TextWrapping.Wrap,VerticalAlignment=VerticalAlignment.Center,FontSize=size,FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal};
  x.SetResourceReference(TextBlock.ForegroundProperty,color);return x;
 }
 Border Tile(UIElement child,string color="Soft"){
  var b=new Border{Child=child,Padding=new Thickness(14,11,14,11),Margin=new Thickness(0,0,0,9),CornerRadius=new CornerRadius(10)};
  b.SetResourceReference(Border.BackgroundProperty,color);return b;
 }
 Grid Fields(string[] values,double[] widths,bool header=false,bool selected=false){
  var g=new Grid();
  for(int i=0;i<values.Length;i++){
   g.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(widths[i],GridUnitType.Star)});
   var x=Line(values[i],header?"Muted":selected?"Blue":"Ink",header?12:13,selected);
   x.Margin=new Thickness(0,1,5,1);Grid.SetColumn(x,i);g.Children.Add(x);
  }
  return g;
 }
 void InitOperations(){
  Click("ToggleQueue",()=>SendQueue(paused?"resume":"pause",0));
  Click("DropWaiting",()=>{
   if(MessageBox.Show(this,"清空等待转写、处理、点歌和播报的任务？已经执行中的任务将继续。","清空等待项",MessageBoxButton.YesNo,MessageBoxImage.Question,MessageBoxResult.No)==MessageBoxResult.Yes)SendQueue("clear",0);
  });
  InitMusicPanel();
  Click("ClearMusic",()=>{musicHistory.Clear();selectedSong=null;PanelSend("forgetRows");RenderMusic();});
  Click("CopyStats",()=>{RenderStats();Clipboard.SetText(statText);});
  Click("Report",()=>Clipboard.SetText(reportText));
  B("Report").IsEnabled=false;
  Click("Diagnose",Diagnose);
  update.Tick+=(s,e)=>{
   if(currentPage=="Tasks"){
    if(queueDirty)RenderQueue();
    else foreach(var item in durations){RuntimeEvent entry;if(tasks.TryGetValue(item.Key,out entry))item.Value.Text=Duration(entry);}
   }
   if(currentPage=="Metrics"&&statsDirty)RenderStats();
  };
  Closed+=(s,e)=>update.Stop();
 }
 void OpenOperations(string id){
  foreach(string n in new[]{"Music","Metrics","Tasks","Health"})ShowPanel(n+"Page",n==id);
  if(id=="Tasks"||id=="Metrics")update.Start();else update.Stop();
  if(id=="Tasks")RenderQueue();
  if(id=="Music")RenderMusic();
  if(id=="Metrics")RenderStats();
 }
 void SendQueue(string action,int id){
  if(proc==null||requestedStop||mode!="dry"&&mode!="live")return;
  try{byte[] data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="queue",action=action,id=id})+"\n");
   proc.StandardInput.BaseStream.Write(data,0,data.Length);proc.StandardInput.BaseStream.Flush();
  }catch{Log("队列操作未送达，请检查后台连接。","注意");}
 }
 static bool Waiting(RuntimeEvent e){return e.state=="pending"||e.state=="ready"||e.state=="audio";}
 void RenderQueue(){
  queueDirty=false;durations.Clear();
  var panel=N<StackPanel>("QueueList");
  bool enabled=proc!=null&&!requestedStop&&(mode=="live"||mode=="dry");
  B("ToggleQueue").IsEnabled=enabled;B("ToggleQueue").Content=paused?"恢复接收":"暂停接收";
  B("DropWaiting").IsEnabled=enabled&&tasks.Values.Any(Waiting);
  int waiting=tasks.Values.Count(Waiting);
  TextAt("QueueHint",(!enabled&&!check?"助手未运行":paused?"已暂停接收":"接收中")+"   ·   执行中 "+(tasks.Count-waiting)+"   ·   等待 "+waiting);
  ShowPanel("QueueEmpty",tasks.Count==0);
  panel.Children.Clear();
  if(tasks.Count==0)return;
  var widths=new double[]{1,2,1.2,2.5,1.2,1};
  panel.Children.Add(Tile(Fields(new[]{"编号","成员","来源","进度","已用时","操作"},widths,true),"Card"));
  foreach(var pair in tasks.OrderBy(x=>x.Key)){
   int id=pair.Key;var e=pair.Value;
   long seconds=Math.Max(0,(DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()-e.started)/1000);
   string phase,label;
   string stage=phases.TryGetValue(id,out phase)&&apiNames.TryGetValue(phase,out label)?"正在"+label:e.detail;
   var g=Fields(new[]{"#"+id,e.label,e.source=="text"?"文字":"语音",stage,seconds+" 秒",""},widths);
   durations[id]=(TextBlock)g.Children[4];
   var btn=new Button{Content="取消",Height=30,Padding=new Thickness(2,0,2,0),IsEnabled=enabled,ToolTip="取消此任务，不撤回已经发送的指令"};
   btn.Click+=(s,a)=>SendQueue("cancel",id);Grid.SetColumn(btn,5);g.Children.Add(btn);
   panel.Children.Add(Tile(g));
  }
 }
 void RecordEvent(RuntimeEvent e){
  if(e.type=="task"||e.type=="api_start"||e.type=="api_end")queueDirty=true;
  if(e.type=="task"){
   if(e.state=="done")tasks.Remove(e.id);
   else{
    if(!tasks.ContainsKey(e.id)){if(e.source=="voice")spoken++;if(e.source=="text")typed++;}
    tasks[e.id]=e;
   }
  }else if(e.type=="queue_state"){paused=e.paused;Tick();if(currentPage=="Tasks")RenderQueue();}
  else if(e.type=="playback"){
   ShowPlayback(e);return;
  }else if(e.type=="song_context"){musicContext=e.context;if(musicTab==2&&currentPage=="Music")RenderExtra();return;
  }else if(e.type=="music_result"){if(e.source=="internal"&&fishStatus!=null&&fishQr.Source==null)fishStatus.Text=e.text;NoticeMusic(e.text);Log(e.text,"点歌");return;
  }else if(e.type=="receipt"){
   var item=musicHistory.FirstOrDefault(x=>x.key==e.key&&e.key!=null);
   if(item==null)return;
   item.state=e.state;
   item.detail=(item.detail??"已发至频道")+" → "+e.state;
   if(item.detail.Length>240)item.detail=item.detail.Substring(item.detail.Length-200);
   TextBlock current;
   if(currentPage=="Music"&&musicTab==1&&TextOf("SongFilter").Trim().Length==0&&musicLabels.TryGetValue(item,out current)){
    current.Text=item.time+"  ·  "+item.state;
    if(item==selectedSong&&item==lastDetail){
     displayState.Text=MusicState(item);
     displayReceipt.Text="播放反馈    "+item.detail;
     displayReceipt.Visibility=Visibility.Visible;
    }
   }else QueueMusicRefresh();
   return;
  }else if(e.type=="music"){
   if(e.state=="已发至频道")orders++;
   e.time=DateTime.Now.ToString("HH:mm:ss");
   if(musicHistory.Count>=60)musicHistory.RemoveAt(59);
   if(selectedSong==null||musicHistory.Count==0||selectedSong==musicHistory[0]||!musicHistory.Contains(selectedSong))selectedSong=e;
   musicHistory.Insert(0,e);
   QueueMusicRefresh();
  }else if(e.type=="reply_sent"){answered++;}
  else if(e.type=="api_end"&&e.kind!=null&&apiNames.ContainsKey(e.kind)){
   Usage u;if(!usage.TryGetValue(e.kind,out u))usage[e.kind]=u=new Usage();
   u.attempts+=Math.Max(1,e.attempt);
   if(String.IsNullOrEmpty(e.code)){u.ok++;u.ms+=e.ms;u.peak=Math.Max(u.peak,e.ms);}
   else if(e.code=="CANCELLED")u.cancelled++;else u.errors++;
   if(e.tokens.HasValue){u.tokens+=e.tokens.Value;u.reported++;}
  }else return;
  statsDirty=true;
 }
 static string Value(long? n){return n.HasValue?n.Value.ToString("N0"):"未知";}
 readonly Dictionary<RuntimeEvent,TextBlock> musicLabels=new Dictionary<RuntimeEvent,TextBlock>();
 TextBlock displayState,displayReceipt;
 static string MusicState(RuntimeEvent r){return String.Join("   ·   ",new[]{r.artist,r.label,r.state}.Where(x=>!String.IsNullOrEmpty(x)));}
 void RenderAnalysis(){
  musicLabels.Clear();
  var panel=N<StackPanel>("MusicRows");panel.Children.Clear();
  var query=TextOf("SongFilter").Trim();
  var filtered=query.Length==0?musicHistory:musicHistory.Where(m=>String.Join(" ",new[]{m.title,m.artist,m.label,m.input,m.state,m.command}.Concat((m.candidates??new SongInfo[0]).Select(x=>x.title+" "+x.artist+" "+x.songId))).IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0).ToList();
  if(!filtered.Any())panel.Children.Add(Line("没有匹配的请求","Muted",13));
  if(!filtered.Contains(selectedSong))selectedSong=filtered.FirstOrDefault();
  foreach(var item in filtered){
   var row=new StackPanel();
   var title=Line(item.title,item==selectedSong?"Blue":"Ink",14,true);title.TextWrapping=TextWrapping.NoWrap;title.TextTrimming=TextTrimming.CharacterEllipsis;title.Width=154;title.ToolTip=item.title;row.Children.Add(title);
   var sub=Line(item.time+"  ·  "+item.state,"Sub",12);sub.Width=154;sub.TextWrapping=TextWrapping.NoWrap;sub.TextTrimming=TextTrimming.CharacterEllipsis;row.Children.Add(sub);musicLabels[item]=sub;
   var btn=new Button{Content=row,Height=62,Margin=new Thickness(0,1,0,5),Padding=new Thickness(10,10,10,10)};
   btn.SetResourceReference(Button.BackgroundProperty,item==selectedSong?"Tint":"Soft");
   btn.SetResourceReference(Button.BorderBrushProperty,item==selectedSong?"Blue":"Soft");
   btn.Click+=(s,e)=>{selectedSong=item;RenderMusic();};
   panel.Children.Add(btn);
  }
  var r=selectedSong;
  ShowPanel("NoMusic",r==null);ShowPanel("MusicScroll",r!=null);
  var p=N<StackPanel>("MusicDetail");p.Children.Clear();if(r==null)return;
  p.Children.Add(Line(r.title,"Ink",21,true));
  displayState=Line(MusicState(r),"Blue",13);p.Children.Add(displayState);
  var box=new StackPanel{Margin=new Thickness(0,17,0,15)};
  Action<string,string> field=(k,v)=>{if(!String.IsNullOrWhiteSpace(v)){var t=Line(k+"    "+v,"Sub",13);t.Margin=new Thickness(0,4,0,4);box.Children.Add(t);}};
  field(r.source=="voice"?"语音转写":"请求内容",r.input);
  field("搜索词",String.Join("  /  ",r.queries??new string[0]));
  displayReceipt=Line("播放反馈    "+r.detail,"Sub",13);displayReceipt.Margin=new Thickness(0,4,0,4);
  displayReceipt.Visibility=String.IsNullOrEmpty(r.detail)?Visibility.Collapsed:Visibility.Visible;
  box.Children.Add(displayReceipt);field("判断",r.reason);field("排序指标",r.metric);field("频道指令",r.command);
  p.Children.Add(box);
  var songs=r.candidates??new SongInfo[0];
  if(songs.Length>0){
   p.Children.Add(Line("同曲候选  ·  "+r.count+(r.count>songs.Length?"（展示前 30 个）":""),"Ink",15,true));
   p.Children.Add(Line("来源 · 网易云曲库    参考分仅用于对比，不代表 DS 的决策权重。","Sub",12));
   var widths=new double[]{3.2,1.35,1.3,.8};
   p.Children.Add(Tile(Fields(new[]{"版本 / 专辑","播放量","红心","热度"},widths,true),"Card"));
   foreach(var s in songs){
    var block=new StackPanel();
    block.Children.Add(Fields(new[]{(s.chosen?"✓  ":"")+s.artist+"《"+s.title+"》",Value(s.plays),Value(s.hearts),Value(s.pop)},widths,false,s.chosen));
    block.Children.Add(Line("#"+s.songId+"   "+s.album+(String.IsNullOrEmpty(s.edition)?"":"   "+s.edition)+(s.comments.HasValue?"   评论 "+Value(s.comments):"")+(s.score.HasValue?"   人气 "+s.score.Value.ToString("0.0"):""),"Muted",12));
    CandidateActions(block,r,s);
    p.Children.Add(Tile(block,s.chosen?"Tint":"Soft"));
   }
  }
  if(lastDetail!=r)N<ScrollViewer>("MusicScroll").ScrollToTop();lastDetail=r;
 }
 void RenderStats(){
  statsDirty=false;
  var panel=N<StackPanel>("StatsList");panel.Children.Clear();ShowPanel("StatsEmpty",false);
  var summary=new[]{"语音任务  "+spoken,"文字任务  "+typed,"频道回答  "+answered,"音乐指令  "+orders};
  panel.Children.Add(Tile(Fields(summary,new double[]{1,1,1,1},false,true),"Tint"));
  var sb=new StringBuilder("DeepSpeak v1.1.0 Beta.1 R1 运行统计\n"+String.Join("    ",summary)+"\n");
  var widths=new double[]{1.5,.95,.8,.8,.8,1.2,1.2,1.4};
  Action<string[],bool> show=(a,h)=>{panel.Children.Add(Tile(Fields(a,widths,h),h?"Card":"Soft"));sb.AppendLine(String.Join("\t",a));};
  show(new[]{"服务","尝试","成功","失败","取消","平均 ms","最慢 ms","Token"},true);
  foreach(var p in apiNames){
   Usage u;if(!usage.TryGetValue(p.Key,out u))u=new Usage();
   show(new[]{p.Value,""+u.attempts,""+u.ok,""+u.errors,""+u.cancelled,u.ok>0?""+Math.Round((double)u.ms/u.ok):"—",u.ok>0?""+u.peak:"—",u.reported==0?"—":u.tokens.ToString("N0")+(u.reported<u.ok?" *":"")},false);
  }
  string note="尝试含重试，成功和失败按最终结果计。耗时只统计成功请求。Token 仅累计接口返回的数值，* 表示数据不全。";
  panel.Children.Add(Line(note,"Muted",12));statText=sb.AppendLine(note).ToString();
 }
}
partial class Fish {
 bool musicRefreshPending;
 void QueueMusicRefresh(){
  if(musicRefreshPending||currentPage!="Music"||musicTab!=1&&musicTab!=3)return;
  musicRefreshPending=true;
  Dispatcher.BeginInvoke(DispatcherPriority.Background,new Action(FlushMusic));
 }
 void FlushMusic(){
  if(!musicRefreshPending)return;
  musicRefreshPending=false;
  if(!closing&&currentPage=="Music"&&(musicTab==1||musicTab==3))RenderMusic();
 }
 void MusicBenchmark(){
  Navigate("Music");SwitchMusic(1);
  var sample=selectedSong.candidates;
  musicHistory.Clear();
  for(int i=0;i<60;i++)musicHistory.Add(new RuntimeEvent{key="demo"+i,time="10:00:00",title="演示歌曲 "+i,state="已发至频道",candidates=sample,count=2});
  selectedSong=musicHistory[0];RenderMusic();root.UpdateLayout();
  var values=new List<long>();
  for(int j=0;j<5;j++){
   var sw=Stopwatch.StartNew();
   for(int i=0;i<20;i++)RecordEvent(new RuntimeEvent{type="receipt",key="demo"+i,state=j%2==0?"已入队":"正在播放"});
   FlushMusic();root.UpdateLayout();sw.Stop();
   if(!displayState.Text.Contains(selectedSong.state)||!displayReceipt.Text.Contains(selectedSong.state)||musicHistory.Take(20).Any(x=>!musicLabels[x].Text.Contains(x.state)||x.state!=(j%2==0?"已入队":"正在播放")))throw new Exception("回执缺失");
   values.Add(sw.ElapsedMilliseconds);
  }
  File.WriteAllText("music-bench.txt",String.Join(",",values));
 }
 bool OperationsCheck(){
  var now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
  Receive(json.Serialize(new {v=1,type="music",state="在线测试",title="远海来信",artist="示例歌手",label="本机",key="sample",source="text",reason="同曲版本比较（演示数据）",metric="红心",input="播放远海来信",command="!w https://music.163.com/song?id=123",queries=new[]{"远海来信 示例歌手","远海来信"},count=2,candidates=new[]{
   new SongInfo{songId="123",artist="示例歌手",title="远海来信",album="潮汐",identity=100,fit=100,total=100,score=100,explain="选中 · 原唱候选通过核验",chosen=true,hearts=8153,pop=90},
   new SongInfo{songId="456",artist="示例歌手",title="远海来信 (Live)",album="演唱会",identity=30,fit=0,total=29,score=81,explain="版本标签与请求不符",hearts=1423,pop=55}}}));
  Navigate("Music");ShowPlayback(new RuntimeEvent{state="正在播放",title="远海来信",artist="示例歌手",album="潮汐",label="本机",next="沿岸灯火",playMode="随机播放",total="已加载 32 首",queueTitles=new[]{"沿岸灯火","蓝色时刻","远方航线"}});Snapshot("Music.png");
  for(int index=1;index<musicPages.Length;index++){SwitchMusic(index);
   if(index==5){
    Receive(json.Serialize(new {v=1,type="local_audio",state="播放中",key="1317285056",quality="极高 320 kbps",kbps=128,buffered=2880,count=4000,late=0,underruns=0,maxGap=24,recentGap=21,fps=50.0,meanGap=20.0}));
    if(!audioRunning||bufferBar.Value!=2880||!audioSource.Text.Contains("320 kbps")||!audioCounts.Text.Contains("50"))return false;
   }
   Snapshot("Music"+index+".png");}
  SwitchMusic(0);
  DispatchEvent(new RuntimeEvent{type="task",source="voice",state="voice",detail="开始播报",id=11,started=now-14000,label="成员甲"});
  DispatchEvent(new RuntimeEvent{type="task",source="text",state="running",detail="处理中",id=12,started=now-3000,label="成员乙"});
  DispatchEvent(new RuntimeEvent{type="api_start",kind="search",id=12});
  DispatchEvent(new RuntimeEvent{type="task",source="voice",state="pending",detail="等待处理",id=13,started=now-1000,label="成员丙"});
  Navigate("Tasks");Snapshot("Tasks.png");
  bool valid=tasks.Count==3&&selectedSong.candidates[0].plays==null&&selectedSong.candidates[0].hearts==8153;
  DispatchEvent(new RuntimeEvent{type="api_end",kind="search",attempt=2,ms=560});
  DispatchEvent(new RuntimeEvent{type="api_end",kind="chat",attempt=1,ms=850,tokens=1530});
  DispatchEvent(new RuntimeEvent{type="api_end",kind="tts",attempt=1,code="TIMEOUT"});
  Set("Moon",true);Navigate("Metrics");Snapshot("Metrics.png");
  valid=valid&&usage["search"].attempts==2&&usage["tts"].errors==1&&usage["chat"].tokens==1530;
  Navigate("Health");ShowHealth(new Dictionary<string,string>{{"Node.js","正常"},{"语音组件","正常"},{"DeepSeek 网络","未检测"},{"网易云网络","未检测"}});Snapshot("Health.png");
  Set("Sun",true);ResetRuntime();Navigate("Home");Tick();
  return valid&&tasks.Count==0;
 }
}
