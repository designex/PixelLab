'use strict';
const {spawn}=require('node:child_process'),fs=require('node:fs'),io=fs.promises,os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {catalog,regular}=require('./engine.cjs');
const Expansion=require('./expansion.js');
const sampling=require('./samplers.js'),pe=require('./enhance.cjs');
const models=require('./models.cjs'),resident=require('./resident.cjs');
const {find,fileOf,adapters}=models;
const runtime=path.resolve(__dirname,'../runtime/sd'),exe=path.join(runtime,'sd-cli.exe');
const normal=f=>f.split(path.sep).join('/');
const MAX_EDGE=16384,MAX_PIXELS=72000000;
function fail(msg,missing=[]){const e=new Error(msg);e.missing=missing;throw e}
function component(k){
 const m=find(k);if(!m?.needs)fail('没有这个模型');return m
}
async function hashFile(p,onProgress){
 const h=crypto.createHash('sha256');let done=0;
 for await(const bytes of fs.createReadStream(p,{highWaterMark:4*1024*1024})){done+=bytes.length;h.update(bytes);onProgress?.(done)}
 return h.digest('hex')
}
const hashCache=new Map(),fingerprint=models.statKey;
// A successful SHA-256 check is reusable while the catalog digest, file
// identity, absolute path, length, modification and change timestamps match.
const receipts=path.resolve(__dirname,'../data/verified');
async function remember(target,sha,prior=null){
 const st=await regular(target);if(!st||prior&&prior!==fingerprint(st))fail('校验时文件已变化，请刷新后重试');
 const hit={fp:fingerprint(st),sha,ok:true};hashCache.set(target,hit);
 try{
  await io.mkdir(receipts,{recursive:true});
  const dst=path.join(receipts,sha+'.json'),tmp=dst+'.tmp';
  await io.writeFile(tmp,JSON.stringify({...hit,target}));await io.rename(tmp,dst)
 }catch{}
}
async function restoreChecks(){
 for(const m of catalog){
  const sha=m.parts[0].sha;
  try{
   const hit=JSON.parse(await io.readFile(path.join(receipts,sha+'.json'),'utf8'));
   if(hit.sha===sha&&hit.ok===true&&typeof hit.target==='string'&&typeof hit.fp==='string')hashCache.set(hit.target,hit)
  }catch{}
 }
}
async function inventory(dirs){
 const parts={},loras={},loDirs={},warnings=[];
 for(const m of [...catalog,...models.projections]){
  try{parts[m.id]=await models.describe(m,dirs,hashCache);await models.versions(m,dirs,parts[m.id],hashCache)}
  catch(e){parts[m.id]={path:fileOf(m,dirs),dir:models.folder(m,dirs),present:false,ok:false,issue:e.message,custom:models.isCustom(m.id)};warnings.push('无法读取 '+parts[m.id].path)}
  if(m.align){
   loDirs[m.id]=adapters(m,dirs);
   try{loras[m.id]=await models.loraFiles(m,dirs)}
   catch{loras[m.id]=[];warnings.push('无法读取 '+loDirs[m.id])}
  }
 }
 return {parts,loras,warnings,loDirs}
}
function recipe(v){
 if(v.krea!=null)require('./krea.js').validate(v);
 const m=component(v.key),sr=v.mode==='sr',edit=v.mode==='edit';
 const matte=v.mode==='matte';
 if(!['gen','sr','edit','matte'].includes(v.mode)||matte!==(m.kind==='matte')||sr!==(m.kind==='sr'))fail('请确认当前模式与模型匹配');
 if(edit&&!['q','qt'].includes(v.key))fail('该模型没有图生图流程');
 if(v.pe&&(!['q','qt'].includes(v.key)||sr))fail('PE 只支持 Qwen-Image-2.1 系列');
 if('inpaint' in v||'repair' in v)fail('旧版处理请求已停用，请重新打开 PixelLab');
 if(v.expand&&(!edit||v.key!=='q'))fail('图片扩展需要 Qwen-Image-2.1 标准版');
 if(v.expand){
  const b=Expansion.budget(v.w,v.h);
  if(b.blocked)fail('扩图已拦截。对齐后单边不能超过 2752 px，总像素不能超过 4,300,800。请缩小画布。');
  if(b.warn&&v.confirmSize!==b.W+'x'+b.H)fail('请确认大尺寸扩图的内存及显存风险');
  if(!Expansion.valid(v.box,v.w,v.h))fail('扩图位置或边距无效，请重新调整画布');
  if(v.inputs!==undefined||v.pe||v.neg||typeof v.scene!=='string'||v.scene.length>2048||
    v.prompt!==Expansion.instruction(v.scene)||Object.entries(Expansion.profile(v.key)).some(([k,x])=>v[k]!==x))
   fail('请使用 P-Q-Image-2.1-Outpaint 匹配的单张灰底参考图、指令和采样方案')
 }
 if(v.inputs!==undefined){
  if(!edit||!Array.isArray(v.inputs)||v.inputs.length<1||v.inputs.length>sampling.limits[v.key]||v.inputs.some(n=>!Number.isSafeInteger(n)||n<25||n>360000000))fail('参考图数量或大小与当前模型不匹配');
  for(const hit of String(v.prompt).matchAll(/<image(\d+)>/gi))if(+hit[1]<1||+hit[1]>v.inputs.length)fail('提示词中有失效的参考图编号')
 }
 for(const n of [v.w,v.h])if(!Number.isInteger(n)||n<1||n>MAX_EDGE)fail('目标单边尺寸必须为 1 至 16,384 像素');
 if(v.originalEdit!==undefined){
  const ack=v.originalEdit;
  if(!edit||v.expand||!v.inputs||ack?.output!==v.w+'x'+v.h||!Array.isArray(ack.refs)||ack.refs.length!==v.inputs.length)fail('图生图尺寸已变化，请重新确认')
 }
 if(edit&&!v.expand&&Expansion.budget(v.w,v.h).blocked&&!v.originalEdit)fail('图生图输出过大，请确认继续或等比缩放');
 if(v.w*v.h>MAX_PIXELS)fail('输出超过 7,200 万像素上限');
 if(matte){
  if(v.pe||v.expand||v.inputs||v.gpu!=null&&typeof v.gpu!=='boolean')fail('抠图参数无效');
  return m
 }
 if(sr){
  if(![1,2,4].includes(v.factor)||!Number.isInteger(v.strength)||v.strength<0||v.strength>8)fail('无效的放大参数')
 }else{
  sampling.validate(v);
  if(typeof v.prompt!=='string'||!v.prompt.trim()||v.prompt.length>4096||v.prompt.includes('\0'))fail('请填写有效的提示词');
  if(!Number.isInteger(v.seed)||v.seed<0||v.seed>4294967295||!Number.isInteger(v.steps)||v.steps<1||v.steps>100||typeof v.cfg!=='number'||!(v.cfg>=1&&v.cfg<=15))fail('生成参数超出范围');
  if(!Array.isArray(v.loras)||v.loras.length>5||new Set(v.loras.map(l=>l.name)).size!==v.loras.length||v.loras.some(l=>typeof l.name!=='string'||!Number.isFinite(l.weight)||Math.abs(l.weight)>2))fail('请检查 LoRA 名称和权重');
  if(v.expand&&!v.loras.some(l=>l.weight!==0))fail('请选择扩图 LoRA 并使用非零权重',['lora']);
 }
 return m
}
function buildArgs(v,dirs){
 const m=recipe(v);if(m.kind!=='sr')fail('该流程需要常驻推理引擎');
 const ref=id=>normal(fileOf(find(id),dirs)),prefs=models.pref();
 const args=['-M','dgl','--script',path.join(__dirname,'graphs',v.key+'.dgl'),'--autodl','off','--log-level','info','--max-vram',String(-prefs.vram),'--max-ram',String(Math.max(1,Math.floor(os.totalmem()/1073741824-prefs.ram)))];
 for(const [k,val] of Object.entries({output_path:'output.png',input_path:'input.png',dit_path:ref(v.key),vae_path:ref('vs'),upscale_factor:v.factor,creativity:v.strength}))args.push('--dgl-arg',k+'='+val);
 return args
}
let state={busy:false,percent:0,stage:''},active,session,lastJob;
const cancelled=new Set();
const checkJob=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id);
// The UI owns a fresh token for each operation, including every round of
// an expansion. Never target a process by a filename or a client-supplied PID.
async function interrupt(id){
 if(!checkJob(id))fail('无效任务');
 if(!cancelled.has(id)){
  cancelled.add(id);setTimeout(()=>cancelled.delete(id),120000).unref()
 }
 const job=session;
 if(job&&job.id===id){
  job.ctrl.abort();
  if(!job.req.complete)job.req.destroy();
  if(active)active.kill('SIGKILL');
  await Promise.all([resident.close(true),job.finished])
 }else if(!job&&lastJob===id)await resident.close(true);
 for(const [key,t] of requests)if(t.job===id&&t.done){
  clearTimeout(t.expires);requests.delete(key);await clean(t.dir)
 }
 return {interrupted:true}
}
const progress=()=>({...state});
function report(n,s){state.percent=Math.min(100,Math.max(state.percent,Math.floor(n)));state.stage=s}
async function verify(v,dirs,signal){
 const m=recipe(v),inv=await inventory(dirs);
 if(v.versionPath!==undefined){
  if(v.mode!=='gen'||typeof v.versionPath!=='string')fail('模型文件选择无效');
  const picked=inv.parts[m.id]?.versions?.find(a=>a.path===v.versionPath&&a.ok);
  if(!picked)fail('所选模型文件已变动，请重新选择',[m.id]);
  inv.parts[m.id]={...picked,basename:picked.name,custom:!picked.standard}
 }
 const vision=v.mode==='edit'?models.projector(m,dirs):null;
 const extra=v.pe?pe.needs(v.mode,inv.parts[v.mode==='gen'?'pet':'pei'].path):[];
 const recommended=v.expand?Expansion.adapter(v.key):null;
 const index=recommended?v.loras.findIndex(l=>l.name===find(recommended).parts[0].local):-1;
 const adapter=index>=0?recommended:null;
 const ids=[...m.needs,...(adapter?[adapter]:[]),...(vision?[vision]:[]),...extra];
 const missing=ids.filter(id=>!inv.parts[id]?.ok);
 if(missing.length)fail('下列文件缺失或格式与校验有误',missing);
 const files=['sr','matte'].includes(v.mode)?[]:v.loras.map((l,i)=>
  i===index?{path:inv.parts[adapter].path}:inv.loras[m.id].find(f=>f.name===l.name&&(v.expand||!f.dedicated)));
 if(files.some((f,i)=>f&&files.slice(0,i).some(prev=>prev&&models.samePath(prev.path,f.path))))fail('同一 LoRA 只能加载一次',['lora']);
 if(files.some(f=>!f))fail('已选 LoRA 文件有变动，请重新扫描并选择',['lora']);
 if(v.pe&&!/\.gguf$/i.test(inv.parts[extra[0]].path)){
  try{await pe.locate(models.comfyDir())}catch(e){fail(e.message,['comfy'])}
 }
 if(!await regular(v.mode==='matte'?path.join(__dirname,'matte.py'):v.mode==='sr'?exe:resident.binary))fail('推理程序缺失，请完整解压安装包');
 const total=ids.reduce((n,id)=>n+inv.parts[id].size,0),keys=[m.id];let done=0;
 for(const key of ids){
  signal?.throwIfAborted();
  const entry=find(key),target=inv.parts[key].path,st=await regular(target);
  if(!st)fail('文件缺失',[key]);
  const fp=fingerprint(st),old=hashCache.get(target);
  if((key===adapter||!inv.parts[key].custom)&&(old?.fp!==fp||!old.ok||old.sha!==entry.parts[0].sha)){
   const sha=await hashFile(target,n=>{signal?.throwIfAborted();report(2+20*(done+n)/total,'首次校验 · '+entry.name)});
   if(sha!==entry.parts[0].sha){hashCache.set(target,{fp,sha:entry.parts[0].sha,ok:false});fail('SHA-256 校验失败，请检查文件是否损坏',[key])}
   await remember(target,sha,fp)
  }
  if(key===adapter)files[index].fp=fp;
  keys.push([target,fp]);done+=st.size
 }
 for(const [i,f] of files.entries())keys.push([f.path,f.fp,v.loras[i].weight]);
 return {fingerprint:JSON.stringify(keys),files,vision,mainPath:inv.parts[m.id].path,modelFile:inv.parts[m.id].basename}
}
function inputCheck(buffer,v){
 if(buffer.length<24||buffer.readUInt32BE(0)!==0x89504e47||buffer.readUInt32BE(4)!==0x0d0a1a0a)fail('请输入 PNG 图像');
 const w=buffer.readUInt32BE(16),h=buffer.readUInt32BE(20),m=component(v.key);
 const k=v.mode==='sr'?v.factor:1;
 const size=v.expand?Expansion.budget(v.w,v.h):null;
 const W=size?size.W:!m.align?v.w:Math.ceil(v.w/m.align)*m.align,H=size?size.H:!m.align?v.h:Math.ceil(v.h/m.align)*m.align;
 if(w*k!==W||h*k!==H)fail('图像尺寸与请求不匹配，请重新选择')
}
function worker(v,dirs,cwd){
 const args=buildArgs(v,dirs),sr=true;
 return new Promise((ok,no)=>{
  const exeChild=spawn(exe,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false});
  active=exeChild;let errors='',samples=0,tail='',phase='load';
  const tiles=v.key==='sr'?Math.ceil(Math.max(0,v.w-1024)/768+1)*Math.ceil(Math.max(0,v.h-1024)/768+1):1;
  function log(chunk){
   const lines=(tail+chunk).split(/[\n\r]/g);tail=lines.pop().slice(-1500);
   for(const line of lines){
    if(/\berror\b|fail|invalid|\[E\]|out of memory/i.test(line))errors=(errors+line+' ').slice(-800);
    if(/load.*(tensor|model|weight)/i.test(line)&&state.percent<35)report(30,'加载模型');
    if(/encoding prompt|encode.prompt|text encod/i.test(line)&&state.percent<40)report(38,'准备输入');
    const match=line.match(/\b(\d+)\s*\/\s*(\d+)\b/);
    if(sr){
     const tile=(frac,label)=>report(35+57*(Math.min(samples,tiles-1)+frac)/tiles,label+(tiles>1?' · '+Math.min(samples+1,tiles)+' / '+tiles:''));
     if(/loading tensors completed/i.test(line)&&phase==='load'){phase='encode';tile(0,'编码原图')}
     if(/vae_encode completed/i.test(line)){phase='sample';tile(.25,'准备放大')}
     if(/sampling started/i.test(line)){phase='sample';tile(.31,'模型放大中')}
     if(/(sampling|sample) (took|finished|completed)/i.test(line)){phase='decode';tile(.73,'还原图像')}
     if(match&&+match[2]>0&&+match[1]<=+match[2]){
      const f=+match[1]/+match[2];
      if(/MB\/s|GB\/s|tensors from/i.test(line)){if(state.percent<35)report(25+9*f,'加载权重')}
      else if(phase==='encode')tile(.24*f,'编码原图');
      else if(phase==='sample')tile(.31+.40*f,'模型放大中');
      else if(phase==='decode')tile(.73+.26*f,'还原图像')
     }
     if(/vae_decode completed/i.test(line)){
      samples=Math.min(tiles,samples+1);phase='encode';
      if(samples<tiles)tile(0,'编码原图');else report(92,'合并放大结果')
     }
    }else{
     if(/sampling started|running sampler/i.test(line)){phase='sample';report(42,'采样中')}
     if(match&&+match[2]>0&&+match[1]<=+match[2]){
      const n=+match[1],total=+match[2];
      if(phase==='sample'&&total===v.steps&&!/MB\/s|GB\/s|tensors from/i.test(line))report(43+43*n/total,'采样 · '+n+' / '+total);
      else if(state.percent<36)report(25+10*n/total,'加载权重')
     }
     if(/(sampling|sample) (took|finished|completed)/i.test(line)){phase='decode';report(87,'解码图像')}
    }


    if(/saving image|image saved|output_path:/i.test(line))report(93,'写入临时结果')
   }
  }
  for(const pipe of [exeChild.stdout,exeChild.stderr]){pipe.setEncoding('utf8');pipe.on('data',log)}
  exeChild.on('error',e=>no(Error('无法启动推理引擎，'+e.message)));
  exeChild.on('close',code=>{
   active=null;
   if(code===0)return ok();
   if((code>>>0)===0xc0000135)return no(Error('运行库缺失，请安装 Microsoft Visual C++ 2015–2022 x64 运行库并更新显卡驱动。'));
   if(/out of memory|allocat.*fail|out_of_device/i.test(errors))return no(Error('显存或内存不足，请降低尺寸或倍率后重试。'));
   no(Error('推理失败（'+code+'） · '+(errors.trim().slice(-250)||tail.trim().slice(-180)||'请检查显卡驱动、可用内存及 LoRA 兼容性')))
  })
 })
}
const requests=new Map();
const clean=async dir=>{if(dir)await io.rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>{})};
async function collect(id,res){
 const task=requests.get(id);
 if(!task)fail('结果已过期，请重新处理');
 task.last=Date.now();
 if(task.done&&task.enhanced&&!task.error){
  res.writeHead(202,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({pending:true,enhanced:task.enhanced}));delete task.enhanced;return
 }
 if(!task.done){
  res.writeHead(202,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({pending:true}));return
 }
 requests.delete(id);clearTimeout(task.expires);
 if(task.error)throw task.error;
 try{
  res.setHeader('X-PixelLab-Run',encodeURIComponent(JSON.stringify(task.details)));res.setHeader('Content-Type','image/png');res.setHeader('Content-Length',task.size);
  await require('node:stream/promises').pipeline(fs.createReadStream(task.result),res)
 }finally{await clean(task.dir)}
}
async function unpack(v,work,signal){
 const data=path.join(work,'refs.bin'),stat=await io.stat(data);
 if(stat.size!==v.inputs.reduce((n,i)=>n+i,0))fail('参考图片传输不完整');
 let start=0;
 for(const [i,size] of v.inputs.entries()){
  const target=path.join(work,i?'ref'+i+'.png':'input.png');
  await require('node:stream/promises').pipeline(fs.createReadStream(data,{start,end:start+size-1}),fs.createWriteStream(target,{flags:'wx'}),{signal});
  const f=await io.open(target,'r'),buf=Buffer.alloc(24);
  try{await f.read(buf,0,24,0)}finally{await f.close()}
  const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20);
  if(buf.readUInt32BE(0)!==0x89504e47||buf.readUInt32BE(4)!==0x0d0a1a0a||w<1||h<1||Math.max(w,h)>16384||w*h>72000000)fail('图'+(i+1)+' 的分辨率或格式无效');
  if(v.originalEdit){
   if(v.originalEdit.refs[i]!==w+'x'+h)fail('图'+(i+1)+' 尺寸已变化，请重新确认')
  }else if(Expansion.budget(w,h).blocked)fail('图'+(i+1)+' 尺寸过大，请确认继续或等比缩放');
  start+=size
 }
 await io.unlink(data)
}
async function run(req,dirs,res){
 if(state.busy)fail('已有推理任务正在运行');
 const job=req.headers['x-pixellab-job']||crypto.randomUUID();
 if(!checkJob(job)||cancelled.has(job))fail('任务已中断');
 const ctrl=new AbortController(),signal=ctrl.signal;
 let finish;
 lastJob=job;session={id:job,ctrl,req,finished:new Promise(resolve=>{finish=resolve})};
 state={busy:true,percent:1,stage:'检查模型'};
 let work,task;
 try{
  let header=Buffer.alloc(0),v,handle;
  try{
   let length=0;
   for await(const chunk of req){
    signal.throwIfAborted();
    length+=chunk.length;if(length>360000000)fail('输入图像过大');
    if(!v){
     header=Buffer.concat([header,chunk]);const i=header.indexOf(10);
     if(i<0||header.length<i+25&&header.length>i+1){if(header.length>1024*1024)fail('参数过长');continue}
     if(i>64000)fail('参数过长');
     v=JSON.parse(header.subarray(0,i));recipe(v);
     work=await io.mkdtemp(path.join(os.tmpdir(),'PixelLab-'));
     if(v.mode!=='gen'){handle=await io.open(path.join(work,v.inputs?'refs.bin':'input.png'),'wx');await handle.writeFile(header.subarray(i+1))}
    }else if(handle)await handle.writeFile(chunk)
   }
  }finally{if(handle)await handle.close()}
  if(!v||!work)fail('输入不完整');
  if(v.inputs)await unpack(v,work,signal);
  else if(v.mode!=='gen'){
   const f=await io.open(path.join(work,'input.png'),'r'),buf=Buffer.alloc(24);
   try{await f.read(buf,0,24,0)}finally{await f.close()}inputCheck(buf,v)
  }
  signal.throwIfAborted();
  if(res.destroyed)return;
  const id=crypto.randomBytes(16).toString('hex');
  task={id,job,last:Date.now(),done:false};requests.set(id,task);
  res.writeHead(202,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({id}));
  const started=Date.now();
  if(v.expand&&os.freemem()<2*1024**3)throw Error('系统可用内存不足 2 GiB，已停止扩图。请释放内存后重试。');
  if(v.pe||v.mode==='sr'||v.mode==='matte'||resident.status().key&&resident.status().key!==v.key)await resident.close();
  const selection=await verify(v,dirs,signal);let details;
  signal.throwIfAborted();
  if(v.mode==='sr')report(24,'启动高清放大');
  const monitor=setInterval(()=>{if(Date.now()-task.last>180000&&!signal.aborted)interrupt(job).catch(()=>{})},15000);
  try{
   if(v.mode==='matte')details=await require('./matte.cjs').run(v,dirs,work,report,signal);
   else if(v.mode==='sr')await worker(v,dirs,work);
   else{
    if(v.pe){
     const enhanced=await pe.enhance(v,dirs,work,report,signal);
     if(enhanced){
      task.enhanced=enhanced.prompt;
      v={...v,prompt:enhanced.prompt};
      report(37,'PE 已释放，正在加载生图模型')
     }
     details=await resident.execute(v,dirs,work,selection,(n,label)=>report(37+n*.58,label),signal);
     details.peFile=enhanced.file
    }else details=await resident.execute(v,dirs,work,selection,report,signal)
   }
  }finally{clearInterval(monitor)}
  signal.throwIfAborted();
  task.details={...details,elapsedMs:Date.now()-started,modelFile:selection.modelFile};
  report(95,'检查输出图像');
  const result=path.join(work,'output.png'),st=await regular(result);
  if(!st||st.size<40)fail('引擎没有返回图像，请检查模型与参数');
  const fd=await io.open(result),buf=Buffer.alloc(24);
  try{await fd.read(buf,0,24,0)}finally{await fd.close()}
  inputCheck(buf,v.mode==='sr'?{...v,factor:1}:v);
  Object.assign(task,{dir:work,result,size:st.size});work=null
 }catch(e){
  if(!task)throw e;
  task.error=e
 }finally{
  await clean(work);
  if(task){
   task.done=true;
   task.expires=setTimeout(()=>{requests.delete(task.id);clean(task.dir)},120000).unref()
  }
  state.busy=false;session=null;finish()
 }
}
module.exports={interrupt,progress,run,collect,inventory,component,adapters,fileOf,buildArgs,recipe,inputCheck,verify,find,remember,restoreChecks};

