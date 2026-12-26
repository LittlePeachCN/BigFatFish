using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using System.Windows.Markup;
using System.Diagnostics;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using Microsoft.Win32;
using System.Threading;
using System.Collections.Generic;
using Forms=System.Windows.Forms;
using SD=System.Drawing;
using Path=System.IO.Path;
using Timer=System.Windows.Threading.DispatcherTimer;

[assembly:System.Reflection.AssemblyTitle("DeepSpeak · TeamSpeak 点歌与问答")]
[assembly:System.Reflection.AssemblyProduct("DeepSpeak")]
[assembly:System.Reflection.AssemblyInformationalVersion("1.1.0")]
[assembly:System.Reflection.AssemblyVersion("1.1.0.0")]
[assembly:System.Reflection.AssemblyFileVersion("1.1.0.0")]

partial class Fish:Window{
 Grid root;
 readonly bool check;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 readonly string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"BigFatFish","ds-preferences.bin");
 string NodeExe(){string bundled=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"runtime","node","node.exe");return File.Exists(bundled)?bundled:"node.exe";}
 const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
 Forms.NotifyIcon tray;
 readonly System.Media.SoundPlayer cue=new System.Media.SoundPlayer(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"wake.wav"));
 void PlayCue(){
  try{if(!cue.IsLoadCompleted)cue.Load();cue.Play();}
  catch{Log("本机提示音播放失败，请检查 wake.wav 和音频设备。","注意");}
 }
 SD.Icon trayIcon;
 Process proc;
 string mode="",badge="",headline="",hint="";
 readonly List<string> channels=new List<string>(),history=new List<string>();

 Timer clock=new Timer{Interval=TimeSpan.FromMilliseconds(250)};
 bool closing=false,requestedStop=false;
 T N<T>(string n) where T:class{return (T)root.FindName(n);}
 TextBox TBox(string n){return N<TextBox>(n);}
 string TextOf(string n){return TBox(n).Text.Trim();}
 PasswordBox P(string n){return N<PasswordBox>(n);}
 Button B(string n){return N<Button>(n);}
 bool On(string n){return N<System.Windows.Controls.Primitives.ToggleButton>(n).IsChecked==true;}
 void Set(string n,bool value){N<System.Windows.Controls.Primitives.ToggleButton>(n).IsChecked=value;}
 void TextAt(string n,string v){N<TextBlock>(n).Text=v;}
 string Id(){return TextOf("Channel").TrimStart('#').Split(' ')[0];}
 string Level(){return On("High")?"high":On("Standard")?"standard":"boost";}
 static Stream Asset(string s){return typeof(Fish).Assembly.GetManifestResourceStream(s);}
 static BitmapImage Art(){using(var a=Asset("Avatar.png")){var b=new BitmapImage();b.BeginInit();b.CacheOption=BitmapCacheOption.OnLoad;b.StreamSource=a;b.EndInit();b.Freeze();return b;}}
 void Click(string name,Action run){
  B(name).Click+=(s,e)=>{try{run();}catch(Exception ex){Log(ex.Message,"错误");if(N<Grid>("Shade").IsVisible&&!check)MessageBox.Show(this,ex.Message,"DeepSpeak");}};
 }
 void Restore(){if(closing)return;if(mini!=null)mini.Hide();Show();if(WindowState==WindowState.Minimized)WindowState=WindowState.Normal;Activate();}
 void RestoreOnUI(){Dispatcher.BeginInvoke(new Action(Restore));}
 public Fish(bool test,bool auto){
  check=test;
  using(var x=Asset("Main.xaml"))root=(Grid)XamlReader.Load(x);
  Title="DeepSpeak  ·  TeamSpeak 点歌与问答 v1.1.0 Beta.1 R1";
  InitShell();var avatar=Art();Icon=avatar;N<Image>("Avatar").Source=avatar;
  PreviewKeyDown+=(s,e)=>{if(e.Key==Key.Escape&&N<Grid>("Shade").IsVisible){ShowSettings(false);e.Handled=true;}};
  N<ListBox>("Events").ItemsSource=rows;
  Click("Exit",Close);Click("Min",()=>WindowState=WindowState.Minimized);
  Click("Listen",PlayCue);
  Click("ResetWakeWord",()=>TBox("WakeWordInput").Text="大肥鱼");
  TBox("WakeWordInput").TextChanged+=(s,e)=>{if(proc==null)UpdateWakeHint();};
  Click("TtsSettings",OpenTts);Click("ReadAloud",OpenReader);Click("Members",()=>Members(false));Click("Profiles",()=>Profiles(false));
  Closed+=(s,e)=>{StopAnswer();cue.Dispose();};
  Click("Settings",()=>ShowSettings(true));Click("Back",()=>ShowSettings(false));
  Click("Save",Save);Click("SaveAll",()=>{Save();ShowSettings(false);});
  Click("WebInstall",()=>{Process.Start(new ProcessStartInfo("setup-web.cmd"){UseShellExecute=true});});
  Click("Install",()=>{Process.Start(new ProcessStartInfo("setup-ds.cmd"){UseShellExecute=true});});
  Click("ClearLog",()=>{history.Clear();rows.Clear();});
  Click("Copy",()=>{if(history.Count>0){Clipboard.SetText(String.Join(Environment.NewLine,history));Log("日志已复制到剪贴板。");}});
  Click("Pick",ShowChannels);Click("List",()=>Run("list"));
  Click("Probe",()=>Run("probe"));Click("Dry",()=>Run("dry"));Click("Preview",()=>Run("preview"));Click("Lookup",()=>Run("lookup"));
  Click("Start",()=>{if(proc!=null)Stop();else Run("live");});
  if(!test){
   using(var stream=Asset("BigFatFish.ico"))trayIcon=new SD.Icon(stream,32,32);
   tray=new Forms.NotifyIcon{Icon=trayIcon,Visible=true,Text="DeepSpeak · 语音点歌"};
   var menu=new Forms.ContextMenuStrip();
   menu.Items.Add("打开DeepSpeak",null,(s,e)=>RestoreOnUI());
   InitCompact(menu);
   menu.Items.Add("退出",null,(s,e)=>Dispatcher.BeginInvoke(new Action(Close)));
   tray.ContextMenuStrip=menu;
   tray.DoubleClick+=(s,e)=>RestoreOnUI();
   StateChanged+=(s,e)=>{if(WindowState==WindowState.Minimized)Hide();};
   Closing+=(s,e)=>{closing=true;clock.Stop();CloseCompact();Stop();tray.Visible=false;tray.Dispose();menu.Dispose();trayIcon.Dispose();};
   LoadPrefs();LoadTts();
  }
  TBox("Channel").TextChanged+=(s,e)=>{UpdateHint();Set("Consent",false);P("Cp").Clear();};
  TBox("Server").TextChanged+=(s,e)=>{channels.Clear();TBox("Channel").Clear();Set("Consent",false);P("Pass").Clear();P("Cp").Clear();TBox("Uid").Clear();};
  N<CheckBox>("TalkHistory").Unchecked+=(s,e)=>{N<StackPanel>("Talks").Children.Clear();ShowPanel("TalkEmpty",true);};
  UpdateHint();UpdateWakeHint();
  clock.Tick+=(s,e)=>Tick();
  Log("语音助手已就绪，等待连接 TeamSpeak。","系统");
  if(!File.Exists("fish.txt")||!Directory.Exists("node_modules")||!File.Exists(@"sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01\tokens.txt"))Log("请在设置中安装唤醒组件。","提示");
  else Log("本地唤醒组件已就位，唤醒词「"+CurrentWakeWord()+"」，当前灵敏度为"+(On("High")?"高灵敏":On("Standard")?"标准":"增强")+"。","唤醒");
  if(P("Key").Password.Length==0)Log("首次点歌请在设置中填写 DeepSeek API Key。","提示");
  if(!test&&auto&&On("Auto")&&On("Consent")){bool started=false;ContentRendered+=(s,e)=>{if(started)return;started=true;if(proc==null){try{Run("live");if(proc!=null)WindowState=WindowState.Minimized;}catch(Exception ex){Log(ex.Message,"错误");}}};}
 }
 string runWakeWord="大肥鱼",exampleWakeWord="大肥鱼";
 string WakeWord(){
  string word=TextOf("WakeWordInput").Trim();
  if(!System.Text.RegularExpressions.Regex.IsMatch(word,@"^[㐀-鿿]{2,5}$"))throw new Exception("唤醒词须为 2–5 个普通话汉字，推荐 3–4 字。");
  if(word=="大肥鱼")return word;
  string[] table=File.ReadAllText("han.txt",Encoding.UTF8).Trim().Split(' ');
  var tokens=new HashSet<string>(File.ReadAllLines(@"sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01\tokens.txt",Encoding.UTF8).Select(x=>x.Split(' ')[0]));
  foreach(char c in word){int index=c-0x3400;string py=index<table.Length?table[index].Normalize():"";var m=System.Text.RegularExpressions.Regex.Match(py,@"^(zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])(.+)$");if(!(m.Success&&tokens.Contains(m.Groups[1].Value)&&tokens.Contains(m.Groups[2].Value))&&!(tokens.Contains(py)&&System.Text.RegularExpressions.Regex.IsMatch(py,@"^[a-zà-ǜ]+$")))throw new Exception("唤醒词中的「"+c+"」不受普通话模型支持，请换一个字。");}
  return word;
 }
 string CurrentWakeWord(){return proc!=null?runWakeWord:TextOf("WakeWordInput").Trim();}
 void UpdateWakeHint(){var w=CurrentWakeWord();if(System.Text.RegularExpressions.Regex.IsMatch(w,@"^[㐀-鿿]{2,5}$")){if(TextOf("Phrase")==exampleWakeWord+"，放一首赛博朋克2077的歌")TBox("Phrase").Text=w+"，放一首赛博朋克2077的歌";exampleWakeWord=w;}TextAt("WakeHint","语音唤醒词："+(w.Length==0?"（请设置）":w)+" · 唤醒后 15 秒内说指令");}
 void UpdateHint(){N<TextBlock>("Watermark").Visibility=TextOf("Channel")==""?Visibility.Visible:Visibility.Hidden;}
 void ShowChannels(){
  if(channels.Count==0){Log("请先读取频道，或直接填写数字 ID。","提示");return;}
  var menu=new ContextMenu{MaxHeight=320,MinWidth=210,MaxWidth=485,PlacementTarget=TBox("Channel"),Placement=System.Windows.Controls.Primitives.PlacementMode.Bottom};
  foreach(string row in channels){var item=new MenuItem{Header=new TextBlock{Text=row,TextTrimming=TextTrimming.CharacterEllipsis},ToolTip=row};item.Click+=(s,e)=>{TBox("Channel").Text=row;};menu.Items.Add(item);}
  menu.IsOpen=true;
 }
 void LoadPrefs(){
  if(!File.Exists(profile))return;
  try{
   var d=json.Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(profile),null,DataProtectionScope.CurrentUser)));
   ApplyPrefs(d);
  }catch{Log("未能读取本地设置，请重新填写。","提示");}
 }
 int RangeValue(string name,int min,int max){
  int n;if(!int.TryParse(TextOf(name),out n)||n<min||n>max)throw new Exception("请检查队列设置 "+name+"，范围 "+min+" 至 "+max);
  return n;
 }
 void ApplyPrefs(Dictionary<string,string> d){
   foreach(string n in new[]{"Server","Channel"})TBox(n).Text=d[n.ToLowerInvariant()];
   TBox("Uid").Text=d["music"];
   foreach(string n in new[]{"Pass","Cp","Key"})if(d.ContainsKey(n.ToLowerInvariant()))P(n).Password=d[n.ToLowerInvariant()];
   Set(d.ContainsKey("reply")&&d["reply"]=="both"?"Both":d.ContainsKey("reply")&&d["reply"]=="text"?"TextOnly":"VoiceOnly",true);Set("Mention",d.ContainsKey("mention")&&d["mention"]=="1");Set("Auto",d["auto"]=="1");Set("Consent",d["consent"]=="1");
   foreach(var k in new[]{"MusicNotice","MusicArt","TalkHistory","Browse","Dynamic","Chat","TextMusic","TextWeb","ReadText","Serial"})if(d.ContainsKey(k))Set(k,d[k]=="1");
   foreach(var k in new[]{"Limit","PerUser","WaitSecs","TaskSecs"})if(d.ContainsKey(k))TBox(k).Text=d[k];
   TBox("WakeWordInput").Text=d.ContainsKey("wakeWord")?d["wakeWord"]:"大肥鱼";Set("WakeNotice",!d.ContainsKey("wakeNotice")||d["wakeNotice"]=="1");
   Set("Chime",!d.ContainsKey("chime")||d["chime"]=="1");
   Set("QA",!d.ContainsKey("qa")||d["qa"]=="1");
   Set("Tide",d.ContainsKey("voice")&&d["voice"]=="tide");
   if(d.ContainsKey("level"))Set(d["level"]=="high"?"High":d["level"]=="standard"?"Standard":"Boost",true);
 }
 bool HasChannel(){ulong n;return ulong.TryParse(Id(),out n)&&n>0;}
 void Save(){
  if(On("Auto")&&(!On("Consent")||!HasChannel()||P("Key").Password.Length==0))throw new Exception("登录时启动需要频道 ID、API Key 和频道成员同意。");
  Directory.CreateDirectory(Path.GetDirectoryName(profile));
  var data=new {wakeWord=WakeWord(),wakeNotice=On("WakeNotice")?"1":"0",MusicNotice=On("MusicNotice")?"1":"0",MusicArt=On("MusicArt")?"1":"0",TalkHistory=On("TalkHistory")?"1":"0",Browse=On("Browse")?"1":"0",Dynamic=On("Dynamic")?"1":"0",Chat=On("Chat")?"1":"0",TextMusic=On("TextMusic")?"1":"0",TextWeb=On("TextWeb")?"1":"0",ReadText=On("ReadText")?"1":"0",Serial=On("Serial")?"1":"0",Limit=RangeValue("Limit",1,50).ToString(),PerUser=RangeValue("PerUser",1,10).ToString(),WaitSecs=RangeValue("WaitSecs",10,600).ToString(),TaskSecs=RangeValue("TaskSecs",10,180).ToString(),level=Level(),key=P("Key").Password.Trim(),server=TextOf("Server"),pass=P("Pass").Password,channel=TextOf("Channel"),cp=P("Cp").Password,music=TextOf("Uid"),qa=On("QA")?"1":"0",voice=On("Tide")?"tide":"stella",chime=On("Chime")?"1":"0",reply=ReplyMode(),mention=On("Mention")?"1":"0",auto=On("Auto")?"1":"0",consent=On("Consent")?"1":"0"};
  File.WriteAllBytes(profile,ProtectedData.Protect(Encoding.UTF8.GetBytes(json.Serialize(data)),null,DataProtectionScope.CurrentUser));
  using(var k=Registry.CurrentUser.CreateSubKey(RunKey)){
   if(On("Auto"))k.SetValue("BigFatFish","\""+typeof(Fish).Assembly.Location+"\" --auto");else k.DeleteValue("BigFatFish",false);
  }
  Log("已加密保存连接和助手设置。","系统");
 }
 void Status(string tag,string title,string detail,bool connected=false){
  badge=tag;headline=title;hint=detail;
  this.connected=connected;TextAt("LinkStatus",tag);
  N<System.Windows.Shapes.Ellipse>("LinkDot").Fill=ColorOf(connected?"#16BB88":"#8B9BB1");
  if(!connected)TextAt("PeersValue","—");else if(online!=null)TextAt("PeersValue",online.Length.ToString());
  N<System.Windows.Shapes.Ellipse>("Dot").Fill=ColorOf(connected?"#72FFCC":"#C4D7FF");
  if(tray!=null)tray.Text="DeepSpeak · "+tag;
  Tick();
 }
 string ModeText(){return mode=="dry"?"试运行":mode=="probe"?"只测唤醒":"正式运行";}
 DateTime localUntil;
 MemoryStream audio;
 System.Media.SoundPlayer player;
 void StopAnswer(){
  localUntil=DateTime.MinValue;
  if(player!=null){player.Stop();player.Dispose();player=null;}
  if(audio!=null){audio.Dispose();audio=null;}
 }
 void LocalAudio(string state,string data,bool audition=false){
  if(closing||(!audition&&(requestedStop||!(mode=="dry"||mode=="lookup"))))return;
  try{
   if(state=="start"){
    StopAnswer();
    audio=new MemoryStream();
    audio.Position=44;
   }else if(state=="chunk"&&audio!=null){
    var bytes=Convert.FromBase64String(data);
    if(audio.Position+bytes.Length>(audition?3360044:1680044))throw new InvalidDataException();
    audio.Write(bytes,0,bytes.Length);
   }else if(state=="end"&&audio!=null){
    int size=(int)audio.Length-44;
    if(size<=0||size%2!=0)throw new InvalidDataException();
    audio.Position=0;
    using(var writer=new BinaryWriter(audio,Encoding.ASCII,true)){
     writer.Write(Encoding.ASCII.GetBytes("RIFF"));writer.Write(size+36);
     writer.Write(Encoding.ASCII.GetBytes("WAVEfmt "));writer.Write(16);
     writer.Write((short)1);writer.Write((short)1);writer.Write(24000);writer.Write(48000);
     writer.Write((short)2);writer.Write((short)16);
     writer.Write(Encoding.ASCII.GetBytes("data"));writer.Write(size);
    }
    audio.Position=0;
    player=new System.Media.SoundPlayer(audio);
    player.Load();player.Play();localUntil=DateTime.UtcNow.AddSeconds(size/48000.0);
   }
  }catch{StopAnswer();Log("本机回答播放失败，请检查音频设备。","注意");}
 }
 void LockUI(bool locked){
  paused=false;
  B("Profiles").IsEnabled=!locked;
  ShowPanel("QuickStop",locked&&currentPage!="Home");
  B("QuickStop").IsEnabled=locked;
  foreach(string n in new[]{"Server","Channel","Pick","List","Standard","Boost","High","Probe","Consent","Settings","Login","Phrase","Preview","Lookup","Dry","Save","WakeWordInput","ResetWakeWord","WakeNotice"})N<Control>(n).IsEnabled=!locked;
  TextAt("StartLabel",locked?"停止运行":"启动助手");
  N<System.Windows.Shapes.Path>("PlaySymbol").Data=Geometry.Parse(locked?"M0 1H12V13H0Z":"M0 0L12 7 0 14Z");
  B("Start").IsEnabled=true;
  if(!locked)ResetRuntime();
  if(currentPage=="Tasks")RenderQueue();
  if(!locked)Status("未连接","准备就绪","配置频道后启动，或先进行试运行");
 }
 void Stop(){
  StopAnswer();
  var p=proc;if(p==null)return;requestedStop=true;RefreshCompact();
  B("QuickStop").IsEnabled=false;B("Start").IsEnabled=false;TextAt("StartLabel","正在停止");
  Action finish=()=>{try{p.StandardInput.Close();if(!p.WaitForExit(2400))p.Kill();}catch{}};
  if(closing)finish();else ThreadPool.QueueUserWorkItem(_=>finish());
 }
 void Run(string cmd){
  if(proc!=null)return;
  StopAnswer();
  bool join=cmd=="live"||cmd=="dry"||cmd=="probe";
  if(join&&(!HasChannel()||!On("Consent")||TextOf("Server")==""))Navigate("Connect");
  if(join||cmd=="list"){if(TextOf("Server")=="")throw new Exception("请先填写服务器地址。");}
  if(join&&!HasChannel())throw new Exception("请先读取并选择频道，或输入数字 ID。");
  if(join&&!On("Consent"))throw new Exception("请先确认频道成员同意语音与文字处理。");
  if((cmd=="live"||cmd=="dry"||cmd=="lookup")&&P("Key").Password.Trim()==""){
   Log("请在设置中填写 API Key。","提示");ShowSettings(true);return;
  }
  if(cmd=="list")channels.Clear();
  if(join)Navigate("Home");
  runWakeWord=cmd=="list"?"大肥鱼":WakeWord();
  mode=cmd;requestedStop=false;
  currentVault=GetVault();
  currentBook=cmd=="live"||cmd=="dry"||cmd=="lookup"?currentVault.Read():Notebook.Default();
  useInternal=(mode=="live"||mode=="dry")&&InternalPreferred();
  string config=mode=="preview"?json.Serialize(new {wakeWord=runWakeWord,phrase=TextOf("Phrase"),qa=On("QA")}):json.Serialize(new {wakeWord=runWakeWord,wakeNotice=On("WakeNotice"),internalPlayer=useInternal,musicSource=PreferredMusicSource(),musicCatalog=MusicCatalog(),musicRate=fishRate,musicVolume=fishVolume,musicNotice=On("MusicNotice"),musicArt=On("MusicArt"),talkHistory=On("TalkHistory"),browse=On("Browse"),dynamic=On("Dynamic"),chat=On("Chat"),textMusic=On("TextMusic"),textWeb=On("TextWeb"),readText=On("ReadText"),serial=On("Serial"),limit=RangeValue("Limit",1,50),perUser=RangeValue("PerUser",1,10),waitSecs=RangeValue("WaitSecs",10,600),taskSecs=RangeValue("TaskSecs",10,180),persona=currentBook.cards[currentBook.current],longMemory=currentBook.enabled,notes=currentBook.enabled?currentBook.notes:null,level=Level(),phrase=mode=="lookup"?TextOf("Phrase"):"",key=(mode=="list"||mode=="probe")?"":P("Key").Password.Trim(),server=TextOf("Server"),pass=P("Pass").Password,channel=mode=="list"?"0":Id(),cp=P("Cp").Password,music=TextOf("Uid"),qa=On("QA"),voice=On("Tide")?"tide":"stella",chime=On("Chime"),reply=ReplyMode(),mention=On("Mention"),songPrefs=currentBook.songPrefs,tts=(mode=="live"||mode=="dry"||mode=="lookup")?tts:null,reader=currentBook.reader,members=currentBook.members});
  var p=new Process{StartInfo=new ProcessStartInfo(NodeExe(),"main.mjs "+cmd+" --ipc"){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8}};
  var inbox=new Inbox(this,p);
  DataReceivedEventHandler receive=(s,e)=>inbox.Push(e.Data);
  p.OutputDataReceived+=receive;
  p.ErrorDataReceived+=(sender,err)=>{if(err.Data!=null)inbox.Push("后台诊断 · "+err.Data);};p.Start();proc=p;LockUI(true);
  Status(join?ModeText():"处理中",join?"正在连接…":cmd=="list"?"读取频道中…":cmd=="lookup"?"正在处理…":"正在解析…",join?"等待 TeamSpeak 服务器响应":"此次操作不会向频道发送消息");
  p.BeginOutputReadLine();p.BeginErrorReadLine();
  ThreadPool.QueueUserWorkItem(_=>{
   p.WaitForExit();
   Dispatcher.BeginInvoke(new Action(()=>{
    if(proc==p&&!closing){
     inbox.Drain(int.MaxValue);proc=null;online=new Peer[0];LockUI(false);
     if(cmd=="list"&&channels.Count>0&&!requestedStop){Log("已读取 "+channels.Count+" 个频道，请选择。","连接");ShowChannels();}
     if(requestedStop)Log("已停止。");
    }
    p.Dispose();
   }));
  });
  var bytes=Encoding.UTF8.GetBytes(config+"\n");p.StandardInput.BaseStream.Write(bytes,0,bytes.Length);p.StandardInput.BaseStream.Flush();
 }
 void Snapshot(string name){
  root.UpdateLayout();
  var bmp=new RenderTargetBitmap((int)root.ActualWidth,(int)root.ActualHeight,96,96,PixelFormats.Pbgra32);
  bmp.Render(root);var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(bmp));
  using(var file=File.Create(name))encoder.Save(file);
 }
 [STAThread]static int Main(string[] args){
  Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
  bool test=args.Contains("--check");
  try{
   bool fresh;
   using(var mutex=new Mutex(true,test?null:@"Local\BigFatFish_TS_Assistant",out fresh)){
    if(!fresh){MessageBox.Show("请先退出旧版DeepSpeak，包括托盘里的窗口，再打开 v1.1.0。","DeepSpeak");return 1;}
    var app=new Application();
    var f=new Fish(test,args.Contains("--auto"));
    if(test){
     f.ShowInTaskbar=false;f.Left=-5000;f.Top=-5000;f.WindowStartupLocation=WindowStartupLocation.Manual;
     int ticks=0;
     var t=new Timer{Interval=TimeSpan.FromMilliseconds(180)};
     t.Tick+=(s,e)=>{
      try{
       ticks++;
       if(ticks==1){f.OpenTts();f.OpenReader();f.Members(true);f.Profiles(true);f.Snapshot("Home.png");f.Navigate("Connect");f.Snapshot("Connection.png");f.Navigate("Test");f.Snapshot("Test.png");f.Navigate("Home");f.ShowSettings(true);}
       if(ticks==2){f.Snapshot("Settings.png");f.Set("Moon",true);f.Set("Tab2",true);f.Snapshot("DarkSettings.png");f.ShowSettings(false);f.Snapshot("Dark.png");f.OpenTts();f.OpenReader();f.Members(true);f.Profiles(true);f.Set("Sun",true);f.Run("preview");}
       if(ticks>2&&f.proc==null){
        t.Stop();bool ok=f.history.Any(x=>x.Contains("赛博朋克2077"));
        f.ApplyPrefs(new Dictionary<string,string>{{"server",f.TextOf("Server")},{"channel","2"},{"music","demo"},{"consent","1"},{"auto","0"},{"level","high"},{"dsh03","1"}});
        ok=ok&&f.On("Chime")&&f.On("Consent")&&f.TextOf("Uid")=="demo"&&f.Level()=="high"&&f.Id()=="2";
        ok=ok&&f.WakeWord()=="大肥鱼"&&f.On("WakeNotice");f.TBox("WakeWordInput").Text="小助手";ok=ok&&f.WakeWord()=="小助手"&&f.N<TextBlock>("WakeHint").Text.Contains("小助手");f.runWakeWord=f.WakeWord();
        f.Set("Boost",true);
        f.mode="dry";f.LockUI(true);f.DispatchEvent(new RuntimeEvent{type="state",state="ready",message="已连接"});f.Receive("已唤醒");ok=ok&&!f.clock.IsEnabled&&f.N<TextBlock>("Headline").Text.Contains("小助手");f.DispatchEvent(new RuntimeEvent{type="state",state="wake",slot=1,message="收到语音"});
        ok=ok&&f.clock.IsEnabled&&f.N<TextBlock>("Headline").Text.Contains("15 秒");
        f.Snapshot("Running.png");f.DispatchEvent(new RuntimeEvent{type="state",state="wake",slot=2});f.DispatchEvent(new RuntimeEvent{type="state",state="heard",slot=1});ok=ok&&f.clock.IsEnabled;f.DispatchEvent(new RuntimeEvent{type="state",state="heard",slot=2});
        ok=ok&&!f.clock.IsEnabled&&f.N<TextBlock>("Headline").Text.Contains("等待");
        f.Receive(f.json.Serialize(new {v=1,type="task",id=7,state="running"}));
        f.Receive(f.json.Serialize(new {v=1,type="api_start",id=7,kind="search"}));
        ok=ok&&f.N<TextBlock>("Headline").Text=="正在联网查询";
        f.Receive(f.json.Serialize(new {v=1,type="task",id=7,state="done"}));
        ok=ok&&f.jobs.Count==0&&f.phases.Count==0&&f.N<TextBlock>("Headline").Text.Contains("等待");
        using(var stream=Asset("BigFatFish.ico"))using(var ico=new SD.Icon(stream,32,32))ok=ok&&ico.Width==32;
        f.DispatchEvent(new RuntimeEvent{type="conversation",message="测试问题",text="已收到。",label="示例成员",source="text"});
        f.Navigate("Dialog");f.Snapshot("Conversation.png");ok=ok&&f.N<StackPanel>("Talks").Children.Count==1;
        f.Navigate("Logs");f.Navigate("Home");
        f.DispatchEvent(new RuntimeEvent{type="api_end",kind="chat",ms=280,attempt=1});
        ok=ok&&f.N<TextBlock>("CallsValue").Text=="1"&&f.N<TextBlock>("LatencyValue").Text=="280";
        ok=ok&&f.OperationsCheck()&&f.CompactCheck();
        f.Width=f.MinWidth;f.Height=f.MinHeight;f.UpdateLayout();f.Snapshot("Small.png");
        if(args.Contains("--music-bench"))f.MusicBenchmark();
        if(args.Contains("--bench")){
          for(int round=0;round<6;round++){
           var sw=Stopwatch.StartNew();
           for(int i=0;i<1000;i++){
            f.Log("第 "+i+" 条 · 合成频道任务日志，正在处理","问答");
            if(i%50==49)f.root.UpdateLayout();
           }
           sw.Stop();
           File.AppendAllText("bench.txt",sw.ElapsedMilliseconds+" ");
          }
        }
        app.Shutdown(ok?0:2);
       }else if(ticks>55){t.Stop();app.Shutdown(3);}
      }catch(Exception ex){File.WriteAllText("check-error.txt",ex.ToString());app.Shutdown(4);}
     };t.Start();
    }
    return app.Run(f);
   }
  }catch(Exception ex){if(test)File.WriteAllText("check-error.txt",ex.ToString());else MessageBox.Show(ex.Message,"DeepSpeak");return 5;}
 }
}



