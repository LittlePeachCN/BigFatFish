using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;

public class SpeechAccount {
 public string key="",voice="",model="",workspace="",region="cn-beijing";
}
public class VoiceProfile {
 public string id="",name="",provider="qwen",model="",voice="";
 public override string ToString(){return name+"  ·  "+(provider=="qwen"?"千问":"火山");}
}
public class VoiceOption {
 public string Id,Label;
 public override string ToString(){return Label;}
}
public class SpeechSettings {
 public int schema=0;
 public string provider="ds"; // assistant voice selection: ds or a stable profile ID
 public SpeechAccount qwen=new SpeechAccount{model="qwen-audio-3.0-tts-plus"};
 public SpeechAccount volc=new SpeechAccount{model="seed-icl-2.0"};
 public List<VoiceProfile> profiles=new List<VoiceProfile>();
 public void Normalize(){
  if(qwen==null)qwen=new SpeechAccount();
  if(volc==null)volc=new SpeechAccount();
  if(profiles==null)profiles=new List<VoiceProfile>();
  if(schema==0){
   foreach(var p in new[]{"qwen","volc"}){
    var account=p=="qwen"?qwen:volc;
    if(!String.IsNullOrWhiteSpace(account.voice)&&!profiles.Any(x=>x!=null&&x.id==p))
     profiles.Add(new VoiceProfile{id=p,name=p=="qwen"?"千问原有音色":"火山原有音色",provider=p,model=account.model,voice=account.voice});
   }
   schema=1;
  }
  // Old provider IDs remain valid profile references, even after upgrading.
  qwen.voice="";qwen.model="";volc.voice="";volc.model="";
  var seen=new HashSet<string>(StringComparer.Ordinal);
  profiles=profiles.Where(x=>x!=null&&!String.IsNullOrEmpty(x.id)&&x.id!="ds"&&x.id!="default"&&x.id!="stella"&&x.id!="tide"&&(x.provider=="qwen"||x.provider=="volc")&&seen.Add(x.id)).ToList();
  if(String.IsNullOrEmpty(provider))provider="ds";
 }
 public List<VoiceOption> Options(bool reader,string missing=null){
  var items=new List<VoiceOption>();
  if(reader)items.Add(new VoiceOption{Id="default",Label="跟随大肥鱼问答"});
  else items.Add(new VoiceOption{Id="ds",Label="DeepSeek · 原设置"});
  items.Add(new VoiceOption{Id="stella",Label="DeepSeek · Stella 女声"});
  items.Add(new VoiceOption{Id="tide",Label="DeepSeek · Tide 男声"});
  items.AddRange(profiles.Select(p=>new VoiceOption{Id=p.id,Label=p.ToString()}));
  if(!String.IsNullOrEmpty(missing)&&!items.Any(x=>x.Id==missing))
   items.Add(new VoiceOption{Id=missing,Label="未配置 / 已删除 · 回退 DeepSeek"});
  return items;
 }
 public string Label(string id,bool reader){
  var item=Options(reader,id).FirstOrDefault(x=>x.Id==id);return item!=null?item.Label:(reader?"跟随大肥鱼问答":"DeepSeek · 原设置");
 }
}
partial class Fish {
 SpeechSettings tts=new SpeechSettings();
 string TtsPath(){return Path.Combine(Path.GetDirectoryName(profile),"tts-settings.bin");}
 void LoadTts(){
  try{
   if(!File.Exists(TtsPath()))return;
   var bytes=ProtectedData.Unprotect(File.ReadAllBytes(TtsPath()),null,DataProtectionScope.CurrentUser);
   var value=json.Deserialize<SpeechSettings>(Encoding.UTF8.GetString(bytes));
   if(value!=null){value.Normalize();tts=value;}
  }catch{Log("无法读取语音配置，本次使用 DeepSeek。","注意");}
 }
 void StoreTts(SpeechSettings value){
  value.Normalize();
  string path=TtsPath(),tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
  Directory.CreateDirectory(Path.GetDirectoryName(path));
  try{
   File.WriteAllBytes(tmp,ProtectedData.Protect(Encoding.UTF8.GetBytes(json.Serialize(value)),null,DataProtectionScope.CurrentUser));
   if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
  }finally{if(File.Exists(tmp))File.Delete(tmp);}
  tts=value;
 }
 bool ApplyTts(SpeechSettings value,TextBlock hint){
  try{StoreTts(value);}catch{hint.Text="加密保存失败，原有设置未更改。";return false;}
  if(ReaderRunning())try{
   var data=Encoding.UTF8.GetBytes(json.Serialize(new {v=1,type="tts_settings",settings=tts})+"\n");
   var stream=proc.StandardInput.BaseStream;stream.Write(data,0,data.Length);stream.Flush();
  }catch{hint.Text="已保存，运行中同步失败，请重启助手。";return true;}
  hint.Text="已保存，下次合成生效。可在语音代读中绑定音色。";
  return true;
 }
 void OpenTts(){
  tts.Normalize();
  var g=Editor("TtsSettings.xaml");
  var win=new Window{Owner=this,Title="大肥鱼 · 语音合成",Content=new Viewbox{Child=g},Width=Math.Min(984,SystemParameters.WorkArea.Width-10),Height=Math.Min(740,SystemParameters.WorkArea.Height-10),WindowStartupLocation=WindowStartupLocation.CenterOwner};
  Func<string,TextBox> box=n=>(TextBox)g.FindName(n);
  Func<string,ComboBox> combo=n=>(ComboBox)g.FindName(n);
  Func<string,Button> btn=n=>(Button)g.FindName(n);
  var hint=(TextBlock)g.FindName("Hint");
  var qKey=(PasswordBox)g.FindName("QKey");var vKey=(PasswordBox)g.FindName("VKey");
  var providers=new[]{"qwen","volc"};
  var regions=new[]{"cn-beijing","ap-southeast-1","eu-central-1"};
  var qmodels=new[]{"qwen-audio-3.0-tts-plus","qwen-audio-3.1-tts-plus","qwen-audio-3.1-tts-flash"};
  var vmodels=new[]{"seed-icl-2.0","seed-tts-2.0","doubao-seed-tts-3.0"};
  var assistant=combo("Service");var profiles=combo("Profiles");
  var provider=combo("ProfileProvider");var model=combo("Model");
  var name=box("VoiceName");var voice=box("VoiceId");
  combo("Region").SelectedIndex=Math.Max(0,Array.IndexOf(regions,tts.qwen.region));
  box("Workspace").Text=tts.qwen.workspace??"";
  qKey.Password=tts.qwen.key??"";vKey.Password=tts.volc.key??"";
  ((TextBlock)g.FindName("Backup")).Text="备用 · "+(On("Tide")?"Tide":"Stella");
  bool showing=false;
  string editingId="";
  Func<string> newId=()=>"voice-"+Guid.NewGuid().ToString("N");
  Action pickModels=()=>{
   model.ItemsSource=provider.SelectedIndex==1?vmodels:qmodels;
   model.IsEditable=provider.SelectedIndex!=1;
   model.SelectedIndex=0;
  };
  provider.SelectionChanged+=(o,e)=>{if(!showing)pickModels();};
  Action<VoiceProfile> show=p=>{
   showing=true;
   editingId=p==null?newId():p.id;
   name.Text=p==null?"":p.name??"";
   voice.Text=p==null?"":p.voice??"";
   provider.SelectedIndex=p!=null&&p.provider=="volc"?1:0;
   pickModels();
   if(p!=null){
    if(provider.SelectedIndex==1)model.SelectedIndex=Array.IndexOf(vmodels,p.model);
    else model.Text=p.model??qmodels[0];
   }
   btn("Delete").IsEnabled=p!=null;
   showing=false;
  };
  Action<string,string> reload=(selected,answer)=>{
   showing=true;
   assistant.ItemsSource=tts.Options(false,answer);
   assistant.SelectedItem=((List<VoiceOption>)assistant.ItemsSource).FirstOrDefault(x=>x.Id==answer);
   if(assistant.SelectedIndex<0)assistant.SelectedIndex=0;
   profiles.ItemsSource=tts.profiles.ToArray();
   profiles.SelectedItem=tts.profiles.FirstOrDefault(x=>x.id==selected);
   show(profiles.SelectedItem as VoiceProfile);
  };
  profiles.SelectionChanged+=(o,e)=>{if(!showing)show(profiles.SelectedItem as VoiceProfile);};
  reload(null,tts.provider);
  btn("New").Click+=(o,e)=>{profiles.SelectedIndex=-1;show(null);name.Focus();hint.Text="创建新档案，完成后保存。";};
  Func<SpeechSettings> readAccounts=()=>new SpeechSettings{
   schema=1,provider=((VoiceOption)assistant.SelectedItem).Id,
   qwen=new SpeechAccount{key=qKey.Password.Trim(),workspace=box("Workspace").Text.Trim(),region=regions[combo("Region").SelectedIndex]},
   volc=new SpeechAccount{key=vKey.Password.Trim()},
   profiles=tts.profiles.ToList()
  };
  Func<SpeechSettings,bool> readProfile=value=>{
   var n=name.Text.Trim();var v=voice.Text.Trim();var m=(model.Text??"").Trim();
   if(n==""&&v==""&&profiles.SelectedItem==null)return false; // account-only save
   if(n==""||!Regex.IsMatch(n,@"^[^\p{C}]{1,48}$")||!Regex.IsMatch(v,@"^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,255}$")||
     !Regex.IsMatch(m,@"^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,255}$")||(provider.SelectedIndex==1&&!vmodels.Contains(m)))
    throw new Exception("请填写档案名称、匹配的模型和有效音色 ID。");
   if(value.profiles.Any(x=>x.id!=editingId&&String.Equals(x.name,n,StringComparison.OrdinalIgnoreCase)))throw new Exception("档案名称已存在，请使用其他名称。");
   var item=new VoiceProfile{id=editingId,name=n,provider=providers[provider.SelectedIndex],model=m,voice=v};
   int ix=value.profiles.FindIndex(x=>x.id==editingId);
   if(ix>=0)value.profiles[ix]=item;else {if(value.profiles.Count>=100)throw new Exception("最多保存 100 个音色档案。");value.profiles.Add(item);}
   return true;
  };
  btn("Apply").Click+=(o,e)=>{
   try{var value=readAccounts();var selected=readProfile(value)?editingId:null;
    if(ApplyTts(value,hint))reload(selected,value.provider);
   }catch(Exception ex){hint.Text=ex.Message;}
  };
  btn("Delete").Click+=(o,e)=>{
   var selected=profiles.SelectedItem as VoiceProfile;if(selected==null)return;
   if(MessageBox.Show(win,"删除后，仍绑定此档案的用户会使用备用 DeepSeek。确定删除？","删除音色档案",MessageBoxButton.YesNo)!=MessageBoxResult.Yes)return;
   var value=readAccounts();value.profiles.RemoveAll(x=>x.id==selected.id);
   if(value.provider==selected.id)value.provider="ds";
   if(ApplyTts(value,hint))reload(null,value.provider);
  };
  Process trial=null;
  win.Closed+=(o,e)=>{try{if(trial!=null&&!trial.HasExited)trial.Kill();}catch{}};
  foreach(string button in new[]{"Try","TryAssistant"})btn(button).Click+=async (o,e)=>{
   SpeechSettings value;string auditionVoice;
   try{
    value=readAccounts();
    if(button=="Try"){
     if(!readProfile(value)){hint.Text="请先选择或填写一个音色档案。";return;}
     auditionVoice=editingId;
    }else auditionVoice="default";
   }catch(Exception ex){hint.Text=ex.Message;return;}
   btn("Try").IsEnabled=btn("TryAssistant").IsEnabled=false;hint.Text="正在合成试听语音…";
   try{
    var info=new ProcessStartInfo(NodeExe(),"main.mjs audition --ipc"){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8};
    var input=Encoding.UTF8.GetBytes(json.Serialize(new {key=P("Key").Password.Trim(),tts=value,voice=On("Tide")?"tide":"stella",auditionVoice=auditionVoice})+"\n");
    using(var p=Process.Start(info)){
     trial=p;p.BeginErrorReadLine();
     var stream=p.StandardInput.BaseStream;stream.Write(input,0,input.Length);p.StandardInput.Close();
     string line,reason="";bool played=false;
     using(var timer=new System.Threading.Timer(_=>{try{if(!p.HasExited)p.Kill();}catch{}},null,55000,System.Threading.Timeout.Infinite)){
      while((line=await p.StandardOutput.ReadLineAsync())!=null){
       if(!win.IsVisible)return;
       var item=json.Deserialize<RuntimeEvent>(line);
       if(item.type=="log"&&item.label=="注意"&&item.message!=null&&item.message.Contains("TTS"))reason=item.message;
       if(item.type=="audio"){LocalAudio(item.state,item.data,true);if(item.state=="end")played=player!=null;}
      }
     }
     var label=value.Label(auditionVoice=="default"?value.provider:auditionVoice,false);
     hint.Text=played?(reason==""?"本机试听 · "+label:reason+"（当前为备用音色）"):reason+" 试听失败，请检查密钥、地域及音色。";
    }
   }catch{hint.Text="试听异常，请检查运行组件及配置。";}
   finally{trial=null;btn("Try").IsEnabled=btn("TryAssistant").IsEnabled=true;}
  };
  btn("Done").Click+=(o,e)=>win.Close();
  if(check){
   // Validate legacy migration, a round trip and two draft profiles without touching user data.
   var legacy=new SpeechSettings{provider="qwen",qwen=new SpeechAccount{key="mock",model=qmodels[0],voice="demo"}};
   legacy.Normalize();legacy.Normalize();
   if(legacy.profiles.Count!=1||legacy.profiles[0].id!="qwen"||legacy.qwen.voice!=""||legacy.provider!="qwen")throw new Exception("音色迁移自检失败");
   name.Text="成员甲";voice.Text="voice-a";provider.SelectedIndex=0;
   var a=readAccounts();if(!readProfile(a)||a.provider!="ds")throw new Exception("音色档案自检失败");
   var copy=json.Deserialize<SpeechSettings>(json.Serialize(a));
   if(copy.profiles.Count!=a.profiles.Count||copy.profiles.Last().voice!="voice-a")throw new Exception("音色档案序列化失败");
   show(null);name.Text="成员乙";voice.Text="voice-b";provider.SelectedIndex=0;
   var b=readAccounts();b.profiles=a.profiles.ToList();readProfile(b);
   if(b.profiles.Count!=a.profiles.Count+1||b.profiles.Last().provider!="qwen"||b.profiles.Last().id==a.profiles.Last().id||b.profiles.Last().voice!="voice-b"||b.provider!="ds")throw new Exception("同账户多音色档案自检失败");
   show(null);name.Text="成员丙";voice.Text="voice-c";provider.SelectedIndex=1;
   var c=readAccounts();c.profiles=b.profiles.ToList();readProfile(c);
   if(c.profiles.Count!=b.profiles.Count+1||c.profiles.Last().provider!="volc"||c.provider!="ds")throw new Exception("多平台档案自检失败");
   return;
  }
  win.ShowDialog();
 }
}
