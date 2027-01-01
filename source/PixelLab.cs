using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.ComponentModel;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:AssemblyTitle("PixelLab")]
[assembly:AssemblyProduct("PixelLab")]
[assembly:AssemblyVersion("0.0.36.0")]
[assembly:AssemblyFileVersion("0.0.36.0")]
static class Entry {
 internal static readonly string Home=AppDomain.CurrentDomain.BaseDirectory;
 internal static string FileAt(string name){return Path.Combine(Home,name);}
 [STAThread] static void Main(){
  Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
  try{
   Directory.SetCurrentDirectory(Home);
   string key;
   using(var h=System.Security.Cryptography.SHA256.Create())
    key=@"Local\PixelLab-"+BitConverter.ToString(h.ComputeHash(System.Text.Encoding.UTF8.GetBytes(Home.ToUpperInvariant()))).Replace("-","");
   bool first;
   using(var wake=new EventWaitHandle(false,EventResetMode.AutoReset,key,out first)){
    if(!first){wake.Set();return;}
    AppDomain.CurrentDomain.AssemblyResolve+=(o,a)=>{
     string n=new AssemblyName(a.Name).Name;
     if(n!="Microsoft.Web.WebView2.Core"&&n!="Microsoft.Web.WebView2.WinForms")return null;
     using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(n+".dll"))
     using(var ms=new MemoryStream()){stream.CopyTo(ms);return Assembly.Load(ms.ToArray());}
    };
    Run(wake);
   }
  }catch(Exception e){MessageBox.Show(e.Message,"PixelLab 启动失败",MessageBoxButtons.OK,MessageBoxIcon.Error);}
 }
 [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
 static void Run(EventWaitHandle wake){
  foreach(string file in new[]{@"runtime\desktop\WebView2Loader.dll",@"runtime\node.exe",@"app\server.cjs",@"app\index.html"})
   if(!File.Exists(FileAt(file)))throw new FileNotFoundException("缺少 "+file+"，请完整解压 PixelLab。");
  CoreWebView2Environment.SetLoaderDllFolderPath(FileAt(@"runtime\desktop"));
  using(var w=new Studio(wake))Application.Run(w);
 }
}
sealed class ChildGroup:IDisposable {
 [StructLayout(LayoutKind.Sequential)] struct Limits {
  public long perProcess,perJob;
  public uint flags;
  public UIntPtr low,high;
  public uint count;
  public UIntPtr affinity;
  public uint priority,schedule;
  public ulong opRead,opWrite,opOther,bytesRead,bytesWrite,bytesOther;
  public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
 }
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr h,int type,ref Limits info,int size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr h,IntPtr p);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 IntPtr handle;
 public ChildGroup(){
  handle=CreateJobObject(IntPtr.Zero,null);
  if(handle==IntPtr.Zero)throw new Win32Exception();
  Limits l=new Limits{flags=0x2000}; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
  if(!SetInformationJobObject(handle,9,ref l,Marshal.SizeOf(typeof(Limits)))){var e=new Win32Exception();Dispose();throw e;}
 }
 public void Attach(Process p){if(!AssignProcessToJobObject(handle,p.Handle))throw new Win32Exception();}
 public void Dispose(){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}}
}
sealed class Studio:Form {
 readonly WebView2 web=new WebView2();
 readonly Label info=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,Text="PixelLab   ·   正在启动本地工作台…",ForeColor=Color.WhiteSmoke};
 readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=300};
 readonly TaskCompletionSource<string> ready=new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
 TaskCompletionSource<bool> pending;
 ChildGroup group;Process node;bool exiting,checking,finish,started,failed;
 string address;
 public Studio(EventWaitHandle wake){
  Text="PixelLab";WindowState=FormWindowState.Maximized;MinimumSize=new Size(900,600);
  BackColor=Color.FromArgb(22,23,27);Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  web.Dock=DockStyle.Fill;web.DefaultBackgroundColor=BackColor;
  Controls.Add(web);Controls.Add(info);info.BringToFront();
  timer.Tick+=(s,e)=>{if(wake.WaitOne(0)){if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Maximized;Activate();web.Focus();}};
  timer.Start();Shown+=Start;FormClosing+=ClosingApp;
  FormClosed+=(s,e)=>{timer.Dispose();if(group!=null)group.Dispose();if(node!=null)node.Dispose();};
 }
 void UI(Action f){try{if(IsHandleCreated&&!IsDisposed)BeginInvoke(f);}catch(InvalidOperationException){}}
 void Fail(string text){
  if(exiting||failed)return;failed=true;
  MessageBox.Show(this,text,"PixelLab",MessageBoxButtons.OK,MessageBoxIcon.Warning);
  Close();
 }
 void Send(string op){if(started&&!node.HasExited){node.StandardInput.WriteLine(op);node.StandardInput.Flush();}}
 async void Start(object sender,EventArgs args){
  try{
   var profile=Entry.FileAt(@"data\WebView2Profile");
   Directory.CreateDirectory(profile);
   var env=await CoreWebView2Environment.CreateAsync(null,profile);
   if(exiting)return;
   await web.EnsureCoreWebView2Async(env);
   if(exiting)return;
   var core=web.CoreWebView2;var cfg=core.Settings;
   cfg.AreDefaultContextMenusEnabled=false;cfg.AreDevToolsEnabled=false;
   cfg.IsStatusBarEnabled=false;cfg.AreBrowserAcceleratorKeysEnabled=false;
   cfg.IsZoomControlEnabled=false;cfg.IsPinchZoomEnabled=false;
   cfg.AreHostObjectsAllowed=false;cfg.IsWebMessageEnabled=false;
   cfg.IsGeneralAutofillEnabled=false;cfg.IsPasswordAutosaveEnabled=false;
   core.NavigationStarting+=(o,e)=>{if((address==null?e.Uri!="about:blank":e.Uri!=address)||e.NavigationKind==CoreWebView2NavigationKind.Reload)e.Cancel=true;};
   core.NewWindowRequested+=(o,e)=>e.Handled=true;
   core.WindowCloseRequested+=(o,e)=>UI(Close);
   core.DownloadStarting+=SaveImage;
   core.NavigationCompleted+=(o,e)=>{
    if(e.IsSuccess){if(address!=null&&core.Source==address){info.Hide();web.Focus();}}
    else if(e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)UI(()=>Fail("界面载入失败 · "+e.WebErrorStatus));
   };
   core.ProcessFailed+=(o,e)=>{
    if(e.ProcessFailedKind==CoreWebView2ProcessFailedKind.BrowserProcessExited||e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)UI(()=>Fail("显示进程已退出，请重新启动 PixelLab。"));
   };
   group=new ChildGroup();
   var si=new ProcessStartInfo(Entry.FileAt(@"runtime\node.exe"),@"--expose-gc --use-env-proxy --use-system-ca ""app\server.cjs"" --desktop"){
     WorkingDirectory=Entry.Home,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true
   };
   si.EnvironmentVariables["PIXELLAB_HWND"]=Handle.ToInt64().ToString(System.Globalization.CultureInfo.InvariantCulture);
   node=new Process{StartInfo=si,EnableRaisingEvents=true};
   node.OutputDataReceived+=(o,e)=>{
    string line=e.Data??"";
    var m=Regex.Match(line,@"^PixelLab 0\.0\.36  \|  (http://127\.0\.0\.1:[0-9]{1,5}/[0-9a-f]{48}/)$");
    if(m.Success)ready.TrySetResult(m.Groups[1].Value);
    if(line=="BUSY"||line=="IDLE")UI(()=>{if(pending!=null)pending.TrySetResult(line=="BUSY");});
   };
   node.Exited+=(o,e)=>UI(()=>{if(!exiting)Fail(@"本地服务已退出，请检查 data\startup.log 或重新解压完整包。");});
   node.Start();started=true;
   try{group.Attach(node);}catch{node.Kill();throw;}
   node.BeginOutputReadLine();Send("START");
   if(await Task.WhenAny(ready.Task,Task.Delay(120000))!=ready.Task)throw new TimeoutException("服务启动超时，请检查程序目录是否可写。");
   if(exiting)return;
   address=await ready.Task;core.Navigate(address);
  }catch(WebView2RuntimeNotFoundException){
   if(MessageBox.Show(this,"需要 Microsoft Edge WebView2 运行时。打开微软官方下载页吗？安装后请重新启动。","PixelLab",MessageBoxButtons.YesNo)==DialogResult.Yes)
    try{Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");}catch{}
   Close();
  }catch(Exception e){Fail("无法启动桌面工作台。请检查 WebView2 运行时和程序目录。\n"+e.Message);}
 }
 async void SaveImage(object sender,CoreWebView2DownloadStartingEventArgs e){
  var d=e.GetDeferral();e.Handled=true;e.Cancel=true;
  try{
   await Task.Yield();
   if(exiting)return;
   using(var picker=new SaveFileDialog{Title="导出图片",Filter="PNG 图片|*.png",DefaultExt="png",AddExtension=true,OverwritePrompt=true,FileName=Path.GetFileNameWithoutExtension(e.ResultFilePath)+".png"}){
    if(picker.ShowDialog(this)==DialogResult.OK&&Path.GetExtension(picker.FileName).ToLowerInvariant()==".png"){
     e.ResultFilePath=picker.FileName;e.Cancel=false;
    }
   }
  }catch(Exception err){MessageBox.Show(this,err.Message,"导出失败");}finally{d.Complete();}
 }
 async void ClosingApp(object sender,FormClosingEventArgs e){
  if(finish)return;
  if(e.CloseReason==CloseReason.WindowsShutDown){exiting=true;return;}
  e.Cancel=true;if(exiting||checking)return;
  checking=true;await Task.Yield();
  try{
   if(!failed&&started&&!node.HasExited&&address!=null){
    pending=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
    Send("STATUS");
    bool busy=await Task.WhenAny(pending.Task,Task.Delay(1800))!=pending.Task||pending.Task.Result;
    if(!busy&&web.CoreWebView2!=null){
     var q=web.CoreWebView2.ExecuteScriptAsync("!!document.getElementById('px-progress')?.open");
     busy=await Task.WhenAny(q,Task.Delay(1200))!=q||q.Result=="true";
    }
    if(busy&&MessageBox.Show(this,"任务正在运行或服务暂时没有响应。退出将中断当前任务，确定退出吗？","退出 PixelLab",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
   }
  }catch(Exception){if(!failed&&MessageBox.Show(this,"服务没有响应，仍要退出吗？","PixelLab",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;}
  finally{checking=false;}
  exiting=true;timer.Stop();info.Text="正在关闭 PixelLab…";info.Show();info.BringToFront();
  try{if(started&&!node.HasExited){Send("STOP");await Task.Run(()=>node.WaitForExit(10000));}}catch{}
  finish=true;Close();
 }
}
