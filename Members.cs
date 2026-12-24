using System;
using System.Linq;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Windows.Media;
public class Playlist {public string name,id;}
public class Member {
 public string uid,name,preference;
 public string[] aliases=new string[0];
 public List<Playlist> lists=new List<Playlist>();
 public override string ToString(){return name+"    ·    "+lists.Count+" 个歌单";}
 public static string Key(string s){return Regex.Replace(s.Normalize(NormalizationForm.FormKC).ToLowerInvariant(),@"[\p{P}\p{Z}\s]","");}
 public static string Label(string s){
  if(!Regex.IsMatch(s,@"^[\p{L}\p{N} ·_-]{1,24}$")||Key(s)=="")throw new Exception("名称请使用 1 到 24 个汉字、字母或数字。");
  return s.Trim();
 }
 public static Playlist Parse(string line){
  var m=Regex.Match(line.Trim(),@"^(.+?)\s+(\S+)$");
  if(!m.Success)throw new Exception("歌单格式应为：名称 空格 ID 或完整链接。");
  string label=Label(m.Groups[1].Value),id=m.Groups[2].Value;
  if(id.StartsWith("https://",StringComparison.OrdinalIgnoreCase)||id.StartsWith("http://",StringComparison.OrdinalIgnoreCase)){
   var url=new Uri(id);
   if(url.Host!="music.163.com"&&url.Host!="y.music.163.com")throw new Exception("请填写网易云歌单完整地址，不支持短链接。");
   string path=url.Fragment.StartsWith("#/")?url.Fragment.Substring(1):url.PathAndQuery;
   if(!Regex.IsMatch(path,@"^/(?:m/)?playlist(?:/|\?)"))throw new Exception("需要歌单链接，不能使用单曲或专辑链接。");
   id=Regex.Match(path,@"(?:[?&]id=|/playlist/)([1-9]\d{0,14})(?:[&#/?]|$)").Groups[1].Value;
  }
  if(!Regex.IsMatch(id,@"^[1-9][0-9]{0,14}$"))throw new Exception("请检查歌单 ID，或直接粘贴纯数字 ID。");
  return new Playlist{name=label,id=id};
 }
}
public class Peer{
 public string uid,name;
 public override string ToString(){return name+"    ·    "+uid;}
}
partial class Fish{
 Peer[] online=new Peer[0];
 string ReplyMode(){return On("Both")?"both":On("TextOnly")?"text":"voice";}
 void Members(bool testing){
  if(!testing&&(!HasChannel()||TextOf("Server")=="")){MessageBox.Show(this,"请先填写服务器和频道 ID，再绑定成员。","成员与歌单");return;}
  var vault=GetVault();
  var b=testing?Notebook.Default():proc!=null&&mode!="probe"&&mode!="list"&&mode!="preview"?currentBook:vault.Read();
  Grid g=Editor("Members.xaml");
  var win=new Window{Owner=this,Title="大肥鱼 · 成员与歌单",Content=new Viewbox{Child=g},Width=Math.Min(896,SystemParameters.WorkArea.Width-10),Height=Math.Min(672,SystemParameters.WorkArea.Height-10),WindowStartupLocation=WindowStartupLocation.CenterOwner,Background=ColorOf(dark?"#101723":"#F2F6FC")};
  Func<string,TextBox> box=n=>(TextBox)g.FindName(n);
  var list=(ListBox)g.FindName("People");var peers=(ComboBox)g.FindName("Online");
  var note=(TextBlock)g.FindName("Feedback");
  ((TextBlock)g.FindName("Scope")).Text=TextOf("Server")+"   /   频道 "+Id();
  Member selected=null;
  Action<Member> show=m=>{
   selected=m;var entry=m??new Member();
   box("UID").Text=entry.uid??"";box("MemberName").Text=entry.name??"";box("Aliases").Text=string.Join("，",entry.aliases);
   box("Lists").Text=string.Join(Environment.NewLine,entry.lists.Select(p=>p.name+" "+p.id));
   box("Pref").Text=entry.preference??"";
   box("UID").IsReadOnly=m!=null;
  };
  Action reload=()=>{list.ItemsSource=b.members.ToArray();};
  list.SelectionChanged+=(o,e)=>show((Member)list.SelectedItem);
  Action refresh=()=>{peers.ItemsSource=online;};
  peers.DropDownOpened+=(o,e)=>{if(peers.ItemsSource!=online)refresh();};
  peers.SelectionChanged+=(o,e)=>{
   var p=peers.SelectedItem as Peer;if(p==null)return;
   list.SelectedItem=b.members.FirstOrDefault(v=>v.uid==p.uid);
   show((Member)list.SelectedItem);box("UID").Text=p.uid;
  };
  refresh();reload();show(null);
  Action<List<Member>> store=items=>{
   var prev=b.members;b.members=items;
   if(!testing){
    try{vault.Save(b);}catch{b.members=prev;throw;}
    if(proc!=null&&(mode=="live"||mode=="dry")){
     var data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="members",items=items})+"\n");
     try{proc.StandardInput.BaseStream.Write(data,0,data.Length);proc.StandardInput.BaseStream.Flush();}catch{MessageBox.Show(win,"已保存，停止并重新启动助手后生效。");}
    }
   }
   reload();
  };
  Action save=()=>{
   var entry=new Member{uid=box("UID").Text.Trim(),name=Member.Label(box("MemberName").Text.Trim()),preference=box("Pref").Text.Trim()};
   if(!Regex.IsMatch(entry.uid,@"^[a-zA-Z0-9+/=_-]{3,128}$"))throw new Exception("请检查 TS 唯一身份 UID，不能填写昵称。");
   entry.aliases=Regex.Split(box("Aliases").Text,@"[,，、;；]").Select(x=>x.Trim()).Where(x=>x!="").Select(Member.Label).ToArray();
   var others=b.members.Where(v=>v!=selected).ToList();
   if(others.Any(v=>v.uid==entry.uid))throw new Exception("UID 已绑定，请在左边选择已有成员。");
   var labels=new HashSet<string>(others.SelectMany(v=>v.aliases.Concat(new[]{v.name})).Select(Member.Key));
   foreach(var alias in entry.aliases.Concat(new[]{entry.name}))if(!labels.Add(Member.Key(alias))||new[]{"我","他","她","自己","默认"}.Contains(Member.Key(alias)))throw new Exception("名称或别名重复，或使用了保留称呼。");
   var titles=new HashSet<string>();
   foreach(var line in box("Lists").Text.Split('\n').Where(x=>!string.IsNullOrWhiteSpace(x))){
    var p=Member.Parse(line);string key=Regex.Replace(Member.Key(p.name),"歌单$","");
    if(key==""||!titles.Add(key)||entry.lists.Any(x=>x.id==p.id))throw new Exception("请检查歌单重名、重复 ID 或空名称。");
    entry.lists.Add(p);
   }
   if(entry.lists.Count>20)throw new Exception("每名成员最多 20 个歌单。");
   others.Add(entry);store(others);list.SelectedItem=entry;note.Text="已保存 "+entry.name+" 的资料。首个歌单为默认歌单。";
  };
  ((Button)g.FindName("Save")).Click+=(o,e)=>{try{save();}catch(Exception ex){MessageBox.Show(win,ex.Message,"保存失败");}};
  ((Button)g.FindName("New")).Click+=(o,e)=>{peers.SelectedIndex=-1;list.SelectedIndex=-1;show(null);box("UID").Focus();};
  ((Button)g.FindName("Delete")).Click+=(o,e)=>{
   if(selected==null||MessageBox.Show(win,"解除本频道中 "+selected.name+" 的绑定和歌单？","成员与歌单",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
   try{store(b.members.Where(v=>v!=selected).ToList());show(null);note.Text="已解除绑定。";}catch(Exception ex){MessageBox.Show(win,ex.Message);}
  };
  if(testing){
   box("UID").Text="demo123=";box("MemberName").Text="阿伟";box("Aliases").Text="阿威，伟哥";
   box("Lists").Text="日系 https://music.163.com/#/playlist?id=123456789&userid=998\n开车 987654321";save();
   if(b.members.Single().lists.First().id!="123456789")throw new Exception("成员校验失败");
   g.Measure(new Size(874,618));g.Arrange(new Rect(0,0,874,618));g.UpdateLayout();
   var bmp=new System.Windows.Media.Imaging.RenderTargetBitmap(874,618,96,96,PixelFormats.Pbgra32);
   bmp.Render(g);var png=new System.Windows.Media.Imaging.PngBitmapEncoder();png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bmp));
   using(var file=File.Create("MembersPreview.png"))png.Save(file);
   return;
  }
  win.ShowDialog();
 }
}
