using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Collections.Generic;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Web.Script.Serialization;

partial class Fish {
 void Diagnose(){
  B("Diagnose").IsEnabled=false;B("Report").IsEnabled=false;
  ShowPanel("ChecksEmpty",true);TextAt("ChecksEmpty","正在检查本机组件与连接…");
  N<StackPanel>("ChecksList").Children.Clear();
  var net=On("Network");
  var vault=GetVault();
  var local=new Dictionary<string,string>{
   {"TeamSpeak",connected?"已加入频道":HasChannel()&&TextOf("Server")!=""?"已配置，未确认连接":"未配置频道"},
   {"DeepSeek 密钥",P("Key").Password.Length>0?"已填写，未验证鉴权":"未填写"},
   {"频道授权",On("Consent")?"已确认":"未确认"}
  };
  ThreadPool.QueueUserWorkItem(_=>{
   try{
    if(!File.Exists(Path.Combine(Path.GetDirectoryName(profile),"memory.db")))local["频道数据库"]="尚未建立";
    else{vault.Read();local["频道数据库"]="读取正常";}
   }catch{local["频道数据库"]="读取失败";}
   try{
    if(File.Exists(profile)){
     var bytes=System.Security.Cryptography.ProtectedData.Unprotect(File.ReadAllBytes(profile),null,System.Security.Cryptography.DataProtectionScope.CurrentUser);
     var d=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(Encoding.UTF8.GetString(bytes));
     local["加密设置"]=d.ContainsKey("server")&&d.ContainsKey("channel")?"读取正常":"配置不完整";
    }else local["加密设置"]="尚未保存";
   }catch{local["加密设置"]="读取失败";}
   Dictionary<string,string> data=null;
   try{
    using(var p=new Process{StartInfo=new ProcessStartInfo(NodeExe(),"diagnostics.mjs"+(net?" --network":"")){WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,StandardOutputEncoding=Encoding.UTF8,RedirectStandardError=true}}){
     p.Start();p.BeginErrorReadLine();var result=p.StandardOutput.ReadToEndAsync();
     if(!p.WaitForExit(14000)){p.Kill();throw new TimeoutException();}
     if(p.ExitCode==0)data=new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(result.Result);
    }
   }catch{}
   var fields=new Dictionary<string,string>{{"node","Node.js"},{"files","程序文件与版本"},{"audio","TS 模块与唤醒模型"},{"browser","动态网页组件（可选）"},{"deepseek","DeepSeek 网络"},{"netease","网易云网络"}};
   var allowed=new HashSet<string>{"正常","需要升级","配置异常","缺失或版本不符","加载失败","未安装","组件已就位","未找到 Edge","服务异常","可达","未连通","未检测"};
   foreach(var field in fields){
    string v;local[field.Value]=data!=null&&data.TryGetValue(field.Key,out v)&&allowed.Contains(v)?v:"未完成";
   }
   if(!closing)Dispatcher.BeginInvoke(new Action(()=>{if(!closing)ShowHealth(local);}));
  });
 }
 void ShowHealth(Dictionary<string,string> result){
  var panel=N<StackPanel>("ChecksList");
  panel.Children.Clear();ShowPanel("ChecksEmpty",false);
  var sb=new StringBuilder("DeepSpeak v1.1.0 Beta.1 R1 诊断报告   "+DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss")+"\n");
  string note="网络可达只表示 HTTPS 服务有响应。不会检测密钥余额、发言权限或实际播放。";
  panel.Children.Add(Tile(Line(note,"Blue",13),"Tint"));
  foreach(var item in result){
   string hint;
   switch(item.Value){
    case "未填写":hint="在系统设置中填写密钥";break;
    case "未确认":hint="请先取得频道成员同意";break;
    case "未完成":hint="检查 Node.js 和程序文件";break;
    case "未安装":case "未找到 Edge":hint="需要动态页面时再安装";break;
    case "未连通":case "服务异常":hint="检查网络、代理或服务状态";break;
    case "需要升级":hint="请使用 Node.js 22.12 或更高版本";break;
    case "加载失败":hint="检查模型和语音组件";break;
    case "未配置频道":hint="前往连接与唤醒";break;
    case "读取失败":hint="检查 Windows 账户或文件权限";break;
    default:hint="";break;
   }
   panel.Children.Add(Tile(Fields(new[]{item.Key,item.Value,hint},new double[]{1.1,1.25,1.55})));
   sb.AppendLine(item.Key+"    "+item.Value+"    "+hint);
  }
  reportText=sb.AppendLine(note).ToString();
  B("Report").IsEnabled=true;B("Diagnose").IsEnabled=true;
 }
}
