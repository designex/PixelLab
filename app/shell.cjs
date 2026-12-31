'use strict';
const {execFile,spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs/promises');
const helper=path.resolve(__dirname,'../runtime/PixelShell.exe'),system=process.env.SystemRoot||'C:\\Windows';
function native(args){
 return new Promise((resolve,reject)=>{
  execFile(helper,args,{windowsHide:false,encoding:'buffer',maxBuffer:10*1024*1024,timeout:args[0]==='open-dir'||args[0]==='show-file'?18000:0},(err,b)=>{
   if(err)return reject(err);
   resolve(b.toString('utf16le').split('\0').filter(Boolean))
  })
 })
}
async function choose(initial,ext,file,multi=false){
 if(process.platform!=='win32')throw Error('本机文件选择器仅在 Windows 版可用，可以直接粘贴绝对路径。');
 try{
  const list=await native([file?(multi?'multi':'file'):'folder',initial,ext]);
  return {path:list[0]||'',paths:list}
 }catch(e){
  if(e.code===25)throw Error('一次最多选择 128 个文件');
  const ps=path.join(system,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const script="[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);Add-Type -AssemblyName System.Windows.Forms;$owner=New-Object System.Windows.Forms.Form;$owner.TopMost=$true;$owner.ShowInTaskbar=$false;$d=New-Object System.Windows.Forms."+(file?"OpenFileDialog;$d.Filter=$env:PIXEL_FILTER;$d.InitialDirectory=$env:PIXEL_DIR;$d.CheckFileExists=$true;$d.Multiselect="+(multi?'$true':'$false')+";":"FolderBrowserDialog;$d.SelectedPath=$env:PIXEL_DIR;$d.ShowNewFolderButton=$true;")+
   "try{if($d.ShowDialog($owner) -eq 'OK'){"+(file?"foreach($v in $d.FileNames){[Console]::WriteLine($v)}":"[Console]::WriteLine($d.SelectedPath)")+"}}finally{$d.Dispose();$owner.Dispose()}";
  return new Promise((ok,no)=>execFile(ps,['-NoProfile','-STA','-NonInteractive','-Command',script],{windowsHide:true,env:{...process.env,PIXEL_DIR:initial,PIXEL_FILTER:'PixelLab ('+ext+')|'+ext}},(err,s)=>{
   if(err)return no(Error('系统文件选择器未能启动，请手动粘贴本地绝对路径。'));
   const paths=s.split(/\r?\n/).filter(Boolean);ok({path:paths[0]||'',paths})
  }))
 }
}
async function reveal(target,select){
 const st=await fs.stat(target).catch(()=>null);
 if(!st||(select?!st.isFile():!st.isDirectory()))throw Error(select?'文件已移动或删除，请重新检查路径':'找不到该目录');
 if(process.platform!=='win32')throw Error('请在 Windows 版中打开文件夹。');
 try{await native([select?'show-file':'open-dir',target])}
 catch(e){
  if(e.code===31||e.code===32)throw Error('文件路径已发生变化，请刷新后再试');
  const folder=select?path.dirname(target):target;
  await new Promise((ok,no)=>{
   const p=spawn(path.join(system,'explorer.exe'),[folder],{windowsHide:false,detached:true,stdio:'ignore'});
   p.once('error',()=>no(Error('无法启动资源管理器，请检查当前账户的文件夹访问权限。\n'+folder)));
   p.once('spawn',()=>{p.unref();ok()})
  });
  return {ok:true,fallback:true}
 }
 return {ok:true}
}
module.exports={choose,reveal};

