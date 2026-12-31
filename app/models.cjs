'use strict';
const path=require('node:path'),fs=require('node:fs'),io=fs.promises;
const {catalog,regular}=require('./engine.cjs');
const db=path.resolve(__dirname,'../data'),root=path.dirname(db),file=path.join(db,'preferences.json');
const windows=process.platform==='win32';
const adapterOwners={ob:'q'};
const oldFamilyFolders={Qwen:'Qwen-Image-2.1',Krea:'Krea-2'};
const defaults={backend:'vulkan',idle:10,ram:8,vram:3,tile:'auto',batch:true};
const projections=[{id:'mmq',family:'Qwen',kind:'text',name:'Qwen3-VL 8B 视觉投影'}];
const find=id=>catalog.find(m=>m.id===id)||projections.find(m=>m.id===id);
let settings={dirs:{},files:{},lora:{},versions:{},hidden:{},perf:{...defaults}};
const pref=()=>({...settings.perf});
const safePath=s=>typeof s==='string'&&path.isAbsolute(s)&&!s.startsWith('\\\\')&&!s.startsWith('//')&&!s.includes('\0')&&path.parse(s).root!==path.resolve(s);
const validPerf=p=>{
 const opts={};for(const [k,list] of Object.entries({backend:['vulkan','cuda'],idle:[0,5,10,30,-1],ram:[4,6,8,10,12,16],vram:[1,2,3,4,6],tile:['auto','512','768','off'],batch:[true,false]}))opts[k]=list.includes(p?.[k])?p[k]:defaults[k];return opts
};
async function init(){
 try{
  const saved=JSON.parse(await io.readFile(file,'utf8'));
  for(const key of ['dirs','files','lora'])for(const [k,v] of Object.entries(saved[key]||{})){
   if(typeof v!=='string'||!(key==='lora'?(find(k)?.align||Object.hasOwn(oldFamilyFolders,k)):find(k)))continue;
   const full=path.resolve(root,v);if(safePath(full))settings[key][k]=full
  }
  for(const m of [...catalog,...projections].filter(supportsVersions)){
   if(Array.isArray(saved.hidden?.[m.id]))settings.hidden[m.id]=saved.hidden[m.id].filter(v=>typeof v==='string').map(v=>path.resolve(root,v)).filter(safePath);
   const list=saved.versions?.[m.id],all=Array.isArray(list)?list.filter(p=>typeof p==='string').map(p=>path.resolve(root,p)).filter(safePath):[];
   if(settings.files[m.id])all.push(settings.files[m.id]);
   settings.versions[m.id]=all.filter((v,i)=>all.findIndex(val=>samePath(val,v))===i)
  }
  if(safePath(saved.comfy))settings.comfy=saved.comfy;
  settings.perf=validPerf(saved.perf)
 }catch(e){if(e.code!=='ENOENT')console.warn('preferences',e.message)}
}
async function modify(section,id,value){
 const next=structuredClone(settings);if(section==='perf')next.perf=validPerf(value);else if(value)next[section][id]=value;else delete next[section][id];
 await persist(next)
}
async function persist(next){
 const saved=structuredClone(next);
 for(const set of [saved.versions,saved.hidden])for(const [k,all] of Object.entries(set))set[k]=all.map(v=>v.startsWith(root+path.sep)?path.relative(root,v):v);
 for(const key of ['dirs','files','lora'])for(const [k,v] of Object.entries(saved[key]))if(v.startsWith(root+path.sep))saved[key][k]=path.relative(root,v);
 const temp=file+'.tmp';await io.writeFile(temp,JSON.stringify(saved));await io.rename(temp,file);settings=next
}
const isCustom=id=>!!settings.files[id];
const adapters=(m,dirs)=>settings.lora[m.id]||path.join(dirs.lora,m.folder);
const folder=(m,dirs)=>{
 if(m.kind==='outpaint')return adapters(find(adapterOwners[m.id]),dirs);
 return settings.dirs[m.id]||(m.align?path.join(dirs.main,m.folder):dirs[m.kind])
};
// Prefer the versioned directory. For upgrades, accept only the precise legacy
// standard file, never other adapters or another version's scans. No files move.
function standardPath(m,dirs){
 const name=m.parts?.[0]?.local||m.id+'.gguf',dir=folder(m,dirs),target=path.join(dir,name);
 if(!m.align&&m.kind!=='outpaint')return target;
 if(m.align&&settings.dirs[m.id]||m.kind==='outpaint'&&settings.lora[adapterOwners[m.id]])return target;
 if(fs.existsSync(target))return target;
 const old=m.align?[dirs.main]:[settings.dirs[m.id],settings.lora[m.family],path.join(dirs.lora,oldFamilyFolders[m.family])];
 for(const from of old){
  if(!from||samePath(dir,from))continue;
  const f=path.join(from,name);
  try{const st=fs.lstatSync(f);if(st.isFile()&&st.size===m.size)return f}catch{}
 }
 return target
}
const fileOf=(m,dirs)=>settings.files[m.id]||standardPath(m,dirs);
const projector=(m,dirs)=>m.family==='Qwen'&&/\.gguf$/i.test(fileOf(find(m.needs[1]),dirs))?'mmq':null;
const supported=m=>m.id==='pev'?['.gguf']:['pht','phi'].includes(m.id)?['.txt']:!m.parts?['.gguf']:m.kind==='main'||m.kind==='text'?['.safetensors','.sft','.gguf']:['.safetensors','.sft'];
const statKey=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
const memo=new Map();
async function inspect(m,target,st){
 if(!st)throw Error('找不到文件，请重新选择');
 const ext=path.extname(target).toLowerCase();if(!supported(m).includes(ext))throw Error('该组件接受 '+supported(m).join('、')+' 文件');
 const key=statKey(st);if(memo.get(target)?.key===key&&memo.get(target).id===m.id)return memo.get(target).format;
 const fd=await io.open(target,'r');let format;
 try{
  const head=Buffer.alloc(24);await fd.read(head,0,24,0);
if(ext==='.txt'){
   if(st.size<20||st.size>250000||!(await io.readFile(target,'utf8')).includes('rewritten_prompt'))throw Error('请使用对应 PE 模型的 system_prompt.txt');
   format='TXT'
  }else if(ext==='.gguf'){
   const version=head.readUInt32LE(4),count=head.readBigUInt64LE(8);
   if(head.toString('ascii',0,4)!=='GGUF'||![2,3].includes(version)||count<1n||count>1000000n||head.readBigUInt64LE(16)>1000000n||st.size<1024)throw Error('GGUF 文件头无效或文件不完整，请选择完整的 GGUF v2 / v3 权重');
   if(/-\d{5}-of-\d{5}\.gguf$/i.test(target))throw Error('当前只接受单文件 GGUF，请选择完整的单文件量化版');
   format='GGUF v'+version
  }else{
   const n=Number(head.readBigUInt64LE(0));
   if(!Number.isSafeInteger(n)||n<8||n>64*1024*1024||n+8>=st.size)throw Error('Safetensors 文件头无效或文件不完整');
   const data=Buffer.alloc(n);if((await fd.read(data,0,n,8)).bytesRead!==n)throw Error('读取模型文件头失败');
   const obj=JSON.parse(data.toString('utf8')),names=Object.keys(obj).filter(k=>k!=='__metadata__');
   let end=0;
   for(const name of names){const q=obj[name]?.data_offsets;if(!Array.isArray(q)||q.length!==2||!q.every(a=>Number.isSafeInteger(a)&&a>=0)||q[0]>q[1]||q[1]+8+n>st.size)throw Error('模型张量位置异常，文件可能未下载完整');end=Math.max(end,q[1])}
   if(!end||end+n+8!==st.size)throw Error('模型数据不完整或有多余数据');
   if(m.kind==='outpaint'){
    if(st.size!==m.size||obj.__metadata__?.source_file!==m.parts[0].local.replace('_comfyui_bf16',''))throw Error('请选择 '+m.parts[0].local+' 对应的专用权重');
   }else if(names.some(k=>/lora_(down|up|a|b)[._]/i.test(k)))throw Error('检测到 LoRA，请放入对应系列的 LoRA 目录');
   if(m.kind==='matte'){
    if(!obj['decoder.pyramid_necks.0.weight']||!obj['decoder.conv_out1.weight']||
      !!obj['bb.layer.0.mlp.gate_proj.weight']!==(m.id==='blite')||
      obj['bb.embeddings.cls_token']?.shape?.[2] !== (m.id==='blite'?384:1024))throw Error('请选择匹配的 BiRefNet v2 单文件权重。');
    const shapeHash=require('node:crypto').createHash('sha256').update(JSON.stringify(names.sort().map(k=>[k,obj[k].shape]))).digest('hex');
    const expected=m.id==='blite'?'e10d72c3ed4cf0bb2d89fff2675d5bf10cf7e8811fb9868277b8a0a9088be06d':'d1c254b5f23a3122b09b1b6cc7ef932de5e86c0c2d9301b9c5cea4e12ee3c162';
    if(shapeHash!==expected)throw Error('抠图权重不完整或结构不兼容。')
   }
   format='Safetensors' 
  }
 }catch(e){if(e instanceof SyntaxError)throw Error('无法读取模型元数据');throw e}finally{await fd.close()}
 memo.set(target,{key,id:m.id,format});return format
}
async function describe(m,dirs,cache){
 const dest=fileOf(m,dirs),custom=isCustom(m.id),dir=folder(m,dirs),p={path:dest,dir,custom,basename:path.basename(dest),format:'',present:false,ok:false,verified:false,size:0};
 const st=await regular(dest);if(!st)return p;
 p.present=true;p.size=st.size;
 if(custom){try{p.format=await inspect(m,dest,st);p.ok=!(m.kind==='outpaint'&&cache.get(dest)?.fp===statKey(st)&&cache.get(dest).ok===false)}catch(e){p.issue=e.message}}
 else if(m.parts){
  const hit=cache.get(dest);const valid=hit?.fp===statKey(st)&&hit.sha===m.parts[0].sha?hit.ok:null;
  p.ok=st.size===m.size&&valid!==false;p.verified=valid===true;p.format=path.extname(dest).toLowerCase()==='.gguf'?'GGUF':'Safetensors'
 }
 return p
}
async function loraFiles(m,dirs){
 const base=adapters(m,dirs),found=[],seen=new Set(),reserved=['ob'].flatMap(id=>pathsOf(find(id),dirs));
 async function walk(folder,prefix,depth){
  if(depth>16||found.length>=10000)return;
  let items;try{items=await io.readdir(folder,{withFileTypes:true})}catch(e){if(e.code==='ENOENT')return;throw e}
  for(const it of items){
   if(it.isSymbolicLink()||it.name.startsWith('.'))continue;
   const dest=path.join(folder,it.name),name=prefix+it.name;
   if(it.isDirectory())await walk(dest,name+'/',depth+1);
   else if(it.isFile()&&/\.(safetensors|sft|gguf)$/i.test(it.name)){
    const k=dest.toLowerCase();
    if(/^krea2_anypaint_rank32\.safetensors$/i.test(it.name)||seen.has(k)||reserved.some(f=>samePath(f,dest)))continue;
    const official=['ob'].find(id=>find(id).parts[0].local.toLowerCase()===it.name.toLowerCase());
    if(official)continue;
    const dedicated=/^p_q_image_2\.1_outpaint_/i.test(it.name);
    if(dedicated&&(m.family!=='Qwen'||/^p_q_image_2\.1_outpaint_(6step|8step|6_step|8_step)/i.test(it.name)||m.id!=='q'||/outpaint_turbo/i.test(it.name)))continue;
    const st=await regular(dest);if(st?.size>0){found.push({name,dedicated,path:dest,size:st.size,fp:statKey(st)});seen.add(k)}
   }
  }
 }
 await walk(base,'',0);
 return found.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
}
async function configure(v,dirs){
 const {id,op}=v,m=find(id);if(!m)throw Error('未知模型组件');
 if(supportsVersions(m)&&['version-add','version-set','version-forget','file','unbind'].includes(op)){
  if(op==='unbind')v={...v,path:settings.files[id]};
  return variantAction(m,v,dirs)
 }
 if(op==='unbind')return modify('files',id,null);
 const raw=String(v.path||'').trim().replace(/^"(.*)"$/,'$1');if(!safePath(raw))throw Error('请指定本机的完整路径');
 const dest=path.resolve(raw);
 if(op==='file'){
  await inspect(m,dest,await regular(dest));
  return modify('files',id,dest)
 }
 if(!['dir','lora'].includes(op)||op==='lora'&&!m.align)throw Error('无效目录选项');
 await io.mkdir(dest,{recursive:true});if(!(await io.stat(dest)).isDirectory())throw Error('请选择文件夹');
 if(op==='lora'||m.kind==='outpaint')return modify('lora',adapterOwners[m.id]||m.id,dest);
 return modify('dirs',m.id,dest)
}
const supportsVersions=m=>!!m;
const normKey=s=>windows?s.toLowerCase():s;
const samePath=(x,y)=>!!x&&!!y&&normKey(x)===normKey(y);
function pathsOf(m,dirs){
 const official=standardPath(m,dirs);
 const list=[official,...settings.versions[m.id]||[]];
 if(settings.files[m.id])list.push(settings.files[m.id]);
 // Never infer a model family from arbitrary files in a shared or external directory.
 if(m.kind==='main'&&m.folder&&samePath(folder(m,dirs),path.join(dirs.main,m.folder))){
  const base=folder(m,dirs);
  try{
   const hidden=settings.hidden[m.id]||[];
   for(const f of fs.readdirSync(base,{withFileTypes:true})){
    if(!f.isFile()||f.name.startsWith('.')||!supported(m).includes(path.extname(f.name).toLowerCase()))continue;
    if(catalog.some(v=>v.parts[0].local.toLowerCase()===f.name.toLowerCase())||/^p_q_image_2\.1_outpaint_/i.test(f.name))continue;
    const full=path.join(base,f.name);
    if(!hidden.some(p=>samePath(p,full)))list.push(full)
   }
  }catch(e){if(e.code!=='ENOENT')console.warn('模型目录扫描失败',e.message)}
 }
 return list.filter((s,i)=>list.findIndex(f=>samePath(f,s))===i)
}
function knownVersion(id,dirs,value){
 const m=find(id);
 if(!supportsVersions(m))throw Error('不支持多版本管理');
 const dest=pathsOf(m,dirs).find(p=>samePath(p,value));
 if(!dest)throw Error('版本列表已更新，请刷新后重试');
 return dest
}
async function versions(m,dirs,p,cache){
 if(!supportsVersions(m))return;
 const items=[],current=fileOf(m,dirs),list=pathsOf(m,dirs);
 for(const [i,target] of list.entries()){
  const standard=i===0&&!!m.parts,active=samePath(target,current),custom=!standard||active&&isCustom(m.id);
  if(!m.parts&&!i&&!settings.versions[m.id]?.some(x=>samePath(x,target))&&!samePath(settings.files[m.id],target))continue;
  const internal=path.join(root,'models',require('./engine.cjs').keys[m.kind]);
  const item={legacy:standard&&!samePath(path.dirname(target),folder(m,dirs)),external:!normKey(target).startsWith(normKey(internal+path.sep)),path:target,name:path.basename(target),active,standard:standard&&!custom,ok:false,present:false,size:0};
  try{
   const st=await regular(target);
   if(!st){
    if(standard&&!custom)continue;
    item.issue='原文件不存在'
   }else{
    item.present=true;item.size=st.size;item.fp=statKey(st);
    if(custom){item.format=await inspect(m,target,st);item.ok=true}
    else{
     const hit=cache.get(target);
     item.format=({'.gguf':'GGUF','.json':'JSON','.txt':'TXT'})[path.extname(target).toLowerCase()]||'Safetensors';
     item.ok=st.size===m.size&&!(hit?.fp===statKey(st)&&hit.ok===false);
     if(!item.ok)item.issue='大小或校验不匹配'
    }
   }
  }catch(e){item.issue=e.message}
  items.push(item)
 }
 p.versions=items.sort((a,b)=>Number(b.active)-Number(a.active));
}
async function fallbackVersion(m,next,candidates,skip){
 for(const alt of candidates){
  if(samePath(alt,skip))continue;
  try{await inspect(m,alt,await regular(alt));next.files[m.id]=alt;return true}catch{}
 }
 return false
}
async function purge(m,dirs,file,fp){
 if(typeof file!=='string'||!safePath(file)||!supported(m).includes(path.extname(file).toLowerCase()))throw Error('请重新选择要删除的模型文件');
 const dest=knownVersion(m.id,dirs,file);
 const next=structuredClone(settings);
 // Only clear bindings that point to this exact file. Other versions stay available.
 for(const item of [...catalog,...projections]){
  const id=item.id,active=samePath(fileOf(item,dirs),dest);
  if(next.versions[id])next.versions[id]=next.versions[id].filter(p=>!samePath(p,dest));
  if(!active)continue;
  delete next.files[id];
  const def=standardPath(item,dirs);
  if(!item.parts||samePath(def,dest)||(await regular(def).catch(()=>null))?.size!==item.size){
   await fallbackVersion(item,next,pathsOf(item,dirs).filter(p=>!samePath(p,def)),dest)
  }
 }
 const stat=await regular(dest);
 if(!stat||!fp||fp!==statKey(stat))throw Error('模型文件已变动，请刷新列表后重新确认');
 await io.unlink(dest);memo.delete(dest);
 try{await persist(next)}catch{settings=next;throw Error('文件已删除，默认设置写入失败。请检查目录权限并刷新列表。')}
}
async function variantAction(m,v,dirs){
 const id=m.id,next=structuredClone(settings),standard=standardPath(m,dirs);
 const row=next.versions[id]||[];
 const add=f=>{if(!row.some(e=>samePath(e,f)))row.push(f)};
 if(next.files[id])add(next.files[id]);
 if(v.op==='file'||v.op==='version-add'){
  const paths=v.op==='file'?[v.path]:v.paths;
  if(!Array.isArray(paths)||!paths.length||paths.length>128)throw Error('一次可添加 1 至 128 个文件');
  const already=await regular(standard).catch(()=>null);
  let first;
  for(let raw of paths){
   raw=String(raw).trim().replace(/^"(.*)"$/,'$1');
   if(!safePath(raw))throw Error('请输入完整的本机路径');
   const dest=path.resolve(raw);
   if(!m.parts||!samePath(dest,standard)||already?.size!==m.size){
    const exact=catalog.find(x=>x.id!==id&&x.parts[0].local.toLowerCase()===path.basename(dest).toLowerCase());
    const baseName=path.basename(dest).toLowerCase();
    if(m.pe&&((['pet','pht'].includes(m.id)&&baseName.includes('i2i'))||(['pei','phi','pev'].includes(m.id)&&baseName.includes('t2i'))||(/mmproj/.test(baseName)&&m.id!=='pev')))throw Error('请选择与 '+m.name+' 一致的文件');
    if(exact)throw Error('「'+path.basename(dest)+'」属于 '+exact.name+'，请选择对应模型');
    try{await inspect(m,dest,await regular(dest))}catch(e){throw Error(path.basename(dest)+' · '+e.message)}
    next.hidden[id]=(next.hidden[id]||[]).filter(p=>!samePath(p,dest));add(dest)
   }
   first=first||dest
  }
  if(v.op==='file'||(!next.files[id]&&(!m.parts||already?.size!==m.size))){
   if(m.parts&&samePath(first,standard)&&already?.size===m.size)delete next.files[id];else next.files[id]=first
  }
 }else{
  const dest=knownVersion(id,dirs,v.path);
  const managed=!!m.parts&&samePath(dest,standard)&&!samePath(settings.files[id],dest);
  if(v.op==='version-set'){
   const stat=await regular(dest);
   if(!stat)throw Error('文件已移动，请重新添加');
   if(managed){
    if(stat.size!==m.size)throw Error('标准模型文件大小不匹配');
    delete next.files[id]
   }else{await inspect(m,dest,stat);next.files[id]=dest}
  }else if(v.op==='version-forget'||v.op==='unbind'){
   if(managed)throw Error('请选择已关联的外部版本');
   if(m.kind==='main'&&samePath(path.dirname(dest),path.join(dirs.main,m.folder))) (next.hidden[id]??=[]).push(dest);
   if(samePath(next.files[id],dest))delete next.files[id];
   const index=row.findIndex(p=>samePath(p,dest));if(index>=0)row.splice(index,1);
   if(samePath(currentVersion(m,dirs),dest)&&(!m.parts||(await regular(standard).catch(()=>null))?.size!==m.size)){
    await fallbackVersion(m,next,pathsOf(m,dirs).filter(p=>!samePath(p,dest)),standard)
   }
  }else throw Error('未知版本操作')
 }
 next.versions[id]=row;await persist(next)
}
function currentVersion(m,dirs){return fileOf(m,dirs)}
function choose(v,dirs){
 const m=find(v.id);if(!m)throw Error('未知组件');
 const browse=v.op==='file'||v.op==='multi',base=v.op==='lora'?adapters(m,dirs):folder(m,dirs);
 return require('./shell.cjs').choose(base,supported(m).map(s=>'*'+s).join(';'),browse,v.op==='multi')
}

async function setComfy(dir,matte=false){
 const next=structuredClone(settings);
 if(dir){if(!safePath(dir))throw Error('需要本地 ComfyUI 根目录');await require('./enhance.cjs').locate(dir,matte);next.comfy=dir}
 else delete next.comfy;
 await persist(next)
}
module.exports={standardPath,comfyDir:()=>settings.comfy||'',setComfy,versions,knownVersion,purge,supportsVersions,samePath,init,find,pref,performance:value=>modify('perf',null,value),isCustom,folder,fileOf,adapters,loraFiles,statKey,configure,choose,describe,projector,projections,inspect};

