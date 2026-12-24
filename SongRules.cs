using System;
using System.Linq;
using System.Text;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

public class SongRule{
 public string owner,songId,title,artist,album,song,work;
 public bool avoid;
 public bool Same(SongRule r){
  return owner==r.owner&&Key(song)==Key(r.song)&&Key(work)==Key(r.work);
 }
 static string Key(string s){return String.Concat((s??"").Normalize(NormalizationForm.FormKC).ToLowerInvariant().Where(c=>!Char.IsWhiteSpace(c)&&!"《》「」".Contains(c)));}
 public bool Valid(){
  return !String.IsNullOrWhiteSpace(owner)&&owner.Length<=128&&!String.IsNullOrWhiteSpace(song)&&!String.IsNullOrWhiteSpace(artist)&&
   !String.IsNullOrWhiteSpace(title)&&System.Text.RegularExpressions.Regex.IsMatch(songId??"",@"^[1-9][0-9]{0,14}$")&&
   new[]{title,artist,album,song,work}.All(s=>s!=null&&s.Length<=140&&!s.Any(Char.IsControl));
 }
}
partial class Fish{
 static List<SongRule> ChangeRules(List<SongRule> old,SongRule r,string action){
  if(r==null||!r.Valid())throw new Exception("录音信息不完整。");
  var next=old.Where(x=>!(x.Same(r)&&(action=="clear"||x.songId==r.songId||(!x.avoid&&!r.avoid)))).ToList();
  if(action=="set")next.Insert(0,r);
  if(next.Count>500||next.Count(x=>x.owner==r.owner)>100)throw new Exception("版本偏好已满，请先删除不需要的记录。");
  return next;
 }
 static void StoreRules(Vault v,Notebook b,List<SongRule> next){
  var prev=b.songPrefs;b.songPrefs=next;
  try{v.Save(b);}catch{b.songPrefs=prev;throw;}
 }
 void SyncRules(string key,bool ok){
  if(proc==null||currentBook==null)return;
  try{
   var bytes=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="song_sync",key=key,ok=ok,items=currentBook.songPrefs})+"\n");
   proc.StandardInput.BaseStream.Write(bytes,0,bytes.Length);proc.StandardInput.BaseStream.Flush();
  }catch{Log("版本偏好同步失败，重启助手后重新载入。","注意");}
 }
 void EditSongRule(RuntimeEvent e){
  bool saved=false;
  try{
   if(mode=="live"&&!requestedStop&&currentBook!=null&&e.rule!=null&&e.rule.owner!="*"&&(e.action=="set"||e.action=="clear")){
    StoreRules(currentVault,currentBook,ChangeRules(currentBook.songPrefs,e.rule,e.action));saved=true;
    Log("个人版本偏好已更新 · 《"+e.rule.song+"》","点歌");
   }
  }catch(Exception ex){Log("版本偏好未保存 · "+ex.Message,"注意");}
  SyncRules(e.key,saved);
 }
 void RuleManager(){RenderRuleManager(null);}
 void RenderRuleManager(Notebook sample){
  if(sample==null&&(!HasChannel()||TextOf("Server")=="")){MessageBox.Show(this,"请先填写服务器和频道。");return;}
  bool activeBook=proc!=null&&(mode=="live"||mode=="dry");
  var vault=activeBook?currentVault:GetVault();
  var book=sample??(activeBook?currentBook:vault.Read());
  var panel=new DockPanel{Margin=new Thickness(22)};
  var win=new Window{Title="大肥鱼 · 版本偏好",Owner=this,Width=780,Height=540,MinWidth=590,MinHeight=380,WindowStartupLocation=WindowStartupLocation.CenterOwner,Content=panel,Background=ColorOf(dark?"#101723":"#F2F6FC")};
  foreach(string k in new[]{"Base","Card","Ink","Sub","Muted","Edge","Tint","Blue","Soft"})win.Resources[k]=root.Resources[k];
  var top=new StackPanel();DockPanel.SetDock(top,Dock.Top);panel.Children.Add(top);
  top.Children.Add(Line("版本偏好   /   频道 "+Id(),"Ink",21,true));
  top.Children.Add(Line("个人偏好优先于频道默认。排除记录只对本人有效。选择一条个人首选，可设为频道默认。","Sub",13));
  top.Children.Add(Line("搜索歌名、歌手、成员或录音编号","Sub",12));
  var filter=new TextBox{Margin=new Thickness(0,14,0,12),ToolTip="搜索歌名、歌手、成员或录音编号",MinHeight=32};
  top.Children.Add(filter);
  var buttons=new StackPanel{Orientation=Orientation.Horizontal,HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,14,0,0)};
  DockPanel.SetDock(buttons,Dock.Bottom);panel.Children.Add(buttons);
  var list=new ListBox{Background=Brushes.Transparent,BorderThickness=new Thickness(0)};
  ScrollViewer.SetHorizontalScrollBarVisibility(list,ScrollBarVisibility.Disabled);panel.Children.Add(list);
  Action load=()=>{
   list.Items.Clear();
   foreach(var r in book.songPrefs){
    var member=book.members.FirstOrDefault(x=>x.uid==r.owner);
    var who=r.owner=="*"?"频道默认":(member!=null?member.name:"成员 · "+r.owner.Substring(0,Math.Min(6,r.owner.Length)))+(r.avoid?"  /  排除":"  /  首选");
    var title=who+"   ·   "+r.song+"   →   "+r.artist+"《"+r.title+"》";
    var detail=String.Join("   ·   ",new[]{r.work,r.album,"#"+r.songId}.Where(x=>!String.IsNullOrEmpty(x)));
    if((title+detail).IndexOf(filter.Text,StringComparison.OrdinalIgnoreCase)<0)continue;
    var row=new StackPanel{Margin=new Thickness(6)};row.Children.Add(Line(title,"Ink",14,true));row.Children.Add(Line(detail,"Sub",12));
    list.Items.Add(new ListBoxItem{Content=row,Tag=r,HorizontalContentAlignment=HorizontalAlignment.Stretch});
   }
   if(list.Items.Count==0)list.Items.Add(Line("暂无匹配记录。点歌后可以说“以后这首歌都放这个版本”。","Sub",14));
  };
  Action<string,Action> add=(label,click)=>{
   var button=new Button{Content=label,Margin=new Thickness(5,0,0,0),Padding=new Thickness(14,5,14,5)};
   button.Click+=(s,e)=>{try{click();}catch(Exception ex){MessageBox.Show(win,ex.Message);}};buttons.Children.Add(button);
  };
  Action<bool> apply=share=>{
   var item=list.SelectedItem as ListBoxItem;
   var r=item==null?null:item.Tag as SongRule;
   if(r==null||!book.songPrefs.Contains(r)){load();return;}
   if(share&&(r.avoid||r.owner=="*")){MessageBox.Show(win,"请选择个人首选记录。");return;}
   if(MessageBox.Show(win,share?"设为本频道《"+r.song+"》的默认录音？":"删除这条版本偏好？","确认",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
   if(activeBook&&(book!=currentBook||proc==null))throw new Exception("连接已变化，请重新打开版本偏好。");
   var next=share?ChangeRules(book.songPrefs,new SongRule{owner="*",songId=r.songId,title=r.title,artist=r.artist,album=r.album,song=r.song,work=r.work},"set"):book.songPrefs.Where(x=>x!=r).ToList();
   StoreRules(vault,book,next);if(activeBook)SyncRules("",true);load();
  };
  add("刷新",load);add("设为频道默认",()=>apply(true));add("删除记录",()=>apply(false));add("关闭",()=>win.Close());
  filter.TextChanged+=(s,e)=>load();load();
  if(sample!=null){
   panel.Measure(new Size(760,500));panel.Arrange(new Rect(0,0,760,500));panel.UpdateLayout();
   if(list.Items.Count!=1||!(list.Items[0] is ListBoxItem))throw new Exception("版本偏好界面自检失败");
   return;
  }
  win.ShowDialog();
 }
}
