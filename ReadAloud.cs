using System;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;

public class ReadUser {
 public string uid,name,voice;
 public bool enabled=true;
 public override string ToString(){
  return (enabled?"":"[暂停] ")+(String.IsNullOrEmpty(name)?uid:name)+"    ·    "+(voice=="tide"?"Tide":voice=="stella"?"Stella":voice=="qwen"?"千问":voice=="volc"?"火山":"跟随问答");
 }
}
public class ReaderRow {
 public ReadUser User;public string Label;public override string ToString(){return Label;}
}
public class ReadOptions {
 public bool enabled=false;
 public int volume=100,limit=150,rate=100;
 public List<ReadUser> items=new List<ReadUser>();
}
partial class Fish{
 Action<string> readerChanged;
 bool ReaderRunning(){return proc!=null&&!requestedStop&&(mode=="live"||mode=="dry");}
 void SaveReaderVoice(string uid,string voice){
  if(!ReaderRunning()||(voice!="tide"&&voice!="stella")||!currentBook.reader.enabled)return;
  var user=currentBook.reader.items.FirstOrDefault(x=>x.uid==uid&&x.enabled);
  if(user==null)return;
  user.voice=voice;
  try{currentVault.Save(currentBook);}catch{Log("代读音色已切换，但未能保存到本机。","注意");}
  if(readerChanged!=null)readerChanged(uid);
 }
 void ReaderSend(string action,ReadOptions settings,string voice){
  var data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="reader",action=action,settings=settings,voice=voice})+"\n");
  var stream=proc.StandardInput.BaseStream;
  stream.Write(data,0,data.Length);stream.Flush();
 }
 void OpenReader(){
  if(!check&&(!HasChannel()||TextOf("Server")=="")){MessageBox.Show(this,"先填写服务器和频道 ID。","语音代读");return;}
  var vault=ReaderRunning()?currentVault:GetVault();
  var book=check?Notebook.Default():ReaderRunning()?currentBook:vault.Read();
  var g=Editor("ReadAloud.xaml");
  var win=new Window{Owner=this,Title="大肥鱼 · 语音代读",Content=new Viewbox{Child=g},Width=Math.Min(900,SystemParameters.WorkArea.Width-10),Height=Math.Min(672,SystemParameters.WorkArea.Height-10),WindowStartupLocation=WindowStartupLocation.CenterOwner};
  Func<string,Button> btn=n=>(Button)g.FindName(n);
  var list=(ListBox)g.FindName("Users");
  var peers=(ComboBox)g.FindName("Online");
  var uid=(TextBox)g.FindName("Uid");
  var voice=(ComboBox)g.FindName("Voice");
  var power=(CheckBox)g.FindName("Enabled");
  var activeUser=(CheckBox)g.FindName("Active");
  var volume=(Slider)g.FindName("Volume");
  var rate=(ComboBox)g.FindName("Rate");
  var rates=new[]{50,75,100,125,150,175,200};
  rate.ItemsSource=rates.Select(x=>(x/100.0).ToString("0.##")+"×").ToArray();
  rate.SelectedIndex=rates.Contains(book.reader.rate)?Array.IndexOf(rates,book.reader.rate):2;
  var limit=(TextBox)g.FindName("Limit");
  var hint=(TextBlock)g.FindName("Hint");
  Func<ReadUser> selectedUser=()=>list.SelectedItem is ReaderRow?((ReaderRow)list.SelectedItem).User:null;
  Func<string> selectedVoice=()=>voice.SelectedItem is VoiceOption?((VoiceOption)voice.SelectedItem).Id:"default";
  Action<string> loadVoices=id=>{
   var options=tts.Options(true,id);
   voice.ItemsSource=options;
   voice.SelectedItem=options.FirstOrDefault(x=>x.Id==id);
   if(voice.SelectedIndex<0)voice.SelectedIndex=0;
  };
  Action<ReadUser> selectUser=u=>list.SelectedItem=((ReaderRow[])list.ItemsSource).FirstOrDefault(x=>x.User==u);
  ((TextBlock)g.FindName("Scope")).Text=TextOf("Server")+"    /    频道 "+Id();
  power.IsChecked=book.reader.enabled;
  Action level=()=>((TextBlock)g.FindName("Percent")).Text=(int)volume.Value+"%";
  volume.ValueChanged+=(o,e)=>level();volume.Value=book.reader.volume;level();
  limit.Text=book.reader.limit.ToString();
  hint.Text="可在语音合成中新增音色档案，每位成员独立绑定。";
  Action<ReadUser> show=u=>{
   uid.Text=u==null?"":u.uid;uid.IsReadOnly=u!=null;
   activeUser.IsChecked=u==null||u.enabled;
   loadVoices(u==null?"default":u.voice);
  };
  Action reload=()=>list.ItemsSource=book.reader.items.Select(u=>new ReaderRow{User=u,Label=(u.enabled?"":"[暂停] ")+(String.IsNullOrEmpty(u.name)?u.uid:u.name)+"    ·    "+tts.Label(u.voice,true)}).ToArray();
  loadVoices("default");
  reload();
  list.SelectionChanged+=(o,e)=>{peers.SelectedIndex=-1;show(selectedUser());};
  peers.DropDownOpened+=(o,e)=>peers.ItemsSource=online;
  peers.SelectionChanged+=(o,e)=>{
   var peer=peers.SelectedItem as Peer;if(peer==null)return;
   var u=book.reader.items.FirstOrDefault(x=>x.uid==peer.uid);
   selectUser(u);show(u);uid.Text=peer.uid;
  };
  btn("New").Click+=(o,e)=>{list.SelectedIndex=peers.SelectedIndex=-1;show(null);uid.Focus();};
  Action<bool> apply=remove=>{
   int max;
   if(!Int32.TryParse(limit.Text,out max)||max<1||max>150){hint.Text="请输入 1 到 150 之间的字数。";return;}
   var id=uid.Text.Trim();
   var selected=selectedUser();
   if(remove&&selected==null){hint.Text="请先选中要移除的成员。";return;}
   var next=new ReadOptions{enabled=power.IsChecked==true,limit=max,rate=rates[rate.SelectedIndex],volume=(int)volume.Value,items=book.reader.items.ToList()};
   ReadUser user=null;
   if(remove)next.items.Remove(selected);
   else if(id!=""){
    if(!Regex.IsMatch(id,@"^[a-zA-Z0-9+/=_-]{3,128}$")){hint.Text="请填写有效的 TS UID。";return;}
    if(selected==null&&next.items.Any(x=>x.uid==id)){hint.Text="已有此 UID，请从左侧选择。";return;}
    var peer=online.FirstOrDefault(x=>x.uid==id);
    user=new ReadUser{uid=id,name=peer!=null?peer.name:selected!=null?selected.name:"",enabled=activeUser.IsChecked==true,voice=selectedVoice()};
    if(selected!=null)next.items[next.items.IndexOf(selected)]=user;else next.items.Add(user);
   }
   var old=book.reader;book.reader=next;
   try{if(!check)vault.Save(book);}catch{book.reader=old;hint.Text="本机保存失败，未应用修改。";return;}
   reload();selectUser(user);
   if(remove)show(null);
   hint.Text=next.enabled?"已保存，当前启用 "+next.items.Count(x=>x.enabled)+" 位成员。":"已保存，频道代读已关闭。";
   if(ReaderRunning()&&!check)try{ReaderSend("update",next,null);}catch{hint.Text="已保存，运行中同步失败，请重启助手。";}
  };
  btn("Apply").Click+=(o,e)=>apply(false);
  btn("Delete").Click+=(o,e)=>apply(true);
  foreach(string name in new[]{"Try","Clear"})btn(name).Click+=(o,e)=>{
   if(!ReaderRunning()){hint.Text="请先启动助手或进入试运行。";return;}
   try{
    bool test=name=="Try";
    if(!test)StopAnswer();
    ReaderSend(test?"preview":"clear",null,selectedVoice());
    hint.Text=test?"正在请求本机试听，音量使用已保存的设置。":"已停止当前代读并清空待播消息。";
   }catch{hint.Text="助手已断开，请重新启动。";}
  };
  btn("Done").Click+=(o,e)=>win.Close();
  if(check){
   uid.Text="demo123=";power.IsChecked=true;voice.SelectedIndex=2;apply(false);
   if(book.reader.items.Single().voice!="tide")throw new Exception("代读设置检查失败");
   apply(true);if(book.reader.items.Count!=0)throw new Exception("代读移除检查失败");
   var originalTts=tts;
   try {
    tts=new SpeechSettings{schema=1,profiles=new List<VoiceProfile>{
     new VoiceProfile{id="voice-a",name="成员甲",provider="qwen",model="qwen-audio-3.0-tts-plus",voice="demo-a"},
     new VoiceProfile{id="voice-b",name="成员乙",provider="qwen",model="qwen-audio-3.0-tts-plus",voice="demo-b"}}};
    show(null);uid.Text="demo123=";loadVoices("voice-a");apply(false);
    list.SelectedIndex=-1;show(null);uid.Text="demo456=";loadVoices("voice-b");apply(false);
    if(book.reader.items.Count!=2||book.reader.items[0].voice!="voice-a"||book.reader.items[1].voice!="voice-b")throw new Exception("代读档案绑定自检失败");
    list.SelectedIndex=0;
    if(selectedVoice()!="voice-a"||!((ReaderRow)list.SelectedItem).Label.Contains("成员甲"))throw new Exception("代读档案显示自检失败");
   }finally{tts=originalTts;}
   return;
  }
  readerChanged=id=>{
   var selected=selectedUser();reload();selectUser(selected);
   if(uid.Text==id)show(book.reader.items.FirstOrDefault(x=>x.uid==id));
  };
  try{win.ShowDialog();}finally{readerChanged=null;}
 }
}
