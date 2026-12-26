using System;
using System.IO;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Markup;
using System.Windows.Shell;
using Microsoft.Win32;

partial class Fish {
 const string UiKey=@"Software\BigFatFish\Appearance";
 string currentPage="Home",beforeSettings="Home",theme="System";
 bool dark,connected;
 long apiCalls,elapsed,totalSuccess;
 readonly string[] pageIds={"Home","Connect","Test","Dialog","Logs","Settings","Music","Tasks","Metrics","Health"};
 readonly string[] pageTitles={"运行总览","连接与唤醒","指令测试","对话记录","运行日志","系统设置","音乐中心","任务队列","运行统计","一键诊断"};
 readonly string[] descriptions={"TeamSpeak 语音助手","服务器与语音检测","本机预览，不发至频道","本次运行","最近 160 条","保存后重新连接生效","超级歌姬与内置播放","当前频道","本次运行","本机与网络"};
 void ShowSettings(bool show){
  if(show){Navigate("Settings");Set("Tab0",true);P("Key").Focus();}
  else Navigate(beforeSettings);
 }
 void Navigate(string id){
  int i=Array.IndexOf(pageIds,id);
  if(i<0||id=="Settings"&&proc!=null)return;
  if(id=="Settings"&&currentPage!=id)beforeSettings=currentPage;
  currentPage=id;
  ShowPanel("QuickStop",proc!=null&&id!="Home");
  foreach(string p in pageIds)B(p).Tag=id==p?"on":null;
  TextAt("PageTitle",pageTitles[i]);TextAt("PageHint",descriptions[i]);
  ShowPanel("Shade",id=="Settings");ShowPanel("Conversations",id=="Dialog");
  ShowPanel("Work",id=="Home"||id=="Connect"||id=="Test"||id=="Logs");OpenOperations(id);
  if(id=="Tasks"||id=="Music"||id=="Metrics"||id=="Health")B(id).BringIntoView();
  ShowPanel("Overview",id=="Home");ShowPanel("Connection",id=="Connect");ShowPanel("Testing",id=="Test");
  ShowPanel("MoreLogs",id!="Logs");
  TextAt("LogTitle",id=="Logs"?"事件明细":id=="Home"?"最近活动":"运行日志");
  if(id=="Dialog"){
   TextAt("TalkEmptyTitle",On("TalkHistory")?"暂无对话":"对话显示已关闭");
   TextAt("TalkEmptyHint",On("TalkHistory")?"说「"+CurrentWakeWord()+"」唤醒，或在频道发送 @DeepSpeak 加上问题":"可在系统设置的连接与常规中启用");
   N<ScrollViewer>("TalkScroll").ScrollToEnd();
  }
  if(rows.Count>0&&N<Grid>("Work").Visibility==Visibility.Visible)N<ListBox>("Events").ScrollIntoView(rows[rows.Count-1]);
 }
 void ShowPanel(string n,bool on){N<UIElement>(n).Visibility=on?Visibility.Visible:Visibility.Collapsed;}
 void MaximizeOrRestore(){WindowState=WindowState==WindowState.Maximized?WindowState.Normal:WindowState.Maximized;}
 void InitShell(){
  WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.CanResize;WindowStartupLocation=WindowStartupLocation.CenterScreen;
  WindowChrome.SetWindowChrome(this,new WindowChrome{CaptionHeight=0,ResizeBorderThickness=new Thickness(6),CornerRadius=new CornerRadius(0),GlassFrameThickness=new Thickness(0),UseAeroCaptionButtons=false});
  double fit=check?1:Math.Min(1,Math.Min((SystemParameters.WorkArea.Width-12)/978.0,(SystemParameters.WorkArea.Height-12)/676.0));
  MinWidth=978*fit;MinHeight=676*fit;
  if(fit<1)root.LayoutTransform=new ScaleTransform(fit,fit);
  Width=check?1120:Math.Max(MinWidth,Math.Min(1160,SystemParameters.WorkArea.Width-30));
  Height=check?772:Math.Max(MinHeight,Math.Min(800,SystemParameters.WorkArea.Height-24));
  Content=root;
  InitOperations();Click("Max",MaximizeOrRestore);Click("QuickStop",()=>{if(proc!=null)Stop();});
  foreach(string name in new[]{"Home","Connect","Test","Logs","Dialog","Music","Tasks","Metrics","Health"}){
   string page=name;Click(page,()=>Navigate(page));
  }
  Click("MoreLogs",()=>Navigate("Logs"));Click("GoHome",()=>Navigate("Home"));
  Click("Login",()=>ShowSettings(true));
  Click("ClearTalk",()=>{N<StackPanel>("Talks").Children.Clear();ShowPanel("TalkEmpty",true);});
  for(int i=0;i<4;i++){
   int index=i;
   N<RadioButton>("Tab"+i).Checked+=(s,e)=>{
    for(int k=0;k<4;k++)ShowPanel("Section"+k,k==index);
    N<ScrollViewer>("ConfigScroll").ScrollToTop();
   };
  }
  Set("Tab0",true);
  foreach(var choice in new[]{"Sun","Moon","System"}){
   var value=choice;
   N<RadioButton>(choice).Checked+=(s,e)=>{
    theme=value;ApplyTheme();
    if(!check)try{using(var k=Registry.CurrentUser.CreateSubKey(UiKey))k.SetValue("Theme",theme);}catch{Log("无法保存外观选项","注意");}
   };
  }
  if(!check){
   try{using(var k=Registry.CurrentUser.OpenSubKey(UiKey))if(k!=null)theme=(string)k.GetValue("Theme","System");}catch{}
   SystemEvents.UserPreferenceChanged+=UserThemeChanged;
   Closed+=(s,e)=>SystemEvents.UserPreferenceChanged-=UserThemeChanged;
  }
  Set(check?"Sun":theme=="Moon"||theme=="Sun"?theme:"System",true);
  Navigate("Home");
  N<Grid>("Header").MouseLeftButtonDown+=(sender,e)=>{
   if(e.LeftButton!=MouseButtonState.Pressed)return;
   if(e.ClickCount==2)MaximizeOrRestore();
   else if(WindowState!=WindowState.Maximized)DragMove();
  };
 }
 void UserThemeChanged(object sender,UserPreferenceChangedEventArgs args){
  if(!closing)Dispatcher.BeginInvoke(new Action(()=>{if(theme=="System"&&!closing)ApplyTheme();}));
 }
 bool SystemDark(){
  try{using(var k=Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))return k!=null&&Convert.ToInt32(k.GetValue("AppsUseLightTheme",1))==0;}
  catch{return false;}
 }
 void ApplyTheme(){
  dark=theme=="Moon"||theme=="System"&&SystemDark();
  var keys=new[]{"Base","Card","Ink","Sub","Muted","Edge","Tint","Blue","Soft"};
  var values=dark?new[]{"#101723","#192334","#F0F5FF","#C1CDE3","#9BACC8","#303F56","#243D68","#94BCFF","#131E2E"}:
    new[]{"#F3F6FC","#FFFFFF","#172C50","#455D82","#64789A","#DFE7F4","#E8F0FF","#255FDC","#F6F9FE"};
  for(int i=0;i<keys.Length;i++)root.Resources[keys[i]]=ColorOf(values[i]);
  Background=ColorOf(values[0]);ApplyAccent();
 }
 Grid Editor(string name){
  string x;
  using(var reader=new StreamReader(Asset(name)))x=reader.ReadToEnd();
  if(dark){
   using(var template=new StreamReader(Asset("DarkInputs.xaml")))x=x.Replace("</Grid.Resources>",template.ReadToEnd()+"</Grid.Resources>");
   x=x.Replace("#F2F6FC","#101723").Replace("#1B3253","#F0F5FF").Replace("Background=\"White\"","Background=\"#192334\"").Replace("#E6EFFF","#243D68").Replace("#E8F0FF","#243D68");
   foreach(var c in new[]{"#2057B8","#3060B9","#526C91","#527099","#536E95","#577295","#597192","#647C9E"})x=x.Replace(c,"#B7CFFF");
   foreach(var c in new[]{"#C8D8EC","#CDDAED","#DCE6F4"})x=x.Replace(c,"#3A4B67");
   x=x.Replace("<Style TargetType=\"TextBox\">","<Style TargetType=\"TextBox\"><Setter Property=\"Background\" Value=\"#101723\"/><Setter Property=\"Foreground\" Value=\"#EDF3FF\"/><Setter Property=\"CaretBrush\" Value=\"White\"/>")
    .Replace("<ListBox Name=","<ListBox Background=\"#192334\" Foreground=\"#EDF3FF\" Name=").Replace("<ListBox Grid.Row=","<ListBox Background=\"#192334\" Foreground=\"#EDF3FF\" Grid.Row=");
  }
  return (Grid)XamlReader.Parse(x);
 }
 void Stats(RuntimeEvent e){
  if(e.type=="api_end"){
   apiCalls+=Math.Max(1,e.attempt);
   if(String.IsNullOrEmpty(e.code)){totalSuccess++;elapsed+=e.ms;}
   TextAt("CallsValue",apiCalls.ToString());
   TextAt("LatencyValue",totalSuccess==0?"—":Math.Round((double)elapsed/totalSuccess).ToString());
  }
  if(e.type=="peers"&&connected)TextAt("PeersValue",(e.items==null?0:e.items.Length).ToString());
 }
 void Conversation(RuntimeEvent e){
  if(!On("TalkHistory")||String.IsNullOrWhiteSpace(e.text))return;
  var list=N<StackPanel>("Talks");
  var box=new StackPanel{Margin=new Thickness(2,5,4,15)};
  var caption=new TextBlock{FontSize=12,Text=DateTime.Now.ToString("HH:mm:ss")+"    "+e.label+"  ·  "+(e.source=="text"?"文字":"语音")};
  caption.SetResourceReference(TextBlock.ForegroundProperty,"Muted");box.Children.Add(caption);
  box.Children.Add(new TextBlock{Text=e.message,FontWeight=FontWeights.SemiBold,TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,6,0,10)});
  var response=new Border{Padding=new Thickness(14,11,14,11),CornerRadius=new CornerRadius(10),Child=new TextBlock{Text="DeepSpeak    "+e.text,TextWrapping=TextWrapping.Wrap,LineHeight=23}};
  response.SetResourceReference(Border.BackgroundProperty,"Soft");box.Children.Add(response);
  if(list.Children.Count>=80)list.Children.RemoveAt(0);
  list.Children.Add(box);ShowPanel("TalkEmpty",false);
  N<ScrollViewer>("TalkScroll").ScrollToEnd();
 }
}
