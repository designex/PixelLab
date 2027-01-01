'use strict';
// Independent, relocatable history snapshots. Nothing here points at an asset
// file or at an upload on the user's disk. Only thumbnails are loaded on startup.
const fs=require('node:fs'),io=fs.promises,path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),home=path.join(root,'History');
const names={gen:'TextToImage',edit:'ImageToImage',expand:'Outpaint',sr:'Upscale',matte:'Cutout'};
const labels={gen:'文生图',edit:'图片编辑',expand:'图片扩展',sr:'高清放大',matte:'图片抠图'};
const manifest='metadata.json',image='result.png',thumb='preview.webp';
function ensure(ok,msg='历史记录格式无效'){if(!ok)throw Error(msg)}
async function folder(base,...parts){
 let dir=base;
 for(const p of ['',...parts]){
  if(p){ensure(path.basename(p)===p&&p!=='.'&&p!=='..');dir=path.join(dir,p)}
  try{await io.mkdir(dir)}catch(e){if(e.code!=='EEXIST')throw e}
  ensure((await io.lstat(dir)).isDirectory(),'请使用普通文件夹，无法写入 '+dir)
 }
 return dir
}
function group(mode){ensure(Object.hasOwn(names,mode));return names[mode]}
const openDir=mode=>folder(home,group(mode));

async function children(dir){
 try{if((await io.lstat(dir)).isDirectory())return (await io.readdir(dir,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name)}
 catch(e){if(e.code!=='ENOENT')throw e}
 return []
}
const prune=dir=>io.rmdir(dir).catch(()=>{});
async function init(warnings=[]){
 const legacy=path.join(root,'历史记录'),groups=await children(legacy);
 for(const mode of Object.keys(names)){
  await openDir(mode);
  for(const label of mode==='edit'?['图生图',labels.edit]:[labels[mode]]){
  if(!groups.includes(label))continue;
  const old=path.join(legacy,label);
  for(const month of await children(old)){
   if(!/^\d{4}-\d{2}$/.test(month))continue;
   const from=path.join(old,month);
   for(const id of await children(from)){
    if(!idRe.test(id))continue;
    const loc=parse(id);if(loc.mode!==mode||loc.month!==month)continue;
    const src=path.join(from,id),tmp=loc.dir+'.moving-'+crypto.randomBytes(6).toString('hex');
    const copied=[];
    try{
     const raw=path.join(src,'参数.json');ensure((await io.lstat(raw)).isFile());
     const obj=JSON.parse(await io.readFile(raw,'utf8'));
     ensure(obj.id===id&&obj.mode===mode);packet(obj);
     const files=[['参数.json',manifest],['结果.png',image],['预览.webp',thumb]];
     obj.inputs.forEach((v,i)=>{
      files.push([source(i,v.ext).replace('source_','原图_'),source(i,v.ext)]);
      if(mode==='edit')files.push([miniature(i).replace('reference_','参考预览_'),miniature(i)])
     });
     await folder(home,group(mode),month);
     try{await io.lstat(loc.dir);throw Error('目标已存在')}catch(e){if(e.code!=='ENOENT')throw e}
     await io.mkdir(tmp);
     for(const [orig,name] of files){
      const a=path.join(src,orig),b=path.join(tmp,name);ensure((await io.lstat(a)).isFile());
      try{await io.link(a,b)}catch{await io.copyFile(a,b,fs.constants.COPYFILE_EXCL)}
      copied.push([a,b])
     }
     await io.rename(tmp,loc.dir);
     for(const [a] of copied)await io.unlink(a);
     await prune(src)
    }catch(e){
     for(const [,b] of copied)await io.unlink(b).catch(()=>{});
     await prune(tmp);warnings.push(id+' · '+e.message)
    }
   }
   await prune(from)
  }
  await prune(old)
  }
 }
 if(groups.length)await prune(legacy)
}

const idRe=/^(gen|edit|expand|sr|matte)-(\d{4}-\d{2})-\d{2}_\d{6}_\d{3}_[a-f0-9]{12}$/;
function key(mode,now){
 const t=new Date(now),s=n=>String(n).padStart(2,'0');
 return mode+'-'+t.getFullYear()+'-'+s(t.getMonth()+1)+'-'+s(t.getDate())+'_'+s(t.getHours())+s(t.getMinutes())+s(t.getSeconds())+'_'+String(t.getMilliseconds()).padStart(3,'0')+'_'+crypto.randomBytes(6).toString('hex')
}
function parse(id){
 ensure(typeof id==='string');const match=idRe.exec(id);ensure(match);
 const [,mode,month]=match;
 return {mode,month,dir:path.join(home,names[mode],month,id)}
}
const source=(i,ext)=>'source_'+String(i+1).padStart(2,'0')+'.'+ext;
const miniature=i=>'reference_'+String(i+1).padStart(2,'0')+'.webp';
const endpoint=(id,f)=>'history/'+id+'/'+encodeURIComponent(f);
function kind(h){
 if(h.toString('hex',0,8)==='89504e470d0a1a0a')return 'png';
 if(h.toString('hex',0,3)==='ffd8ff')return 'jpg';
 if(h.toString('ascii',0,4)==='RIFF'&&h.toString('ascii',8,12)==='WEBP')return 'webp';
 throw Error('历史文件需要 PNG、JPEG 或 WebP')
}
const fileOK=n=>/^(result\.png|preview\.webp|source_(0[1-9]|1[01])\.(png|jpg|webp)|reference_(0[1-9]|1[01])\.webp)$/.test(n);
async function serve(s){
 const [id,raw,...rest]=s.split('/'),file=decodeURIComponent(raw);
 ensure(!rest.length&&fileOK(file));
 const {dir}=parse(id);
 for(const d of [home,path.dirname(path.dirname(dir)),path.dirname(dir),dir])ensure((await io.lstat(d)).isDirectory());
 return path.join(dir,file)
}
function packet(row){
 const {id,mode,result,inputs,refIndex,state,crop,created}=row;
 if(mode==='edit'&&result.type==='图生图'){
  result.type=labels.edit;
  if(typeof result.name==='string')result.name=result.name.replace(/ · 图生图$/,' · 图片编辑')
 }
 ensure(parse(id).mode===mode&&result.type===labels[mode]&&Array.isArray(inputs)&&inputs.length<=11);
 return {mode,created,result:{...result,historyId:id,historyTime:created,url:endpoint(id,image),thumb:endpoint(id,thumb)},refIndex,state,crop,
  inputs:inputs.map((v,i)=>{
   ensure(['png','jpg','webp'].includes(v.ext));
   return {...v,url:endpoint(id,source(i,v.ext)),thumb:endpoint(id,mode==='edit'?miniature(i):source(i,v.ext))}
  })}
}
async function list(){
 const rows=[];let invalid=0;
 for(const mode of Object.keys(names)){
  const where=await openDir(mode);
  for(const month of await io.readdir(where,{withFileTypes:true})){
   if(!month.isDirectory()||!/^\d{4}-\d{2}$/.test(month.name))continue;
   const parent=path.join(where,month.name);
   for(const item of await io.readdir(parent,{withFileTypes:true})){
    if(!item.isDirectory()||!idRe.test(item.name))continue;
    try{
     const id=item.name,{dir}=parse(id);
     ensure(dir===path.join(parent,id));
     const data=JSON.parse(await io.readFile(path.join(dir,manifest),'utf8'));
     ensure(data.id===id&&data.mode===mode&&data.result?.params&&Array.isArray(data.inputs));
     ensure(mode==='edit'?data.inputs.length>0&&Number.isInteger(data.refIndex)&&data.refIndex>=0&&data.refIndex<data.inputs.length:data.inputs.length===(mode==='gen'?0:1));
     const files=await io.readdir(dir);
     ensure(files.includes(image)&&files.includes(thumb)&&data.inputs.every((v,i)=>files.includes(source(i,v.ext))&&(mode!=='edit'||files.includes(miniature(i)))));
     rows.push(packet(data))
    }catch{invalid++}
   }
  }
 }
 return {rows:rows.sort((a,b)=>b.created-a.created),invalid}
}
function meta(r){
 ensure(r&&r.params&&Number.isSafeInteger(r.w)&&Number.isSafeInteger(r.h)&&r.w>0&&r.h>0&&r.w*r.h<=72000000);
 const obj={};
 for(const k of ['type','name','w','h','model','params','prompt','loras','elapsedMs','run','effects','input','parent','parentID','originalPrompt'])if(r[k]!==undefined)obj[k]=r[k];
 return {...obj,cat:'未分类'}
}
// One streamed request per run. The hidden temp directory is published only
// after every file was written. A failed or interrupted write never becomes a result.
async function save(req){
 let pending=Buffer.alloc(0),row,tmp,parts,fh,used=0,index=0,head=Buffer.alloc(0),dest;
 try{
  for await(let chunk of req){
   if(!row){
    pending=Buffer.concat([pending,chunk]);const end=pending.indexOf(10);
    if(end<0){ensure(pending.length<=1000000);continue}
    ensure(end<=1000000);
    const {mode,result,inputs,sizes,refIndex,state,crop}=JSON.parse(pending.subarray(0,end));
    chunk=pending.subarray(end+1);pending=null;
    ensure(labels[mode]===result.type&&Array.isArray(inputs)&&inputs.length<=11);
    ensure(mode==='edit'?inputs.length>=1&&Number.isInteger(refIndex)&&refIndex>=0&&refIndex<inputs.length:inputs.length===(mode==='gen'?0:1));
    ensure(Array.isArray(sizes)&&sizes.length===2+inputs.length*(mode==='edit'?2:1)&&sizes.every(n=>Number.isSafeInteger(n)&&n>=12&&n<=400000000));
    ensure(sizes.reduce((a,b)=>a+b,0)<=1800000000,'单条历史文件过大');
    const created=Date.now(),id=key(mode,created),d=parse(id);
    const month=await folder(home,group(mode),d.month);dest=d.dir;
    const staging=path.join(month,'.writing-'+id);await io.mkdir(staging);tmp=staging;
    row={id,mode,created,result:meta(result),refIndex,state,crop,inputs:inputs.map(({name,w,h,raw,historyId,prompt,savedId})=>({name,w,h,raw:!!raw,historyId,prompt,savedId}))};
    parts=sizes.map((size,index)=>({size,name:index===0?image:index===1?thumb:index<2+inputs.length?null:miniature(index-2-inputs.length)}))
   }
   while(chunk.length){
    const part=parts[index];ensure(part,'历史记录有多余数据');
    if(!fh)fh=await io.open(path.join(tmp,'incoming'),'wx');
    const n=Math.min(part.size-used,chunk.length);
    if(head.length<24)head=Buffer.concat([head,chunk.subarray(0,Math.min(n,24-head.length))]);
    await fh.writeFile(chunk.subarray(0,n));used+=n;chunk=chunk.subarray(n);
    if(used===part.size){
     await fh.close();fh=null;
     const ext=kind(head);
     if(!index)ensure(ext==='png'&&head.length>=24&&head.readUInt32BE(16)===row.result.w&&head.readUInt32BE(20)===row.result.h,'历史result尺寸不符');
     else if(part.name)ensure(ext==='webp'&&part.size<2000000,'缩略图格式无效');
     else{row.inputs[index-2].ext=ext;part.name=source(index-2,ext)}
     await io.rename(path.join(tmp,'incoming'),path.join(tmp,part.name));
     head=Buffer.alloc(0);index++;used=0
    }
   }
  }
  ensure(row&&index===parts.length&&!used,'历史文件传输不完整');
  await io.writeFile(path.join(tmp,manifest),JSON.stringify(row),{flag:'wx'});
  const dto=packet(row);
  await io.rename(tmp,dest);tmp=null;
  return dto
 }finally{
  await fh?.close().catch(()=>{});
  if(tmp)await io.rm(tmp,{recursive:true,force:true}).catch(()=>{})
 }
}
async function remove({mode,ids}){
 group(mode);ensure(Array.isArray(ids));
 const moved=[];
 try{
  for(const id of new Set(ids)){
   const {dir,mode:key}=parse(id);ensure(mode===key);
   const part=await serve(id+'/'+encodeURIComponent(thumb)).catch(e=>{if(e.code!=='ENOENT')throw e});
   if(!part)continue;
   const files=await io.readdir(dir,{withFileTypes:true});
   const info=JSON.parse(await io.readFile(path.join(dir,manifest),'utf8'));ensure(info.id===id&&info.mode===mode);
   const known=new Set([manifest,image,thumb,...info.inputs.map((v,i)=>source(i,v.ext)),...info.inputs.map((_,i)=>miniature(i))]);
   const target=dir+'.removed-'+crypto.randomBytes(4).toString('hex');
   await io.rename(dir,target);moved.push({dir,target,files:files.filter(f=>f.isFile()&&known.has(f.name))})
  }
 }catch(e){for(const m of moved.reverse())await io.rename(m.target,m.dir).catch(()=>{});throw e}
 let residual=0;
 for(const m of moved){
  for(const f of m.files)await io.unlink(path.join(m.target,f.name)).catch(()=>{});
  await io.rmdir(m.target).catch(()=>{residual++})
 }
 return {ok:true,residual}
}
module.exports={names,labels,prune,children,home,folder,init,openDir,serve,list,save,remove};
