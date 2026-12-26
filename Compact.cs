using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using Forms=System.Windows.Forms;
using System.IO;

partial class Fish {
 Window mini;
 Border card;
 int accent,alpha;
 IntPtr shellHandle;
 bool hot;
 Forms.ToolStripItem trayHold;
 const int hotId=516;
 [DllImport("user32.dll")]static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint key);
 [DllImport("user32.dll")]static extern bool UnregisterHotKey(IntPtr h,int id);
 T M<T>(string id) where T:class{return (T)card.FindName(id);}
 void ApplyAccent(){
  if(accent>0){
   root.Resources["Blue"]=ColorOf(accent==1?(dark?"#6DE9D0":"#007764"):(dark?"#C8B1FF":"#7242CF"));
   root.Resources["Tint"]=ColorOf(accent==1?(dark?"#153F40":"#DCF7F1"):(dark?"#382D5A":"#F1EAFF"));
  }
  var colors=accent==0?new[]{"#163FC5","#2668EB","#249CEF"}:accent==1?new[]{"#045765","#007A74","#0CA98F"}:new[]{"#4B289D","#7541CE","#9965DF"};
  var gradient=new LinearGradientBrush{StartPoint=new Point(0,1),EndPoint=new Point(1,.1)};
  for(int i=0;i<3;i++)gradient.GradientStops.Add(new GradientStop(((SolidColorBrush)ColorOf(colors[i])).Color,i*.5));
  N<Border>("Hero").Background=gradient;
  N<Border>("Brand").Background=ColorOf(colors[1]);
  B("Start").Foreground=N<System.Windows.Shapes.Path>("PlaySymbol").Fill=ColorOf(colors[0]);
  if(card!=null)foreach(string k in new[]{"Base","Card","Ink","Sub","Muted","Edge","Tint","Blue","Soft"})card.Resources[k]=root.Resources[k];
 }
 static double Bound(double n,double min,double max){return double.IsNaN(n)||double.IsInfinity(n)?min:Math.Max(min,Math.Min(max,n));}
 static int ReadUi(RegistryKey k,string key,int fallback){return k==null?fallback:Convert.ToInt32(k.GetValue(key,fallback));}
 void Place(Window w,double x,double y){
  Rect a=SystemParameters.WorkArea;
  var r=new Rect(x,y,w.Width,w.Height);
  var source=PresentationSource.FromVisual(this);
  if(source!=null){
   var transform=source.CompositionTarget.TransformToDevice;
   foreach(var screen in Forms.Screen.AllScreens){
    var b=screen.WorkingArea;
    var area=new Rect(b.Left/transform.M11,b.Top/transform.M22,b.Width/transform.M11,b.Height/transform.M22);
    if(area.Contains(new Point(r.Left+32,r.Top+24))){a=area;break;}
   }
  }
  w.WindowStartupLocation=WindowStartupLocation.Manual;
  w.Left=Bound(x,a.Left,a.Right-w.Width);
  w.Top=Bound(y,a.Top,a.Bottom-w.Height);
 }
 void LoadLayout(){
  Rect a=SystemParameters.WorkArea;
  Place(mini,a.Right-mini.Width-24,a.Bottom-mini.Height-24);
  try{using(var k=Registry.CurrentUser.OpenSubKey(UiKey)){
   if(k==null)return;
   accent=(int)Bound(ReadUi(k,"Accent",0),0,2);
   alpha=(int)Bound(ReadUi(k,"Alpha",0),0,3);
   mini.Topmost=ReadUi(k,"Pinned",1)!=0;
   Place(mini,ReadUi(k,"MiniX",(int)mini.Left),ReadUi(k,"MiniY",(int)mini.Top));
   if(k.GetValue("MainX")!=null){
    Width=Bound(ReadUi(k,"Width",(int)Width),MinWidth,a.Width);
    Height=Bound(ReadUi(k,"Height",(int)Height),MinHeight,a.Height);
    Place(this,ReadUi(k,"MainX",0),ReadUi(k,"MainY",0));
   }
  }}catch{Log("无法读取窗口布局，已使用默认值","注意");}
  ApplyTheme();
 }
 void CloseCompact(){
  if(hot)UnregisterHotKey(shellHandle,hotId);
  try{using(var k=Registry.CurrentUser.CreateSubKey(UiKey)){
   var b=RestoreBounds;
   if(!b.IsEmpty){
    k.SetValue("MainX",(int)b.Left);k.SetValue("MainY",(int)b.Top);
    k.SetValue("Width",(int)b.Width);k.SetValue("Height",(int)b.Height);
   }
   k.SetValue("MiniX",(int)mini.Left);k.SetValue("MiniY",(int)mini.Top);
   k.SetValue("Alpha",alpha);k.SetValue("Pinned",mini.Topmost?1:0);k.SetValue("Accent",accent);
  }}catch{}
  mini.Close();
 }
 void ShowMini(){
  if(closing||!IsEnabled)return;
  RefreshCompact();
  if(!check)Place(mini,mini.Left,mini.Top);
  mini.Show();Hide();
 }
 void ToggleMini(){if(mini.IsVisible)Restore();else ShowMini();}
 IntPtr ShellMessage(IntPtr h,int msg,IntPtr wp,IntPtr lp,ref bool handled){
  if(msg==0x312&&wp.ToInt32()==hotId){handled=true;Dispatcher.BeginInvoke(new Action(ToggleMini));}
  return IntPtr.Zero;
 }
 void InitCompact(Forms.ContextMenuStrip menu){
  using(var file=Asset("Compact.xaml"))card=(Border)XamlReader.Load(file);
  mini=new Window{Title="DeepSpeak · 迷你模式",WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,
   AllowsTransparency=true,Background=Brushes.Transparent,ShowInTaskbar=false,Topmost=true,Width=360,Height=124,Content=card,ShowActivated=false};
  M<Image>("FishFace").Source=Icon;
  mini.Closing+=(s,e)=>{if(!closing){e.Cancel=true;mini.Hide();}};
  card.MouseLeftButtonDown+=(s,e)=>{if(e.ClickCount==2)Restore();else mini.DragMove();};
  Click("Compact",ShowMini);Click("Palette",()=>{accent=(accent+1)%3;ApplyTheme();});
  M<Button>("Full").Click+=(s,e)=>Restore();
  M<Button>("HideMini").Click+=(s,e)=>mini.Hide();
  M<Button>("Pin").Click+=(s,e)=>{mini.Topmost=!mini.Topmost;RefreshCompact();};
  M<Button>("Alpha").Click+=(s,e)=>{alpha=(alpha+1)%4;RefreshCompact();};
  M<Button>("Accent").Click+=(s,e)=>{accent=(accent+1)%3;ApplyTheme();};
  M<Button>("Hold").Click+=(s,e)=>SendQueue(paused?"resume":"pause",0);
  M<Button>("Queue").Click+=(s,e)=>{Restore();Navigate("Tasks");};
  ApplyAccent();ShowLevels(new int[20]);
  if(!check){
   menu.Items.Add("迷你悬浮窗",null,(s,e)=>Dispatcher.BeginInvoke(new Action(ShowMini)));
   trayHold=menu.Items.Add("暂停接收",null,(s,e)=>Dispatcher.BeginInvoke(new Action(()=>SendQueue(paused?"resume":"pause",0))));
   menu.Items.Add("任务队列",null,(s,e)=>Dispatcher.BeginInvoke(new Action(()=>{Restore();Navigate("Tasks");})));
   SourceInitialized+=(s,e)=>{
    shellHandle=new WindowInteropHelper(this).Handle;
    HwndSource.FromHwnd(shellHandle).AddHook(ShellMessage);
    hot=RegisterHotKey(shellHandle,hotId,0x4003,0x46);
    if(!hot){B("Compact").ToolTip="迷你悬浮窗";M<Button>("Full").ToolTip="返回主窗口";Log("Ctrl + Alt + F 已被占用，请使用窗口按钮或托盘切换。","注意");}
    LoadLayout();RefreshCompact();
   };
  }
  RefreshCompact();
 }

 void RefreshCompact(){
  if(card==null)return;
  bool enabled=proc!=null&&!requestedStop&&(mode=="live"||mode=="dry");
  string action=paused?"恢复接收":"暂停接收";
  if(trayHold!=null){trayHold.Enabled=enabled;trayHold.Text=action;}
  M<Button>("Hold").IsEnabled=enabled;M<Button>("Hold").Content=action;
  M<Button>("Queue").Content="任务 "+jobs.Count;
  M<Button>("Pin").Content=mini.Topmost?"已置顶":"置顶";
  mini.Opacity=1-alpha*.1;M<Button>("Alpha").Content=(100-10*alpha)+"%";
  M<TextBlock>("Caption").Text="DeepSpeak  /  "+(paused?"已暂停":String.IsNullOrEmpty(badge)?"未连接":badge);
  M<TextBlock>("Activity").Text=N<TextBlock>("Headline").Text;
  M<System.Windows.Shapes.Ellipse>("Signal").Fill=ColorOf(paused?"#E99825":connected?"#16BB88":"#8298B6");
  bool pulse=(listening.Count>0||jobs.Count>0)&&SystemParameters.ClientAreaAnimation;
  foreach(var dot in new[]{M<System.Windows.Shapes.Ellipse>("Signal"),N<System.Windows.Shapes.Ellipse>("Dot")}){
   if(pulse&&!dot.HasAnimatedProperties)dot.BeginAnimation(OpacityProperty,new DoubleAnimation(1,.32,TimeSpan.FromMilliseconds(650)){AutoReverse=true,RepeatBehavior=RepeatBehavior.Forever});
   else if(!pulse&&dot.HasAnimatedProperties)dot.BeginAnimation(OpacityProperty,null);
  }
 }
 void ShowLevels(int[] levels){
  if(levels==null||levels.Length!=20||card==null)return;
  foreach(var panel in new[]{M<StackPanel>("Meter"),N<StackPanel>("MainMeter")}){
   for(int i=0;i<20;i++){
    if(panel.Children.Count==i){
     var bar=new Border{Width=2,CornerRadius=new CornerRadius(1),Margin=new Thickness(.7,0,.7,0),VerticalAlignment=VerticalAlignment.Center};
     if(panel==M<StackPanel>("Meter"))bar.SetResourceReference(Border.BackgroundProperty,"Blue");else bar.Background=Brushes.White;
     panel.Children.Add(bar);
    }
    var item=(Border)panel.Children[i];
    double h=2+Bound(levels[i],0,20);
    item.Opacity=h>2?.92:.42;
    if(!check&&panel.IsVisible&&SystemParameters.ClientAreaAnimation)item.BeginAnimation(HeightProperty,new DoubleAnimation(item.ActualHeight,h,TimeSpan.FromMilliseconds(140)){FillBehavior=FillBehavior.Stop});
    item.Height=h;
   }
  }
 }
 bool CompactCheck(){
  InitCompact(null);mini.Left=-4000;mini.Top=-4000;mini.WindowStartupLocation=WindowStartupLocation.Manual;
  mini.Show();connected=true;badge="正式运行  /  #2";listening[1]=DateTime.UtcNow.AddSeconds(12);Tick();
  ShowLevels(new[]{0,3,6,4,9,12,6,10,18,15,7,5,11,16,9,6,3,5,3,0});
  bool ok=M<TextBlock>("Activity").Text.Contains("我在听")&&M<StackPanel>("Meter").Children.Count==20;
  foreach(string name in new[]{"Mini","MiniDark"}){
   if(name=="MiniDark"){Set("Moon",true);accent=1;ApplyTheme();}
   card.UpdateLayout();
   var bmp=new RenderTargetBitmap(360,124,96,96,PixelFormats.Pbgra32);bmp.Render(card);
   var encoder=new PngBitmapEncoder();encoder.Frames.Add(BitmapFrame.Create(bmp));
   using(var file=File.Create(name+".png"))encoder.Save(file);
  }
  paused=true;listening.Clear();jobs.Clear();Tick();
  ok=ok&&M<Button>("Hold").Content.ToString()=="恢复接收";
  paused=false;mini.Hide();
  ToggleMini();ok=ok&&mini.IsVisible&&!IsVisible;
  ToggleMini();ok=ok&&IsVisible&&!mini.IsVisible;
  LockUI(false);accent=0;Set("Sun",true);Status("未连接","准备就绪","配置频道后启动，或先进行试运行");
  return ok;
 }
}
