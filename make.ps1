Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class Han {
 [DllImport("icu.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern IntPtr utrans_openU(string id,int len,int dir,IntPtr rules,int rlen,IntPtr parse,ref int status);
 [DllImport("icu.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
 static extern void utrans_transUChars(IntPtr tr,StringBuilder s,ref int len,int cap,int start,ref int limit,ref int status);
 public static string[] Build(){
 int st=0;
 var t=utrans_openU("Han-Latin",-1,0,IntPtr.Zero,0,IntPtr.Zero,ref st);
 if(t==IntPtr.Zero)throw new Exception(st.ToString());
 string[] table=new string[0xa000-0x3400];
 for(int i=0;i<table.Length;i++){
 var b=new StringBuilder(80);b.Append((char)(i+0x3400));int len=1,limit=1;
 utrans_transUChars(t,b,ref len,80,0,ref limit,ref st);
 if(st>0)throw new Exception(st.ToString());
 table[i]=b.ToString();
 }
 return table;
 }
}
"@
$a=[Han]::Build()
if($a){$a[0x738b-0x3400];$a[0x4f1f-0x3400];$a -join ' ' | Set-Content han.txt -Encoding utf8}
