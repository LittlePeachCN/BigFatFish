using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Media;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

partial class Fish{
 string RouteFile{get{return System.IO.Path.Combine(playerBase,"point-player.txt");}}
 string autoTicket;
 bool autoPlaylist;
 Dictionary<string,string> pendingAudio;
 bool useInternal;
 bool InternalPreferred(){
  try{return File.ReadAllText(RouteFile).Trim()=="internal";}catch{return false;}
 }
 string MusicSourceFile{get{return System.IO.Path.Combine(playerBase,"music-source.txt");}}
 string MusicCatalogFile{get{return System.IO.Path.Combine(playerBase,"music-catalog.txt");}}
 string PreferredMusicSource(){try{var s=File.ReadAllText(MusicSourceFile).Trim();return s=="qq"||s=="kugou"||s=="netease"?s:"auto";}catch{return "auto";}}
 string MusicCatalog(){try{return File.ReadAllText(MusicCatalogFile).Trim();}catch{return "";}}
 void MusicSourcePanel(StackPanel view){
  view.Children.Add(Line("多音源 · Beta.1","Ink",14,true));
  var names=new[]{"自动（网易云优先）","网易云（不自动回退）","QQ 音乐优先（授权本地）","酷狗音乐优先（授权本地）"};
  var ids=new[]{"auto","netease","qq","kugou"};
  var combo=new ComboBox{ItemsSource=names,SelectedIndex=Array.IndexOf(ids,PreferredMusicSource()),Margin=new Thickness(0,6,0,6)};
  combo.SelectionChanged+=(s,e)=>{try{Directory.CreateDirectory(playerBase);if(combo.SelectedIndex>=0)File.WriteAllText(MusicSourceFile,ids[combo.SelectedIndex]);}catch{NoticeMusic("音源偏好保存失败。");}};
  view.Children.Add(combo);
  var hint=Line(MusicCatalog()==""?"尚未导入授权本地音乐清单":MusicCatalog(),"Sub",12);
  hint.TextWrapping=TextWrapping.Wrap;
  view.Children.Add(hint);
  var row=new WrapPanel();
  row.Children.Add(MusicButton("导入本地音源清单",()=>{
   var dlg=new Microsoft.Win32.OpenFileDialog{Filter="JSON 音源清单 (*.json)|*.json",CheckFileExists=true};
   if(dlg.ShowDialog()!=true)return;
   try{Directory.CreateDirectory(playerBase);File.WriteAllText(MusicCatalogFile,dlg.FileName);hint.Text=dlg.FileName;}catch{NoticeMusic("音源清单路径保存失败。");}
  }));
  row.Children.Add(MusicButton("移除清单",()=>{try{if(File.Exists(MusicCatalogFile))File.Delete(MusicCatalogFile);hint.Text="尚未导入授权本地音乐清单";}catch{NoticeMusic("移除失败。");}}));
  view.Children.Add(row);
  view.Children.Add(Line("仅内置播放器可用；QQ/酷狗在线曲库尚未接入。修改后停止并重新运行；网易云扫码登录不变。","Sub",12));
 }
 void PlayerRoute(StackPanel view){
  var toggle=new CheckBox{Content="语音和频道 @ 点歌使用内置播放器",IsChecked=InternalPreferred(),Margin=new Thickness(0,10,0,3),FontSize=14,FontWeight=FontWeights.SemiBold};
  toggle.SetResourceReference(CheckBox.ForegroundProperty,"Ink");
  var hint=Line("","Sub",12);
  Action describe=()=>{
   bool enabled=toggle.IsChecked==true;
   hint.Text=(enabled?"独立 TS 客户端「DeepSpeak·音乐」播放，问答不会打断音乐。需两个频道席位。":"当前选择超级歌姬。手动输入歌曲 ID 时由独立音乐客户端播放。")+(proc!=null&&enabled!=useInternal?"  请停止并重新运行以切换。":"  切换后下次启动运行生效。");
  };
  toggle.Click+=(s,e)=>{
   try{
    Directory.CreateDirectory(playerBase);
    File.WriteAllText(RouteFile,toggle.IsChecked==true?"internal":"external");
   }catch{toggle.IsChecked=InternalPreferred();NoticeMusic("播放端设置保存失败。");}
   describe();
  };
  describe();view.Children.Add(toggle);view.Children.Add(hint);
 }
 void AutoResolve(RuntimeEvent e){
  if(!useInternal||mode!="live"||proc==null||!fishJoined||requestedStop||String.IsNullOrEmpty(e.key))return;
  if(tsbotView==null)tsbotView=TsbotPanel();
  if(fishJob!=null&&autoTicket!=null&&!installingFish){autoTicket=null;CancelFish();}
  if(fishJob!=null||!FishReady()||!File.Exists(SessionFile)){
   fishStatus.Text=fishJob!=null?"账号组件忙，请稍后再试。":"请部署组件并扫码登录网易云。";
   Log(fishStatus.Text,"点歌");SendLocal(e.type=="resolve_playlist"?"playlistReply":"reply",e.item,"",null,e.key);return;
  }
  autoTicket=e.key;autoPlaylist=e.type=="resolve_playlist";
  FishRequest(autoPlaylist?"playlist":"play",e.item);
  if(fishJob==null)FailAuto();
 }
 void FailAuto(){
  if(autoTicket==null)return;
  string key=autoTicket;autoTicket=null;
  if(!closing&&fishJoined&&playOwner==proc){
   Log("内置点歌 · "+fishStatus.Text,"点歌");
   SendLocal(autoPlaylist?"playlistReply":"reply","","",null,key);
  }
 }
 readonly int[] audioRates={64,96,128,160,192};
 int fishRate=128,fishVolume=45;
 string AudioPrefs{get{return System.IO.Path.Combine(playerBase,"audio-v1.txt");}}
 TextBlock audioTitle,audioSource,audioCounts,audioGaps,audioBuffer,audioHint;
 ProgressBar bufferBar;
 bool audioRunning;
 void StoreAudio(){
  try{
   Directory.CreateDirectory(playerBase);
   File.WriteAllText(AudioPrefs,fishRate+","+fishVolume);
  }catch{Log("无法保存音质偏好，本次设置仍然有效。","注意");}
 }
 void AudioPanel(StackPanel view){
  try{
   string[] parts=File.ReadAllText(AudioPrefs).Split(',');
   int rate,vol;
   if(parts.Length==2&&Int32.TryParse(parts[0],out rate)&&Array.IndexOf(audioRates,rate)>=0&&Int32.TryParse(parts[1],out vol)&&vol>=0&&vol<=100){
    fishRate=rate;fishVolume=vol;
   }
  }catch{}
  var presets=new WrapPanel();
  string[] names={"省流","均衡","高品质","极致","实验"};
  var hint=Line("","Sub",12);
  Action paint=()=>{
   int i=0;
   foreach(Button b in presets.Children){
    bool on=audioRates[i++]==fishRate;
    b.SetResourceReference(Button.BackgroundProperty,on?"Blue":"Card");
    b.SetResourceReference(Button.BorderBrushProperty,on?"Blue":"Edge");
    if(on)b.Foreground=Brushes.White;else b.SetResourceReference(Button.ForegroundProperty,"Sub");
   }
   hint.Text="下次播放优先请求"+(fishRate==64?"标准":fishRate>=160?"无损":"极高")+"音源  ·  TS 输出 "+fishRate+" kbps  ·  48 kHz 立体声"+(fishRate==192?"  ·  实验档每帧 480 字节":"");
  };
  for(int i=0;i<audioRates.Length;i++){
   int rate=audioRates[i];
   presets.Children.Add(MusicButton(names[i]+" "+rate,()=>{fishRate=rate;paint();StoreAudio();}));
  }
  paint();view.Children.Add(presets);view.Children.Add(hint);
  var volumeRow=new WrapPanel{Margin=new Thickness(0,10,0,12)};
  var label=Line("音乐音量  "+fishVolume+"%","Ink",13,true);label.Width=118;
  var slider=new Slider{Width=200,Minimum=0,Maximum=100,Value=fishVolume,TickFrequency=1,IsSnapToTickEnabled=true,VerticalAlignment=VerticalAlignment.Center};
  var timer=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromMilliseconds(180)};
  timer.Tick+=(s,e)=>{timer.Stop();StoreAudio();if(audioRunning&&fishJoined&&mode=="live")SendLocal("volume","","");};
  slider.ValueChanged+=(s,e)=>{fishVolume=(int)Math.Round(slider.Value);label.Text="音乐音量  "+fishVolume+"%";timer.Stop();timer.Start();};
  Closed+=(s,e)=>{if(timer.IsEnabled){timer.Stop();StoreAudio();}};
  volumeRow.Children.Add(label);volumeRow.Children.Add(slider);
  volumeRow.Children.Add(Line("   已缓冲的音乐保留原音量","Muted",12));
  view.Children.Add(volumeRow);
 }
 void AudioMonitor(StackPanel view){
  var p=new StackPanel();
  audioTitle=Line("播放监控  ·  等待内置播放","Ink",15,true);
  audioSource=Line("实际音源与发送数据将在播放后显示。","Sub",13);
  audioBuffer=Line("预缓冲 1.2 秒  ·  上限 3 秒","Blue",13,true);
  bufferBar=new ProgressBar{Height=6,Maximum=3000,Margin=new Thickness(0,5,0,7)};
  bufferBar.SetResourceReference(ProgressBar.ForegroundProperty,"Blue");
  audioCounts=Line("","Ink",13);audioGaps=Line("","Sub",13);audioHint=Line("","Muted",12);
  foreach(var item in new UIElement[]{audioTitle,audioSource,audioBuffer,bufferBar,audioCounts,audioGaps,audioHint})p.Children.Add(item);
  var tile=Tile(p);tile.Margin=new Thickness(0,12,0,8);view.Children.Add(tile);
 }
 void ShowAudio(RuntimeEvent e){
  if(audioTitle==null)return;
  audioRunning=e.state=="已暂停"||e.state=="播放中"||e.state=="缓冲中";
  audioTitle.Text="播放监控  ·  "+e.state+"  ·  #"+e.key+"  ·  已发送 "+TimeSpan.FromMilliseconds(e.count*20.0).ToString(@"hh\:mm\:ss");
  audioSource.Text="音源 "+e.quality+"   →   Opus Music  "+e.kbps+" kbps";
  bufferBar.Value=e.buffered;
  audioBuffer.Text="音频缓冲  "+(e.buffered/1000.0).ToString("0.00")+" / 3.00 秒";
  audioCounts.Text=e.fps>0?"本次采样  "+e.fps.ToString("0.0")+" 帧/秒  ·  平均 "+e.meanGap.ToString("0.0")+" ms  ·  最长 "+e.recentGap+" ms":"本次采样暂无连续发包";
  audioGaps.Text="本曲累计  断流 "+e.underruns+" 次  ·  超过 35 ms "+e.late+" 次  ·  最长 "+e.maxGap+" ms";
  audioHint.Text="仅统计本机发包，不含语音暂停和听众端网络延迟。";
 }
 StackPanel tsbotView;
 readonly string playerBase=System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"BigFatFish","player");
 string PlayerRoot{get{return System.IO.Path.Combine(playerBase,"tsbot-v1.4.5-windows-x64-full");}}
 string SessionFile{get{return System.IO.Path.Combine(playerBase,"account-v1.bin");}}
 TextBlock fishStatus;
 Image fishQr;
 TextBox fishId;
 Button installFish,scanFish,refreshFish,cancelFish,forgetFish,playFish;
 Process fishJob,playOwner;
 bool installingFish;
 int playSerial,requestedRate;
 bool fishJoined;
 bool FishReady(){
  return File.Exists(System.IO.Path.Combine(PlayerRoot,".fish-ready"))&&File.Exists(System.IO.Path.Combine(PlayerRoot,@"bin\ffmpeg.exe"))&&File.Exists(System.IO.Path.Combine(PlayerRoot,@"runtime\ncm-api\node_modules\@mf-creations\neteasecloudmusicapi\main.js"));
 }
 void FishButtons(){
  bool free=fishJob==null,ready=FishReady(),saved=File.Exists(SessionFile);
  installFish.IsEnabled=free&&!ready;
  scanFish.IsEnabled=free&&ready;
  refreshFish.IsEnabled=playFish.IsEnabled=free&&ready&&saved;
  cancelFish.IsEnabled=!free&&!installingFish;
  forgetFish.IsEnabled=free&&saved;
 }
 void CancelFish(){
  if(fishJob==null||installingFish)return;
  var child=fishJob;fishJob=null;
  Task.Run(()=>{try{child.StandardInput.Close();if(!child.WaitForExit(2500))child.Kill();}catch{}});
  fishQr.Source=null;fishQr.Visibility=Visibility.Collapsed;
  fishStatus.Text="已取消请求。";FailAuto();FishButtons();
 }
 void SendLocal(string action,string id,string url,string quality=null,string key=null,string tracks=null){
  if(proc==null||mode!="live"||requestedStop){fishStatus.Text="请先启动正式运行并进入目标频道。";return;}
  var data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="local_song",key=key,action=action,id=id,url=url,quality=quality,tracks=tracks,kbps=requestedRate,volume=fishVolume})+"\n");
  try{proc.StandardInput.BaseStream.Write(data,0,data.Length);proc.StandardInput.BaseStream.Flush();}
  catch{fishStatus.Text="未能提交，请检查频道连接。";}
 }
 void AccountLine(Process child,string line,int serial){
  if(fishJob!=child||closing)return;
  if(installingFish){fishStatus.Text=line;return;}
  try{
   var data=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(line);
   if(data==null||!data.ContainsKey("message"))return;
   fishStatus.Text=data["message"];
   if(data.ContainsKey("qr")){
    var b=new BitmapImage();
    using(var stream=new MemoryStream(Convert.FromBase64String(data["qr"]))){
     b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.StreamSource=stream;b.EndInit();b.Freeze();
    }
    fishQr.Source=b;fishQr.Visibility=Visibility.Visible;
   }
   if(data.ContainsKey("cookie")){
    var bytes=ProtectedData.Protect(Encoding.UTF8.GetBytes(data["cookie"]),null,DataProtectionScope.CurrentUser);
    string temp=SessionFile+"."+Guid.NewGuid().ToString("N");
    try{
     File.WriteAllBytes(temp,bytes);
     if(File.Exists(SessionFile))File.Replace(temp,SessionFile,null);else File.Move(temp,SessionFile);
    }finally{if(File.Exists(temp))File.Delete(temp);}
    fishQr.Source=null;fishQr.Visibility=Visibility.Collapsed;
   }
   if(data.ContainsKey("url")||data.ContainsKey("tracks")){
    if(serial==playSerial&&playOwner==proc)pendingAudio=data;
    else fishStatus.Text="频道连接或播放请求已更改，本次播放已取消。";
   }
  }catch{CancelFish();fishStatus.Text="无法读取账号响应或保存加密登录信息，请重试。";}
 }
 void FishRequest(string action,string requestedId=null){
  if(fishJob!=null)return;
  string id=requestedId??fishId.Text.Trim(),cookie="";
  if(action=="play"||action=="playlist"){
   if(!fishJoined||mode!="live"||proc==null||requestedStop){fishStatus.Text="请先正式运行并等待加入频道。";return;}
   if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"^[1-9][0-9]{0,14}$")){fishStatus.Text="请输入网易云数字歌曲 ID。";return;}
   playOwner=proc;playSerial++;requestedRate=fishRate;
  }
  if(action=="status"||action=="play"||action=="playlist"){
   try{cookie=Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(SessionFile),null,DataProtectionScope.CurrentUser));}
   catch{fishStatus.Text="无法解密登录信息，请重新扫码。";return;}
  }
  bool deploy=action=="install";
  int serial=playSerial;
  var info=new ProcessStartInfo(NodeExe(),deploy?"tsbot-install.mjs":"fish-account.mjs"){
   WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,CreateNoWindow=true,
   RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8};
  var child=new Process{StartInfo=info};
  try{
   child.Start();child.BeginErrorReadLine();
   if(!deploy){
    var input=Encoding.UTF8.GetBytes(json.Serialize(new {action=action,id=id,cookie=cookie,kbps=requestedRate})+"\n");
    child.StandardInput.BaseStream.Write(input,0,input.Length);child.StandardInput.BaseStream.Flush();
   }
  }catch{try{child.Kill();}catch{}child.Dispose();fishStatus.Text="无法启动组件，请检查 Node.js。";return;}
  fishJob=child;pendingAudio=null;installingFish=deploy;FishButtons();
  fishStatus.Text=deploy?"正在准备组件…":"正在请求网易云…";
  Task.Run(()=>{
   bool received=false;
   try{
    string line;
    while((line=child.StandardOutput.ReadLine())!=null){
     string msg=line;received=true;
     Dispatcher.BeginInvoke(new Action(()=>AccountLine(child,msg,serial)));
    }
    child.WaitForExit();
   }catch{}
   Dispatcher.BeginInvoke(new Action(()=>{
    if(fishJob==child){
     fishJob=null;fishQr.Source=null;fishQr.Visibility=Visibility.Collapsed;
     if(!received)fishStatus.Text="请求未完成，请检查组件。";
     if(pendingAudio!=null&&serial==playSerial&&playOwner==proc){
      var result=pendingAudio;pendingAudio=null;
      if(result.ContainsKey("tracks"))SendLocal("playlistReply","","",null,autoTicket,result["tracks"]);
      else SendLocal(autoTicket==null?"play":"reply",result["id"],result["url"],result.ContainsKey("quality")?result["quality"]:null,autoTicket);
      autoTicket=null;
     }
     FailAuto();FishButtons();
    }
    child.Dispose();
   }));
  });
 }
 StackPanel TsbotPanel(){
  var view=new StackPanel();
  view.Children.Add(Line("内置播放  ·  网易云音乐","Ink",18,true));
  view.Children.Add(Line("使用大肥鱼现有的 TS 连接。无需启动 TSBot 控制台或额外机器人。","Sub",13));
  PlayerRoute(view); MusicSourcePanel(view);
  var row=new WrapPanel{Margin=new Thickness(0,10,0,8)};
  installFish=MusicButton("部署组件",()=>FishRequest("install"));
  scanFish=MusicButton("扫码登录",()=>FishRequest("login"));
  refreshFish=MusicButton("刷新账号",()=>FishRequest("status"));
  cancelFish=MusicButton("取消请求",CancelFish);
  forgetFish=MusicButton("清除本机登录",()=>{
   playSerial++;if(proc!=null&&mode=="live")SendLocal("stop","","");
   File.Delete(SessionFile);fishStatus.Text="已清除本机登录信息。";FishButtons();
  });
  foreach(var b in new[]{installFish,scanFish,refreshFish,cancelFish,forgetFish})row.Children.Add(b);
  view.Children.Add(row);
  fishStatus=Line(!FishReady()?"首次部署下载约 182 MiB。已有 alpha.2 组件可直接使用。":File.Exists(SessionFile)?"本机已保存登录信息，点击刷新账号核实会员状态。":"组件已就绪，请扫码登录。","Ink",14,true);
  view.Children.Add(Tile(fishStatus));
  fishQr=new Image{Width=204,Height=204,Visibility=Visibility.Collapsed,HorizontalAlignment=HorizontalAlignment.Left};
  RenderOptions.SetBitmapScalingMode(fishQr,BitmapScalingMode.NearestNeighbor);
  view.Children.Add(fishQr);
  view.Children.Add(Line("登录信息由当前 Windows 用户加密保存。二维码仅供本人扫描，请勿分享。","Sub",13));
  var label=Line("按歌曲或歌单 ID 播放","Ink",16,true);
  label.Margin=new Thickness(0,22,0,10);view.Children.Add(label);
  AudioPanel(view);
  var controls=new WrapPanel();
  fishId=new TextBox{MaxLength=15,Width=175,Margin=new Thickness(0,0,10,5)};
  controls.Children.Add(fishId);
  playFish=MusicButton("频道播放",()=>FishRequest("play"));controls.Children.Add(playFish);
  controls.Children.Add(MusicButton("加载歌单 ID",()=>{if(!useInternal||!fishJoined){fishStatus.Text="请先启用内置点歌并正式运行。";return;}var id=fishId.Text.Trim();if(!System.Text.RegularExpressions.Regex.IsMatch(id,@"^[1-9][0-9]{0,14}$")){fishStatus.Text="请输入网易云歌单数字 ID。";return;}SendLocal("playlist",id,"");}));
  controls.Children.Add(MusicButton("停止内置播放",()=>{playSerial++;SendLocal("stop","","");}));
  view.Children.Add(controls);AudioMonitor(view);
  view.Children.Add(Line("仅正式运行时发送。内置模式支持网易云歌单、队列、播放模式及换版。","Muted",13));
  FishButtons();Closed+=(s,e)=>CancelFish();
  return view;
 }
}
