using System;
using System.Linq;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Imaging;
partial class Fish{
 int musicTab;
 RuntimeEvent lastDetail,playback;
 RuntimeEvent[] musicContext;
 string artUrl;
 readonly string[] musicPages={"正在播放","选曲分析","上下文","歌曲记忆库","播放控制","本地播放"};
 Button MusicButton(string title,Action action){
  var b=new Button{Content=title,Padding=new Thickness(13,0,13,0),Margin=new Thickness(0,0,7,5)};
  b.Click+=(s,e)=>{try{action();}catch(Exception ex){NoticeMusic(ex.Message);}};
  return b;
 }
 void InitMusicPanel(){
  for(int i=0;i<musicPages.Length;i++){
   var n=i;N<WrapPanel>("MusicTabs").Children.Add(MusicButton(musicPages[n],()=>SwitchMusic(n)));
  }
  foreach(var pair in new[]{new[]{"上一首","prev"},new[]{"下一首","next"},new[]{"暂停","pause"},new[]{"继续","resume"}}){
   var action=pair[1];N<UniformGrid>("LiveKeys").Children.Add(MusicButton(pair[0],()=>PanelSend(action)));
  }
  Click("AskNow",()=>PanelSend("now"));
  N<TextBox>("SongFilter").TextChanged+=(s,e)=>{if(musicTab==1)RenderAnalysis();};
  SwitchMusic(0);
 }
 void SwitchMusic(int n){
  musicTab=n;
  int i=0;
  foreach(Button b in N<WrapPanel>("MusicTabs").Children){
   b.SetResourceReference(Button.BackgroundProperty,i==n?"Blue":"Card");
   if(i==n)b.Foreground=Brushes.White;else b.SetResourceReference(Button.ForegroundProperty,"Sub");
   b.SetResourceReference(Button.BorderBrushProperty,i==n?"Blue":"Edge");i++;
  }
  ShowPanel("PanelNotice",false);
  ShowPanel("MusicLive",n==0);ShowPanel("MusicAnalysis",n==1);ShowPanel("MusicOther",n>1);
  RenderMusic();
 }
 void NoticeMusic(string text){TextAt("PanelNotice",text);ShowPanel("PanelNotice",true);}
 void PanelSend(string action,string key=null,string songId=null){
  if(proc==null||requestedStop||mode!="live"&&mode!="dry"){
   if(action!="forgetRows")NoticeMusic("请先启动正式运行或试运行。");
   return;
  }
  var data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="music_ui",action=action,key=key,songId=songId})+"\n");
  try{proc.StandardInput.BaseStream.Write(data,0,data.Length);proc.StandardInput.BaseStream.Flush();NoticeMusic("已提交操作，等待后台响应…");}
  catch{NoticeMusic("操作未送达，请检查连接。");}
 }
 void ResetMusicPanel(){
  playSerial++;playOwner=null;fishJoined=false;
  if(autoTicket!=null){autoTicket=null;CancelFish();}
  if(audioRunning){audioRunning=false;audioTitle.Text="播放监控  ·  已断开";bufferBar.Value=0;audioBuffer.Text="缓冲已清空";}
  musicContext=null;ShowPlayback(null);ShowPanel("PanelNotice",false);
  if(currentPage=="Music"&&musicTab>1)RenderExtra();
 }
 void RenderMusic(){
  if(musicTab==0)ShowPlayback(playback);
  else if(musicTab==1)RenderAnalysis();
  else RenderExtra();
 }
 void ShowPlayback(RuntimeEvent value){
  playback=value;var e=value??new RuntimeEvent();
  TextAt("PlayBadge",(e.state??"等待回执")+(String.IsNullOrEmpty(e.label)?"":"    /    "+e.label+" 点播"));
  foreach(var entry in new[]{new[]{"PlayTitle",e.title??"暂无播放信息"},new[]{"PlayArtist",e.artist??"等待超级歌姬返回曲目信息"},new[]{"PlayAlbum",e.album??""}}){
   TextAt(entry[0],entry[1]);N<TextBlock>(entry[0]).ToolTip=entry[1];
  }
  var imageKey=e.artwork??e.cover;
  if(artUrl!=imageKey){
   artUrl=imageKey;var art=N<Border>("SongArt");art.Background=null;
   if(!String.IsNullOrEmpty(e.artwork)&&e.artwork.Length<=40000){
    try{
     using(var stream=new System.IO.MemoryStream(Convert.FromBase64String(e.artwork))){
      var bitmap=new BitmapImage();bitmap.BeginInit();bitmap.CacheOption=BitmapCacheOption.OnLoad;
      bitmap.DecodePixelWidth=240;bitmap.StreamSource=stream;bitmap.EndInit();bitmap.Freeze();
      art.Background=new ImageBrush(bitmap){Stretch=Stretch.UniformToFill};
     }
    }catch{art.Background=null;}
   }else if(!String.IsNullOrEmpty(artUrl)&&System.Text.RegularExpressions.Regex.IsMatch(artUrl,@"^https://p[0-9]+\.music\.126\.net/")){
    try{
     var image=new BitmapImage();image.BeginInit();image.DecodePixelWidth=240;image.UriSource=new Uri(artUrl);image.EndInit();
     var target=artUrl;
     image.DownloadFailed+=(s,a)=>{if(artUrl==target)art.Background=null;};
     art.Background=new ImageBrush(image){Stretch=Stretch.UniformToFill};
    }catch{art.Background=null;}
   }
  }
  var facts=N<UniformGrid>("PlayFacts");facts.Children.Clear();
  foreach(var f in new[]{new[]{"下一首",e.next},new[]{"播放模式",e.playMode},new[]{"队列",e.total}}){
   var group=new StackPanel();group.Children.Add(Line(f[0],"Sub",12));
   var t=Line(f[1]??"未确认","Ink",15,true);t.Margin=new Thickness(0,4,0,0);t.TextWrapping=TextWrapping.NoWrap;t.TextTrimming=TextTrimming.CharacterEllipsis;t.ToolTip=f[1];
   group.Children.Add(t);var tile=Tile(group,"Card");tile.Margin=new Thickness(0,0,7,9);facts.Children.Add(tile);
  }
  var p=N<StackPanel>("PlayRows");p.Children.Clear();
  var tracks=e.queueTitles??new string[0];
  if(!tracks.Any())p.Children.Add(Line(useInternal?"内置待播队列为空。":"暂无列表明细。收到歌姬的队列回执后会在这里显示。","Muted",13));
  int i=0;
  if(useInternal&&tracks.Length>0)p.Children.Add(MusicButton("清空待播队列",()=>SendLocal("clear","","")));
  if(useInternal&&tracks.Length>1)p.Children.Add(MusicButton("重新洗牌",()=>SendLocal("reshuffle","","")));
  foreach(var title in tracks){
   int index=i++;var row=new DockPanel();
   if(useInternal&&e.queueKeys!=null&&index<e.queueKeys.Length){
    string key=e.queueKeys[index];var remove=MusicButton("移除",()=>SendLocal("remove","","",null,key));
    DockPanel.SetDock(remove,Dock.Right);row.Children.Add(remove);
   }
   row.Children.Add(Line((index+1).ToString("00")+"      "+title));p.Children.Add(Tile(row));
  }
 }
 void CandidateActions(StackPanel block,RuntimeEvent r,SongInfo song){
  var info="曲名与艺人 "+Value(song.identity)+"    版本 "+Value(song.fit)+"    人气 "+(song.score.HasValue?song.score.Value.ToString("0.0"):"未知")+"    综合 "+Value(song.total);
  var note=Line(info,"Sub",12);note.Margin=new Thickness(0,6,0,3);note.ToolTip="曲名匹配 70 分，目标艺人匹配 30 分。综合分按身份 55%、版本 30%、人气 15% 计算，缺人气时用前两项归一化。";
  block.Children.Add(note);
  if(!String.IsNullOrEmpty(song.explain))block.Children.Add(Line(song.explain,"Blue",12));
  if(String.IsNullOrEmpty(r.key)||song.blocked||r.source=="test")return;
  var buttons=new WrapPanel{Margin=new Thickness(0,8,0,0)};
  foreach(var pair in new[]{new[]{"点播","play"},new[]{"插队","insert"},new[]{"设为首选","pin"},new[]{"排除此版","avoid"}}){
   var label=pair[0];var action=pair[1];if((action=="pin"||action=="avoid")&&song.songId!=null&&song.songId.Contains(":"))continue;
   var b=MusicButton(label,()=>{
    if((action=="pin"||action=="avoid")&&MessageBox.Show(this,"为点歌人 "+r.label+" 将《"+song.title+"》"+label+"？","个人版本偏好",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
    if((action=="play"||action=="insert")&&mode=="live"&&MessageBox.Show(this,label+" "+song.artist+"《"+song.title+"》到当前频道？","确认点歌",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
    PanelSend(action,r.key,song.songId);
   });
   b.Height=29;b.FontSize=12;b.Padding=new Thickness(9,0,9,0);buttons.Children.Add(b);
  }
  block.Children.Add(buttons);
 }

 void RenderExtra(){
  var p=N<StackPanel>("MusicBody");p.Children.Clear();
  Action<string,string> header=(title,detail)=>{
   p.Children.Add(Line(title,"Ink",18,true));var sub=Line(detail,"Sub",13);sub.Margin=new Thickness(0,6,0,15);p.Children.Add(sub);
  };
  if(musicTab==5){p.Children.Add(tsbotView??(tsbotView=TsbotPanel()));return;}
  if(musicTab==2){
   header("音乐上下文","当前频道的播放回执、点播记录与成员话题。推荐和讨论不代表已播放。");
   var entries=musicContext??new RuntimeEvent[0];
   if(entries.Length==0)p.Children.Add(Tile(Line("等待本次会话的点歌或播放回执。","Muted")));
   foreach(var e in entries){
    var row=new StackPanel();row.Children.Add(Line(e.kind+"   ·   "+(String.IsNullOrEmpty(e.label)?"频道":e.label),"Blue",12,true));
    row.Children.Add(Line(e.title+"   "+e.artist,"Ink",15,true));if(e.state!=null)row.Children.Add(Line(e.state,"Sub",12));p.Children.Add(Tile(row));
   }
  }else if(musicTab==3){
   header("歌曲记忆库","按服务器和频道保存。可以将个人首选设为频道默认，或删除错误的首选与排除记录。");
   var buttons=new WrapPanel();buttons.Children.Add(MusicButton("管理版本偏好",RuleManager));buttons.Children.Add(MusicButton("搜索点歌历史",()=>{SwitchMusic(1);N<TextBox>("SongFilter").Focus();}));
   buttons.Children.Add(MusicButton("清空歌曲缓存",()=>PanelSend("clearCache")));p.Children.Add(buttons);
   p.Children.Add(Line("清缓存只重置临时曲库与不可用记录，保留已保存的偏好。","Muted",12));
   var label=Line("最近请求    "+musicHistory.Count+" / 60","Ink",16,true);label.Margin=new Thickness(0,24,0,10);p.Children.Add(label);
   foreach(var m in musicHistory.Take(12)){
    var b=MusicButton(m.time+"    "+m.title+"    ·    "+m.state,()=>{SwitchMusic(1);N<TextBox>("SongFilter").Clear();selectedSong=m;RenderAnalysis();});
    b.HorizontalContentAlignment=HorizontalAlignment.Left;p.Children.Add(b);
   }
  }else{
   header("播放控制","正式运行时直接向当前频道发送指令。试运行只在本机预览。");
   Action<string[],string[]> controls=(titles,actions)=>{
    var wrap=new WrapPanel();for(int i=0;i<titles.Length;i++){string a=actions[i];var b=MusicButton(titles[i],()=>PanelSend(a));b.Height=44;b.MinWidth=94;wrap.Children.Add(b);}p.Children.Add(wrap);
   };
   controls(new[]{"上一首","继续播放","暂停 / 停止","下一首","查询当前歌曲"},new[]{"prev","resume","pause","next","now"});
   var spacer=Line("播放模式","Ink",16,true);spacer.Margin=new Thickness(0,22,0,12);p.Children.Add(spacer);
   controls(new[]{"顺序播放","列表循环","单曲循环","随机播放","随机循环"},new[]{"ordered","loop","single","random","shuffle"});
   var list=MusicButton("查看播放列表",()=>SwitchMusic(0));list.HorizontalAlignment=HorizontalAlignment.Left;list.Margin=new Thickness(0,24,0,10);p.Children.Add(list);
   p.Children.Add(Line("显示最近一次收到的列表，不清空队列。","Muted",12));
  }
 }
}
