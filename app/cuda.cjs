'use strict';
// Optional, version-pinned CUDA libraries. Process only the files listed in the
// application manifest, after checking the two archives downloaded by consent.
const fs=require('node:fs'),io=fs.promises,path=require('node:path'),crypto=require('node:crypto'),{pipeline}=require('node:stream/promises'),{createInflateRaw}=require('node:zlib');
const manifest=require('./cuda-build.json'),release='master-1351-c86b7ed';
const root=path.resolve(__dirname,'..'),src=path.join(root,'data','cuda12'),runtime=path.join(root,'runtime'),target=path.join(runtime,'cuda12-c86b7ed'),base=path.join(runtime,'sd');
const url='https://github.com/leejet/stable-diffusion.cpp/releases/download/'+release+'/';
const entries=manifest.flatMap(p=>p.files);
const total=manifest.reduce((sum,p)=>sum+p.bytes,0);
const complete=()=>{try{return entries.every(e=>fs.statSync(path.join(target,e.name)).size===e.size)&&fs.statSync(path.join(target,'PixelEngine.exe')).size===fs.statSync(path.join(base,'PixelEngine.exe')).size}catch{return false}};
let installed=complete(),ctl,job={stage:'',progress:0};
const status=()=>({installed,active:!!ctl,...job});
const home=pref=>pref.backend==='cuda'&&installed?target:base;
const packagePath=p=>path.join(src,p.name);
async function unpack(p,zip,dst,signal){
 for(const e of p.files){
  signal.throwIfAborted();
  if(!/^[a-z0-9-]+(?:\.cpp)?\.(dll|txt)$/i.test(e.name)&&!/^[a-z0-9_-]+\.dll$/i.test(e.name))throw Error('组件名称异常');
  const dstPath=path.join(dst,e.name);
  const digest=crypto.createHash('sha256');
  const streams=[fs.createReadStream(zip,{start:e.start,end:e.start+e.bytes-1})];
  if(e.deflate)streams.push(createInflateRaw());
  const out=fs.createWriteStream(dstPath,{flags:'wx'});
  await pipeline(...streams,async function*(source){for await(const part of source){digest.update(part);yield part}},out,{signal});
  if(out.bytesWritten!==e.size||digest.digest('hex')!==e.sha)throw Error('解压校验失败，请重试')
 }
}
async function install(signal,transport){
 let tmp,done=0;
 try{
  await io.mkdir(src,{recursive:true});
  const free=await io.statfs(runtime);if(free.bavail*free.bsize<2800000000)throw Error('请在程序所在分区预留至少 2.8 GB 空间');
  if(fs.existsSync(target))throw Error('现有 CUDA 目录不完整，请关闭程序并移走 runtime\\cuda12-c86b7ed 后重试');
  tmp=await io.mkdtemp(path.join(runtime,'.cuda-stage-'));
  for(const [i,p] of manifest.entries()){
   signal.throwIfAborted();
   const manual=packagePath(p),external=fs.existsSync(manual),zip=external?manual:path.join(tmp,p.name);
   const hash=crypto.createHash('sha256');let n=0;
   const step=b=>{n+=b.length;if(n>p.bytes)throw Error('安装包大小异常');hash.update(b);job.progress=Math.floor((done+n)*90/total)+5*i};
   if(external){
    job.stage='校验本地安装包 '+(i+1)+' / 2';
    for await(const b of fs.createReadStream(zip,{signal}))step(b)
   }else{
    job.stage='下载 CUDA 组件 '+(i+1)+' / 2';
    const r=await transport(url+p.name,{signal:AbortSignal.any([signal,AbortSignal.timeout(1800000)])});
    if(!r.ok||!r.body)throw Error('无法下载 CUDA 组件，HTTP '+r.status);
    await pipeline(r.body,async function*(source){for await(const b of source){step(b);yield b}},fs.createWriteStream(zip,{flags:'wx'}),{signal})
   }
   if(p.bytes!==n||hash.digest('hex')!==p.sha)throw Error((external?'本地文件校验失败，请移走或替换 ':'安装包校验失败，请重新下载 ')+p.name);
   job.stage='解压并校验 '+(i+1)+' / 2';done+=n;
   await unpack(p,zip,tmp,signal);
   if(!external)await io.unlink(zip)
  }
  signal.throwIfAborted();
  await io.copyFile(path.join(base,'PixelEngine.exe'),path.join(tmp,'PixelEngine.exe'),fs.constants.COPYFILE_EXCL);
  await io.rename(tmp,target);tmp=null;installed=complete();
  if(!installed)throw Error('CUDA 文件缺失，请检查完整性');
  job={stage:'CUDA 12 已安装，可在上方选择后应用',progress:100}
 }catch(e){
  job={stage:signal.aborted?'安装已取消':e.message==='fetch failed'?'GitHub 下载失败，可使用离线安装包':e.message,progress:0,error:!signal.aborted}
 }finally{
  if(tmp)await io.rm(tmp,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  ctl=null
 }
}
function start(op,transport=globalThis.fetch){
 if(op==='cancel'){ctl?.abort();return status()}
 if(op!=='install')throw Error('无效的组件操作');
 if(!ctl&&!installed){
  ctl=new AbortController();job={stage:'准备安装',progress:0};
  install(ctl.signal,transport)
 }
 return status()
}
module.exports={home,status,start,unpack,src};
