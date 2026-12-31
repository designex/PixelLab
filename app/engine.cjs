'use strict';
const fs=require('node:fs'),io=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const catalog=require('./catalog.json');
const keys={main:'diffusion_models',lora:'loras',outpaint:'loras',text:'text_encoders',vae:'vae',sr:'upscale_models',matte:'background_removal'};
const sources=['auto','ms','mirror','hf'];
const live=new Set(['queued','loading','verify','pausing','canceling']);
const regular=async f=>{try{let s=await io.lstat(f);return s.isFile()?s:null}catch(e){if(e.code==='ENOENT')return null;throw e}};
async function dirsSafe(root,file){
 const target=path.resolve(root,file);if(!target.startsWith(root+path.sep)&&path.dirname(target)!==root)throw Error('无效的下载路径');
 await io.mkdir(root,{recursive:true});
 let dir=root;
 for(const part of file.split('/').slice(0,-1)){
  dir=path.join(dir,part);
  try{await io.mkdir(dir)}catch(e){if(e.code!=='EEXIST')throw e}
  const stat=await io.lstat(dir);if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('请检查模型子目录');
 }
 return target
}
async function scan(paths){
 const files={},warnings=[];
 for(const [kind,root] of Object.entries(paths)){
  const found=files[kind]=[];
  async function walk(folder,depth=0){
   if(depth>20||found.length>=20000){if(!warnings.includes('目录过大，请选更具体的文件夹'))warnings.push('目录过大，请选更具体的文件夹');return}
   let entries;try{entries=await io.readdir(folder,{withFileTypes:true})}catch(e){warnings.push('无法读取 '+folder);return}
   for(const entry of entries){
    if(entry.name.startsWith('.')||entry.isSymbolicLink())continue;
    const file=path.join(folder,entry.name);
    if(entry.isDirectory())await walk(file,depth+1);
    else if(entry.isFile()&&(/\.(safetensors|gguf|ckpt|pt|pth|bin|sft|onnx)$/i.test(file)||kind==='sr'&&file.endsWith('.json'))){
     const stat=await regular(file).catch(()=>null);if(!stat||stat.size===0)continue;
     found.push({name:path.relative(root,file).split(path.sep).join('/'),size:stat.size});
    }
   }
  }
  await walk(root);found.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
 }
 return {files,warnings}
}
// The manifest identifies the exact repository and content hash per file.
const order=['ms','mirror','hf'];
function addr(m,p,source){
 const file=p.remote.split('/').map(encodeURIComponent).join('/');
 if(source==='ms'||source==='auto')return 'https://www.modelscope.cn/models/'+m.repo+'/resolve/master/'+file;
 const host=source==='mirror'?'hf-mirror.com':'huggingface.co';
 return 'https://'+host+'/'+m.repo+'/resolve/'+(m.revision||'main')+'/'+file
}
class Transfers{
 constructor(transport=globalThis.fetch){this.get=transport;this.jobs=new Map();this.busy=false}
 state(){return Array.from(this.jobs.values()).map(({meta,abort,stop,root,...job})=>job)}
 active(){return [...this.jobs.values()].some(j=>live.has(j.status))}
 start(items,paths,source){
  if(!sources.includes(source))throw Error('请选择有效下载源');
  for(const key of items){
   const meta=catalog.find(m=>m.id===key);if(!meta)throw Error('不支持的下载项目');
   const current=this.jobs.get(key);if(current&&live.has(current.status))continue;
   this.jobs.set(key,{id:key,source,root:paths[meta.kind],meta,status:'queued',done:0,total:meta.size,speed:0,channel:'',message:''});
  }
  this.pump()
 }
 control(id,op){
  const j=this.jobs.get(id);if(!j)throw Error('找不到这个任务');
  if(op==='pause'&&['queued','loading','verify'].includes(j.status)){
   j.stop='paused';j.status=j.abort?'pausing':'paused';j.abort?.abort()
  }else if(op==='resume'&&['error','paused'].includes(j.status)){
   j.message='';j.stop='';j.status='queued';this.pump()
  }else if(op==='cancel'){
   if(j.abort){j.status='canceling';j.stop='cancelled';j.abort.abort()}
   else this.jobs.delete(id)
  }
 }
 async pump(){
  if(this.busy)return;this.busy=true;
  try{
   while(true){
    const j=[...this.jobs.values()].find(v=>v.status==='queued');if(!j)break;
    j.status='loading';j.abort=new AbortController();j.done=0;
    try{
     let offset=0;
     for(const part of j.meta.parts){j.abort.signal.throwIfAborted();await this.part(j,part,offset);offset+=part.size;j.done=offset}
     j.status='done';j.message='SHA-256 校验通过'
    }catch(e){
      j.status=j.stop||'error';j.message=j.stop?'':String(e.message).slice(0,220);
      if(j.stop==='cancelled')this.jobs.delete(j.id);
    }finally{j.abort=null;j.speed=0}
   }
  }finally{this.busy=false}
 }
 async part(j,p,offset){
  const dest=await dirsSafe(j.root,p.local),tmp=dest+'.'+p.sha.slice(0,10)+'.part',signal=j.abort.signal;
  const existing=await regular(dest);
  const digest=async (file,h)=>{
   const stream=fs.createReadStream(file,{signal,highWaterMark:1024*1024});
   for await(const chunk of stream)h.update(chunk)
  };
  if(existing){
   if(existing.size!==p.size)throw Error('同名文件大小不同，已保留原文件，请检查目录');
   j.status='verify';const hash=crypto.createHash('sha256');await digest(dest,hash);
   if(hash.digest('hex')!==p.sha)throw Error('现有同名文件校验失败，已保留原文件');
   if(this.onVerified)await this.onVerified(dest,p.sha,existing);
   return
  }
  let last='';const failures=[];
  const channels=j.source==='auto'?order:[j.source];
  for(const channel of channels){
   signal.throwIfAborted();j.channel=channel;j.status='loading';j.message='';j.speed=0;
   let start=0,response,writer;
   try{
    try{const partial=await io.lstat(tmp);if(!partial.isFile()||partial.nlink!==1)throw Error('临时文件路径冲突');start=partial.size}
    catch(e){if(e.code!=='ENOENT')throw e}
    if(start>p.size){await io.unlink(tmp);start=0}
    const space=await io.statfs(path.dirname(dest)).catch(()=>null);
    if(space&&space.bsize*space.bavail<p.size-start)throw Object.assign(Error('存储空间不足'),{code:'ENOSPC'});
    const hasher=crypto.createHash('sha256');j.done=offset+start;
    let clock=Date.now(),prior=start;
    if(start<p.size){
     const timer=new AbortController(),combined=AbortSignal.any([signal,timer.signal]);
     const timeout=setTimeout(()=>timer.abort(),24000);
     try{response=await this.get(addr(j.meta,p,channel),{headers:{'Accept-Encoding':'identity',...(start?{Range:'bytes='+start+'-'}:{})},signal:combined,redirect:'follow'})}finally{clearTimeout(timeout)}
     if(![200,206].includes(response.status))throw Error('HTTP '+response.status);
     if(response.url&&!response.url.startsWith('https://'))throw Error('下载源未提供加密连接');
     if((response.headers.get('content-type')||'').includes('text/html'))throw Error('下载源返回了网页');
     if(response.status===200)start=0;
     if(response.status===206&&!(response.headers.get('content-range')||'').startsWith('bytes '+start+'-'))throw Error('分段位置不匹配');
     const announced=response.headers.get('content-length');if(announced!=null&&Number(announced)!==p.size-start)throw Error('下载源文件大小不匹配');
     if(start){j.status='verify';await digest(tmp,hasher)}
     j.status='loading';clock=Date.now();prior=start;j.done=offset+start;
     writer=await io.open(tmp,start?'a':((await regular(tmp))?'w':'wx'),0o600);
     let stall;
     const touch=()=>{clearTimeout(stall);stall=setTimeout(()=>timer.abort(),60000)};touch();
     try{
      for await(const raw of response.body){
       signal.throwIfAborted();touch();
       const chunk=Buffer.from(raw.buffer,raw.byteOffset,raw.byteLength);
       if(chunk.length+start>p.size)throw Error('数据长度超出文件清单');
       let pos=0;while(pos<chunk.length){const {bytesWritten}=await writer.write(chunk,pos,chunk.length-pos);if(!bytesWritten)throw Error('写入失败');pos+=bytesWritten}
       hasher.update(chunk);start+=chunk.length;j.done=offset+start;
       const now=Date.now();if(now-clock>=400){j.speed=Math.round((start-prior)*1000/(now-clock));prior=start;clock=now}
      }
     }finally{clearTimeout(stall)}
     await writer.sync();await writer.close();writer=null
    }else{j.status='verify';await digest(tmp,hasher)}
    if(start!==p.size)throw Error('下载未完成，请续传');
    signal.throwIfAborted();j.status='verify';
    if(hasher.digest('hex')!==p.sha){await io.unlink(tmp);j.done=offset;throw Error('文件校验失败，已丢弃损坏的临时文件')}
    try{await io.link(tmp,dest)}catch(e){
     if(!['EXDEV','EPERM','ENOSYS','EOPNOTSUPP','ENOTSUP'].includes(e.code))throw e;
     await io.copyFile(tmp,dest,fs.constants.COPYFILE_EXCL)
    }
    await io.unlink(tmp);if(this.onVerified)await this.onVerified(dest,p.sha);return
   }catch(e){
    if(signal.aborted)throw e;
    if(['ENOSPC','EACCES','EEXIST','EROFS','EPERM'].includes(e.code))throw Error('请检查磁盘空间、路径和写入权限，'+e.code);
    last=e.name==='AbortError'?'连接超时':e.message==='fetch failed'?'连接失败，请检查网络或切换来源':e.message;
    failures.push(({ms:'ModelScope',mirror:'HF-Mirror',hf:'Hugging Face'})[channel]+' · '+last);j.message=last
   }finally{if(writer)await writer.close().catch(()=>{});try{await response?.body?.cancel()}catch{}}
  }
  throw Error(failures.join(' / ')||'无法下载，请更换下载源')
 }
}
module.exports={Transfers,scan,catalog,keys,regular,sources,addr};

