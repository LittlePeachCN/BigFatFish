@echo off
setlocal
cd /d "%~dp0"
set "fx=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319"
"%fx%\csc.exe" /nologo /codepage:65001 /target:exe /out:FishClock.exe FishClock.cs
if errorlevel 1 exit /b 1
"%fx%\csc.exe" /nologo /codepage:65001 /target:winexe /out:BigFatFish.exe /win32icon:BigFatFish.ico /resource:Avatar.png /resource:BigFatFish.ico /resource:Main.xaml /resource:Persona.xaml /resource:Members.xaml /resource:DarkInputs.xaml /reference:System.Web.Extensions.dll /reference:System.Security.dll /reference:System.Drawing.dll /reference:System.Windows.Forms.dll /reference:System.Xaml.dll /reference:"%fx%\WPF\PresentationCore.dll" /reference:"%fx%\WPF\PresentationFramework.dll" /reference:"%fx%\WPF\WindowsBase.dll" BigFatFish.cs Persona.cs Members.cs TtsSettings.cs /resource:TtsSettings.xaml ReadAloud.cs /resource:ReadAloud.xaml Runtime.cs Dashboard.cs Operations.cs MusicPanel.cs FishAccount.cs SongRules.cs Health.cs Compact.cs /resource:Compact.xaml


