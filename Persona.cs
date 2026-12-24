using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using System.Windows.Markup;

public class Card{
 public string name="",prompt="";
 public int[] levels=new int[]{60,30,10,45,45,80,5,5,20,0};
 public override string ToString(){return name;}
}
public class Notebook{ public ReadOptions reader=new ReadOptions(); public List<SongRule> songPrefs=new List<SongRule>(); public List<Member> members=new List<Member>();
 public bool enabled=false;
 public List<string> notes=new List<string>();
 public List<Card> cards=new List<Card>();
 public int current=0;
 public static Notebook Default(){
  var b=new Notebook();
  b.cards.Add(new Card{name="默认助手",prompt="自然直接，先说结论，再给必要的解释。"});
  b.cards.Add(new Card{name="高冷少女",prompt="沉静克制，短句，偶尔一针见血地吐槽。",levels=new[]{35,45,45,20,35,90,45,10,15,0}});
  b.cards.Add(new Card{name="温柔少女",prompt="语气轻柔，亲近自然，有独立观点。先倾听，偶尔用含蓄的玩笑回应，不刻意卖萌。",levels=new[]{85,40,10,45,80,85,40,10,45,0}});
  b.cards.Add(new Card{name="傲娇少女",prompt="嘴硬但关心人，偶尔逞强，遇到正事认真回答。",levels=new[]{60,65,60,50,60,80,75,20,30,0}});
  b.cards.Add(new Card{name="赛博损友",prompt="像一起开黑的老朋友，喜欢接梗，调侃游戏局势，不攻击个人。",levels=new[]{50,85,75,75,85,80,15,70,25,0}});
  b.cards.Add(new Card{name="抽象网友",prompt="轻松跳脱，善用反差和网络梗。需要准确解答时收敛玩笑。",levels=new[]{40,90,60,80,65,80,25,90,25,0}});
  b.cards.Add(new Card{name="毒舌吐槽役",prompt="机智犀利，有主见，指出问题后给出实际办法。",levels=new[]{25,75,90,70,55,95,15,35,25,0}});
  return b;
 }
 public static bool Safe(string s){
  return !string.IsNullOrWhiteSpace(s)&&s.Length<=140&&!Regex.IsMatch(s,@"[\p{C}]|密码|口令|验证码|密钥|私钥|身份证|银行卡|住址|家庭地址|手机号|电话号|api\s*key|token|sk-[\w-]{8,}|[\w.+-]+@[\w.-]+|\d(?:[ -]*\d){7}",RegexOptions.IgnoreCase);
 }
}
class Vault{
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl,CharSet=CharSet.Unicode,ExactSpelling=true)]static extern int sqlite3_open16(string file,out IntPtr db);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern int sqlite3_close(IntPtr db);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern int sqlite3_exec(IntPtr db,string sql,IntPtr cb,IntPtr state,IntPtr err);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern int sqlite3_prepare_v2(IntPtr db,string sql,int len,out IntPtr stmt,IntPtr tail);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern int sqlite3_step(IntPtr stmt);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern IntPtr sqlite3_column_text16(IntPtr stmt,int col);
 [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]static extern int sqlite3_finalize(IntPtr stmt);
 readonly string file,id;
 readonly byte[] salt;
 readonly JavaScriptSerializer js=new JavaScriptSerializer();
 public Vault(string folder,string scope){
  file=Path.Combine(folder,"memory.db");
  using(var hash=SHA256.Create())salt=hash.ComputeHash(Encoding.UTF8.GetBytes(scope));
  id=BitConverter.ToString(salt).Replace("-","");
 }
 static void Check(int n){if(n!=0)throw new IOException("记忆数据库操作失败，错误码 "+n);}
 Notebook Access(Notebook value){
  if(value==null&&!File.Exists(file))return Notebook.Default();
  Directory.CreateDirectory(Path.GetDirectoryName(file));
  IntPtr db=IntPtr.Zero,st=IntPtr.Zero;
  try{
   Check(sqlite3_open16(file,out db));
   Check(sqlite3_exec(db,"CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, data TEXT NOT NULL)",IntPtr.Zero,IntPtr.Zero,IntPtr.Zero));
   if(value!=null){
    var data=ProtectedData.Protect(Encoding.UTF8.GetBytes(js.Serialize(value)),salt,DataProtectionScope.CurrentUser);
    Check(sqlite3_exec(db,"INSERT OR REPLACE INTO profiles VALUES('"+id+"','"+Convert.ToBase64String(data)+"')",IntPtr.Zero,IntPtr.Zero,IntPtr.Zero));
    return value;
   }
   Check(sqlite3_prepare_v2(db,"SELECT data FROM profiles WHERE id='"+id+"'",-1,out st,IntPtr.Zero));
   int rc=sqlite3_step(st);
   if(rc==101)return Notebook.Default();
   if(rc!=100)Check(rc);
   string raw=Marshal.PtrToStringUni(sqlite3_column_text16(st,0));
   return js.Deserialize<Notebook>(Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(raw),salt,DataProtectionScope.CurrentUser)));
  }finally{if(st!=IntPtr.Zero)sqlite3_finalize(st);if(db!=IntPtr.Zero)sqlite3_close(db);}
 }
 public Notebook Read(){return Access(null);}
 public void Save(Notebook book){Access(book);}
}
partial class Fish{
 Vault currentVault;
 Notebook currentBook;
 Vault GetVault(){
  var scope=HasChannel()&&TextOf("Server")!=""?TextOf("Server").ToLowerInvariant()+"\n"+ulong.Parse(Id()):"standalone";
  return new Vault(Path.GetDirectoryName(profile),scope);
 }
 void AddNote(string key,string text){
  if(key==null||text==null||!Regex.IsMatch(key,"^[0-9a-f-]{36}$"))return;
  bool ok=false;
  try{
   if(mode=="live"&&!requestedStop&&currentBook!=null&&currentBook.enabled&&currentBook.notes.Count<200){

    if(Notebook.Safe(text)&&!currentBook.notes.Contains(text)){
     currentBook.notes.Add(text);
     try{currentVault.Save(currentBook);ok=true;}catch{currentBook.notes.RemoveAt(currentBook.notes.Count-1);throw;}
    }
   }
  }catch{Log("长期记忆写入失败，请检查存储。","注意");}
  try{var bytes=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="note_ack",id=key,ok=ok})+"\n");proc.StandardInput.BaseStream.Write(bytes,0,bytes.Length);proc.StandardInput.BaseStream.Flush();}catch{}
 }
}
partial class Fish{
 void Profiles(bool testing){
  var testDir=Path.Combine(Path.GetTempPath(),"fish-"+Guid.NewGuid().ToString("N"));
  var vault=testing?new Vault(testDir,"check"):GetVault();
  var b=vault.Read();
  Grid g=Editor("Persona.xaml");
  var win=new Window{Owner=this,Title="大肥鱼  ·  人格与记忆",Content=new Viewbox{Child=g},Width=Math.Min(880,SystemParameters.WorkArea.Width-10),Height=Math.Min(686,SystemParameters.WorkArea.Height-10),WindowStartupLocation=WindowStartupLocation.CenterOwner,Background=ColorOf(dark?"#101723":"#F2F6FC")};
  Func<string,TextBox> box=n=>(TextBox)g.FindName(n);
  Action<string,Action> click=(n,a)=>((Button)g.FindName(n)).Click+=(o,e)=>{try{a();}catch(Exception ex){if(testing)throw;MessageBox.Show(win,ex.Message,"大肥鱼");}};
  var page=(Grid)g.FindName("NotePage");
  Action<bool> pageTo=notes=>{
   page.Visibility=notes?Visibility.Visible:Visibility.Collapsed;
   ((Grid)g.FindName("CardPage")).Visibility=notes?Visibility.Collapsed:Visibility.Visible;
   foreach(string n in new[]{"Cards","Notes"}){
    var btn=(Button)g.FindName(n);bool on=notes==(n=="Notes");
    btn.Background=ColorOf(on?"#3268E5":dark?"#243D68":"#E4EBF8");btn.Foreground=ColorOf(on?"#FFFFFF":dark?"#B7CFFF":"#425E88");
   }
  };
  click("Cards",()=>pageTo(false));click("Notes",()=>pageTo(true));pageTo(false);
  bool configured=HasChannel()&&TextOf("Server")!="";
  ((TextBlock)g.FindName("Scope")).Text=configured?TextOf("Server")+"   /   频道 "+Id():"本机测试配置 · 正式使用请先选择频道";
  var combo=(ComboBox)g.FindName("PickCard");
  var ranges=(StackPanel)g.FindName("Ranges");
  var sliders=new List<Slider>();
  foreach(string label in new[]{"温柔程度","幽默程度","吐槽力度","情感表达","亲近程度","独立见解","动漫语气","网络梗","回答长度","粗口程度"}){
   var row=new DockPanel{Height=39};
   var v=new TextBlock{Width=34,TextAlignment=TextAlignment.Right,Foreground=ColorOf(dark?"#B7CFFF":"#2357C1")};
   DockPanel.SetDock(v,Dock.Right);row.Children.Add(v);
   row.Children.Add(new TextBlock{Text=label,Width=80,FontSize=14});
   var slider=new Slider{Maximum=100,IsSnapToTickEnabled=true,TickFrequency=1,VerticalAlignment=VerticalAlignment.Center};
   slider.ValueChanged+=(s,e)=>v.Text=((int)slider.Value).ToString();
   sliders.Add(slider);row.Children.Add(slider);ranges.Children.Add(row);
  }
  int index=-1;
  Action capture=()=>{
   if(index<0)return;
   var c=b.cards[index];c.name=box("CardName").Text.Trim();c.prompt=box("Prompt").Text.Trim();c.levels=sliders.Select(x=>(int)x.Value).ToArray();
  };
  Action<int> load=i=>{
   index=i;var c=b.cards[i];box("CardName").Text=c.name;box("Prompt").Text=c.prompt;
   for(int j=0;j<10;j++){sliders[j].Value=c.levels[j];((TextBlock)((DockPanel)ranges.Children[j]).Children[0]).Text=c.levels[j].ToString();}
  };
  combo.SelectionChanged+=(s,e)=>{if(combo.SelectedIndex<0)return;capture();load(combo.SelectedIndex);};
  Action<int> refresh=i=>{index=-1;combo.Items.Clear();foreach(var c in b.cards)combo.Items.Add(c.name);combo.SelectedIndex=i;};
  refresh(b.current);
  click("New",()=>{capture();var c=b.cards[index];b.cards.Add(new Card{name="自定义 "+(b.cards.Count-6),prompt=c.prompt,levels=c.levels.ToArray()});refresh(b.cards.Count-1);});
  click("Remove",()=>{if(index<7)throw new Exception("内置人格可还原，不能删除。");b.cards.RemoveAt(index);refresh(0);});
  click("Restore",()=>{if(index>=7)throw new Exception("仅内置人格可以还原。");b.cards[index]=Notebook.Default().cards[index];refresh(index);});
  click("Export",()=>{capture();var f=new SaveFileDialog{Filter="人格卡 (*.json)|*.json",FileName="Fish-Persona.json"};if(f.ShowDialog(win)==true)File.WriteAllText(f.FileName,json.Serialize(b.cards[index]),new UTF8Encoding(false));});
  click("Import",()=>{
   var f=new OpenFileDialog{Filter="人格卡 (*.json)|*.json"};if(f.ShowDialog(win)!=true)return;
   if(new FileInfo(f.FileName).Length>262144)throw new Exception("角色卡超过 256 KB。");
   var d=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(f.FileName));
   if(d.ContainsKey("data")&&d["data"] is Dictionary<string,object>)d=(Dictionary<string,object>)d["data"];
   var card=new Card();
   if(d.ContainsKey("name"))card.name=Convert.ToString(d["name"]);
   card.prompt=string.Join("\n",new[]{"prompt","description","personality","scenario","mes_example"}.Where(k=>d.ContainsKey(k)).Select(k=>Convert.ToString(d[k])));
   if(d.ContainsKey("levels"))card.levels=json.ConvertToType<int[]>(d["levels"]);
   if(string.IsNullOrWhiteSpace(card.name)||card.name.Length>30||card.levels==null||card.levels.Length!=10||card.levels.Any(v=>v<0||v>100))throw new Exception("请检查人格名称和参数格式。");
   if(card.prompt.Length>1600){if(MessageBox.Show(win,"设定超过 1600 字，仅保留前 1600 字？","导入",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;card.prompt=card.prompt.Substring(0,1600);}
   capture();b.cards.Add(card);refresh(b.cards.Count-1);
  });
  var enabled=(CheckBox)g.FindName("Enabled");enabled.IsChecked=b.enabled;
  var list=(ListBox)g.FindName("Entries");
  Action show=()=>{
   list.ItemsSource=b.notes.Where(x=>x.IndexOf(box("Find").Text.Trim(),StringComparison.OrdinalIgnoreCase)>=0).Reverse().ToArray();
   ((TextBlock)g.FindName("Amount")).Text=b.notes.Count+" / 200 条";
  };
  box("Find").TextChanged+=(s,e)=>show();
  list.SelectionChanged+=(s,e)=>{if(list.SelectedItem!=null)box("Entry").Text=(string)list.SelectedItem;};
  show();
  Action<int> edit=op=>{
   string t=box("Entry").Text.Trim();int i=b.notes.IndexOf((string)list.SelectedItem);
   if(op!=0&&i<0)throw new Exception("请先选中一条记忆。");
   if(op!=2&&(!Notebook.Safe(t)||b.notes.Contains(t)))throw new Exception("请输入一条新的非敏感记录，不超过 140 字。");
   if(op==0){if(b.notes.Count>=200)throw new Exception("已达到上限。");b.notes.Add(t);}
   else if(op==1)b.notes[i]=t;else b.notes.RemoveAt(i);
   box("Entry").Clear();box("Find").Clear();show();
  };
  click("Add",()=>edit(0));click("Update",()=>edit(1));click("Delete",()=>edit(2));
  click("Clear",()=>{if(MessageBox.Show(win,"确定清空本频道的全部长期记忆？保存后生效。","大肥鱼",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)==MessageBoxResult.Yes){b.notes.Clear();box("Entry").Clear();show();}});
  click("Cancel",()=>win.Close());
  click("Apply",()=>{
   capture();if(b.cards.Any(c=>string.IsNullOrWhiteSpace(c.name)))throw new Exception("每张人格卡都需要名称。");
   b.current=index;b.enabled=enabled.IsChecked==true;
   vault.Save(b);win.Close();Log("人格 · "+b.cards[index].name+" · 长期记忆"+(b.enabled?"已开启":"已关闭"),"系统");
  });
  if(testing){
   Action<string> snap=filename=>{
    g.Measure(new Size(854,630));g.Arrange(new Rect(0,0,854,630));g.UpdateLayout();
    var bmp=new System.Windows.Media.Imaging.RenderTargetBitmap(854,630,96,96,PixelFormats.Pbgra32);
    bmp.Render(g);var png=new System.Windows.Media.Imaging.PngBitmapEncoder();png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bmp));
    using(var file=File.Create(filename))png.Save(file);
   };
   combo.SelectedIndex=2;capture();snap("PersonaPreview.png");b.current=index;pageTo(true);box("Entry").Text="测试记忆";edit(0);b.enabled=true;enabled.IsChecked=true;snap("NotesPreview.png");
   var testRule=new SongRule{owner="test",song="检验偏好",title="录音",artist="艺人",album="",work="",songId="123"};
   b.songPrefs=ChangeRules(b.songPrefs,testRule,"set");vault.Save(b);RenderRuleManager(vault.Read());
   if(vault.Read().songPrefs.Single().songId!="123"||new Vault(testDir,"other").Read().songPrefs.Count!=0||ChangeRules(b.songPrefs,testRule,"clear").Count!=0)throw new Exception("版本偏好自检失败");
   if(new Vault(testDir,"other").Read().notes.Count!=0||Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(testDir,"memory.db"))).Contains("测试记忆"))throw new Exception("频道隔离或加密自检失败");
   var result=vault.Read();if(!result.enabled||result.notes.Single()!="测试记忆"||result.current!=2||result.cards[2].levels[0]!=85)throw new Exception("记忆自检失败");
   return;
  }
  win.ShowDialog();
 }
}

