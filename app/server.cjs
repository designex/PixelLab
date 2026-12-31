'use strict';
const cuda=require('./cuda.cjs');
const http=require('node:http'),fs=require('node:fs'),io=fs.promises,path=require('node:path'),crypto=require('node:crypto'),{spawn,execFile}=require('node:child_process');
const {Transfers,keys,regular,sources}=require('./engine.cjs');
const models=require('./models.cjs'),resident=require('./resident.cjs'),monitor=require('./monitor.cjs');
const engine=require('./infer.cjs'),net=require('node:net');
const root=path.resolve(__dirname,'..'),db=path.join(root,'data'),conf=path.join(db,'settings.json');
const vault=require('./vault.cjs');
const headless=process.argv.includes('--headless'),windows=process.platform==='win32',manager=new Transfers();
const secret=crypto.randomBytes(24).toString('hex'),prefix='/'+secret+'/';
const defaults=Object.fromEntries(Object.entries(keys).map(([k,v])=>[k,path.join(root,'models',v)]));
let config={paths:defaults,source:'auto'},origin,alive=Date.now(),changes=Promise.resolve();
const persistentPath=p=>p.startsWith(root+path.sep)?path.relative(root,p):p;
const fail=s=>{throw Error(s)};
async function atomic(file,record){
 const tmp=file+'.'+crypto.randomBytes(5).toString('hex')+'.tmp';
 try{await io.writeFile(tmp,JSON.stringify(record),{flag:'wx'});await io.rename(tmp,file)}
 finally{await io.unlink(tmp).catch(()=>{})}
}
async function setup(){
 await models.init();
 manager.onVerified=(dest,sha,st)=>engine.remember(dest,sha,st?models.statKey(st):null);
 const previous=await previousStorage();
 for(const d of ['works','trash'])await io.mkdir(path.join(db,d),{recursive:true});
 await checkStorage(previous);
 await require('./retire.cjs')().catch(e=>console.warn(e.message));
 await engine.restoreChecks();
 try{
  const data=JSON.parse(await io.readFile(conf,'utf8'));
  const paths={...defaults};
  for(const k in defaults)if(typeof data.paths?.[k]==='string'&&data.paths[k])paths[k]=path.resolve(root,data.paths[k]);
  config={source:sources.includes(data.source)?data.source:'auto',paths}
 }catch(err){if(err.code!=='ENOENT')console.error('Failed to read settings:',err.message)}
 for(const d of Object.values(defaults))await io.mkdir(d,{recursive:true});
 for(const m of require('./catalog.json').filter(m=>m.align)){
  for(const d of [engine.adapters(m,config.paths),models.folder(m,config.paths)])await io.mkdir(d,{recursive:true}).catch(()=>{})
 }
}
function validID(s){if(!/^PixelLab_\d{8}_\d{6}_[a-f0-9]{10}$/.test(s))fail('无效作品编号');return s}
const recordPath=id=>path.join(db,'works',validID(id)+'.json');
function fname(t){
 const n=String(t).trim().replace(/\.png$/i,'').trim();
 if(!n||n.length>120||n.endsWith('.')||/[\\/:*?"<>|\x00-\x1f]/.test(n)||/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[.]|$)/i.test(n))fail('文件名为空、过长或包含 Windows 不支持的字符');
 return n+'.png'
}
// The JSON index is authoritative. Never sweep untracked PNG files from the app directory.
const legacyDir=path.join(root,'资产库'),assetDir=path.join(root,'Assets'),modes=['文生图','图生图','图片扩展','高清放大','图片抠图'];
const legacySource=a=>a.type==='图片编辑'?'图生图':modes.includes(a.type)?a.type:'其他';
const sourceFolder=a=>Object.values(vault.names)[modes.indexOf(legacySource(a))]||'Other';
const defaultsMap=new Map([['未分类','Uncategorized'],['风景素材','Landscapes'],['课程配图','CourseImages'],['海报设计','Posters']]);
function categoryName(cat){
 const name=String(cat||'未分类').trim().normalize('NFC');
 if(!name||name.length>42||name.endsWith('.')||/[\\/:*?"<>|\x00-\x1f]/.test(name)||/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:[.]|$)/i.test(name))fail('分类名称不能包含路径分隔符、保留名称或其他 Windows 无效字符');
 return name
}
function legacyCat(cat){
 try{return categoryName(cat)}catch{
  // Stable migration path even for old labels that cannot be Windows directory names.
  return '旧分类_'+crypto.createHash('sha256').update(String(cat)).digest('hex').slice(0,12)
 }
}
const categoryFolder=cat=>defaultsMap.get(legacyCat(cat))||legacyCat(cat).replace(/^旧分类_(?=[a-f0-9]{12}$)/,'Legacy_');
const baseDir=a=>path.join(assetDir,categoryFolder(a.cat),sourceFolder(a));
const photoPath=a=>a.removed?path.join(db,'trash',validID(a.id)+'.png'):path.join(a.layout===2?baseDir(a):a.layout===1?path.join(legacyDir,legacyCat(a.cat),legacySource(a)):root,a.file?fname(a.file):validID(a.id)+'.png');
async function ensureAlbum(a){
 if(a.removed)return;
 await vault.folder(assetDir,categoryFolder(a.cat),sourceFolder(a))
}
async function locationFree(file){
 try{await io.lstat(file);return false}catch(e){if(e.code==='ENOENT')return true;throw e}
}
async function vacant(a){
 await ensureAlbum(a);
 const desired=photoPath(a);
 if(await locationFree(desired))return desired;
 const base=path.basename(desired,'.png').slice(0,106);
 for(let i=2;i<=10000;i++){
  const next=path.join(path.dirname(desired),base+' ('+i+').png');
  if(await locationFree(next))return next
 }
 fail('同名作品过多，请先更改文件名')
}
// Reserve the destination without replacing other files. Commit the index before
// unlinking the old path, so interruption can never destroy the last copy.
async function relocate(oldRecord,next,autoname=true){
 const old=photoPath(oldRecord);
 if(!await regular(old))fail('找不到资产文件 '+path.basename(old));
 const file=recordPath(oldRecord.id);await ensureAlbum(next);
 let dest=photoPath(next);
 if(models.samePath(old,dest)){await atomic(file,next);return next}
 if(autoname){dest=await vacant(next);next.file=path.basename(dest)}
 try{await io.link(old,dest)}
 catch(e){
  if(e.code==='EEXIST')fail('该分类中已存在同名文件');
  if(!['EPERM','EACCES','ENOTSUP','EOPNOTSUPP','EXDEV','EMLINK','ENOSYS'].includes(e.code))throw e;
  await io.copyFile(old,dest,fs.constants.COPYFILE_EXCL)
 }
 let committed=false;
 try{
  await atomic(file,next);committed=true;
  await io.unlink(old)
 }catch(e){
  if(committed)await atomic(file,oldRecord);
  await io.unlink(dest).catch(()=>{});throw e
 }
 return next
}
const migrationWarnings=[],marker=path.join(db,'storage.json');
let repair=null;
async function directory(d){
 try{return (await io.lstat(d)).isDirectory()}catch(e){if(e.code==='ENOENT')return false;throw e}
}
async function previousStorage(){
 return !!await regular(marker)||await directory(path.join(db,'works'))&&await directory(path.join(db,'trash'))&&!await directory(legacyDir)&&!await directory(path.join(root,'历史记录'))
}
async function stale(){
 const bad=[];
 for(const f of await io.readdir(path.join(db,'works'),{withFileTypes:true})){
  if(!f.isFile()||!/^PixelLab_\d{8}_\d{6}_[a-f0-9]{10}\.json$/.test(f.name))continue;
  let a;try{a=await read(f.name.slice(0,-5))}catch(e){if(e instanceof SyntaxError){bad.push(f.name);continue}throw e}
  if(!a.removed&&a.type!=='上传'&&!await regular(photoPath(a)))bad.push(f.name)
 }
 return bad
}
async function startStorage(){
 migrationWarnings.length=0;
 await vault.init(migrationWarnings);await migrateAssets();
 await atomic(marker,{schema:2,ready:true})
}
async function checkStorage(previous){
 const missing=[];
 if(previous){
  for(const dir of [assetDir,vault.home]){
   if(!await directory(dir))missing.push(path.basename(dir))
  }
 }
 const bad=await stale();
 if(missing.length||bad.length){
  repair=[missing.length?'找不到目录 '+missing.join('、'):'',bad.length?'发现 '+bad.length+' 条无效资产索引。':''].filter(Boolean).join('\n');
  return
 }
 await startStorage()
}
async function rebuild(){
 const lost=await stale();
 if(lost.length){
  const backup=await vault.folder(db,'Recovery',Date.now()+'-'+crypto.randomBytes(4).toString('hex'));
  for(const name of lost)await io.rename(path.join(db,'works',name),path.join(backup,name))
 }
 await startStorage();repair=null
}

async function migrateAssets(){
 await vault.folder(assetDir);
 for(const type of modes)await ensureAlbum({cat:'未分类',type});
 for(const f of await io.readdir(path.join(db,'works'),{withFileTypes:true})){
  if(!f.isFile()||!f.name.endsWith('.json'))continue;
  try{
   const a=await read(f.name.slice(0,-5));
   if(a.removed||a.layout===2||a.type==='上传'&&a.layout!==1)continue;
   if(a.layout===1)for(const d of [legacyDir,path.dirname(path.dirname(photoPath(a))),path.dirname(photoPath(a))])if(!(await io.lstat(d)).isDirectory())throw Error('旧目录无效');
   const old=photoPath(a);
   if(!await regular(old))throw Error('原文件不存在');
   const fd=await io.open(old,'r'),h=Buffer.alloc(24);
   try{await fd.read(h,0,24,0)}finally{await fd.close()}
   if(h.toString('hex',0,8)!=='89504e470d0a1a0a'||(a.w&&a.w!==h.readUInt32BE(16))||(a.h&&a.h!==h.readUInt32BE(20)))throw Error('文件和资产记录不一致');
   await relocate(a,{...a,layout:2})
  }catch(e){migrationWarnings.push(f.name+' · '+e.message)}
 }
 const cats=await vault.children(legacyDir);
 for(const c of cats){
  const dir=path.join(legacyDir,c);
  for(const m of [...modes,'其他'])await vault.prune(path.join(dir,m));
  await vault.prune(dir)
 }
 if(cats.length)await vault.prune(legacyDir)
}
async function classify(ids,cat){
 if(!Array.isArray(ids)||!String(cat||'').trim())fail('请指定作品和分类');
 cat=categoryName(cat);
 const group=await Promise.all([...new Set(ids)].map(read)),done=[];
 try{
  for(const a of group){
   if(a.removed)fail('资产已移除');
   const updated=await relocate(a,{...a,layout:2,cat});
   done.push({old:a,updated})
  }
 }catch(e){
  for(const {old,updated} of done.reverse())await relocate(updated,old,false).catch(()=>{});
  throw e
 }
 return {items:done.map(m=>dto(m.updated))}
}

const read=async id=>{const rec=JSON.parse(await io.readFile(recordPath(id),'utf8'));if(rec.id!==id)fail('作品记录已损坏');return rec};
function dto(a){return {...a,type:a.type==='图片编辑'?'图生图':a.type,file:path.basename(photoPath(a)),path:photoPath(a),url:'image/'+a.id}}
async function gallery(){
 const works=[];
 for(const entry of await io.readdir(path.join(db,'works'),{withFileTypes:true})){
  if(!entry.isFile()||!entry.name.endsWith('.json'))continue;
  const id=entry.name.slice(0,-5);
  try{const a=await read(id);if(!a.removed&&a.type!=='上传'&&await regular(photoPath(a)))works.push(dto(a))}catch{}
 }
 works.sort((a,b)=>b.created-a.created);return works
}
function newID(){
 const n=new Date(),v=[n.getFullYear(),n.getMonth()+1,n.getDate(),n.getHours(),n.getMinutes(),n.getSeconds()].map(x=>String(x).padStart(2,'0'));
 return 'PixelLab_'+v.slice(0,3).join('')+'_'+v.slice(3).join('')+'_'+crypto.randomBytes(5).toString('hex')
}
async function saveImage(req){
 let pending=Buffer.alloc(0),record,writer,bytes=0,tmp;
 try{
  for await(const raw of req){
   let chunk=raw;
   if(!writer){
    pending=Buffer.concat([pending,chunk]);const i=pending.indexOf(10);
    if(i<0||pending.length<i+25){if(pending.length>600000)fail('作品描述过长');continue}
    if(i>550000)fail('作品描述过长');
    const meta=JSON.parse(pending.subarray(0,i).toString('utf8'));chunk=pending.subarray(i+1);
    if(!['文生图','图生图','图片扩展','高清放大','图片抠图'].includes(meta.type))fail('未知作品类型');
    if(!/^data:image\/(webp|png|jpeg);base64,/.test(meta.thumb))fail('缺少缩略图');
    if(chunk.readUInt32BE(0)!==0x89504e47||chunk.readUInt32BE(4)!==0x0d0a1a0a||chunk.readUInt32BE(16)!==meta.w||chunk.readUInt32BE(20)!==meta.h)fail('PNG 尺寸不正确');
    if(!Array.isArray(meta.loras)||meta.loras.length>5)fail('单次最多选择 5 个 LoRA');
    record={...meta,id:newID(),created:Date.now(),removed:false,layout:2,cat:categoryName(meta.cat)};delete record.path;delete record.url;delete record.file;delete record.blob;
    await ensureAlbum(record);tmp=photoPath(record)+'.part';writer=await io.open(tmp,'wx')
   }
   bytes+=chunk.length;if(bytes>360000000)fail('图片过大');
   await writer.writeFile(chunk)
  }
  if(!writer||bytes<48)fail('没有接收到完整的 PNG 数据');
  await writer.sync();await writer.close();writer=null;
  const target=photoPath(record);
  if(!await locationFree(target)||!await locationFree(recordPath(record.id)))fail('目标资产已存在，请重试');
  await io.rename(tmp,target);
  try{await atomic(recordPath(record.id),record)}catch(e){await io.unlink(target).catch(()=>{});throw e}
  return dto(record)
 }finally{if(writer)await writer.close().catch(()=>{});if(tmp)await io.unlink(tmp).catch(()=>{})}
}
async function trash(ids,removed){
 const modified=[];
 for(const id of new Set(ids)){
  const a=await read(id);if(!!a.removed===removed)continue;
  const back={...a,removed,layout:2};if(!removed)await ensureAlbum(back);
  const old=photoPath(a),next=photoPath(back);
  if(!await regular(old)||!await locationFree(next))fail('文件不存在或目标重名，请检查 '+id);
  modified.push({a,old,next,back})
 }
 const done=[];
 try{
  for(const m of modified){await io.rename(m.old,m.next);done.push(m);await atomic(recordPath(m.a.id),m.back)}
 }catch(err){
  for(const {a,old,next} of done.reverse()){await io.rename(next,old).catch(()=>{});await atomic(recordPath(a.id),a).catch(()=>{})}
  throw err
 }
 return {ok:true}
}
const openExe=(file,args,onError=fatal)=>{const p=spawn(file,args,{detached:true,windowsHide:false,stdio:'ignore'});p.once('error',onError);p.unref()};
const sys=process.env.SystemRoot||'C:\\Windows';
const {reveal}=require('./shell.cjs');
async function rename(v){
 const a=await read(v.id);if(a.removed||a.type==='上传')fail('此资产已移除');
 const old=photoPath(a),name=fname(v.name),target=path.join(path.dirname(old),name);
 if(old===target)return dto(a);
 if(!await regular(old))fail('原文件不存在');
 if(!windows||old.toLowerCase()!==target.toLowerCase()){
  const st=await io.lstat(target).catch(e=>e.code==='ENOENT'?null:Promise.reject(e));if(st)fail('已有同名文件，请换一个名称')
 }
 await io.rename(old,target);
 try{a.file=name;a.name=name.slice(0,-4);await atomic(recordPath(a.id),a)}
 catch(e){await io.rename(target,old).catch(()=>{});throw e}
 return dto(a)
}
async function removeModel(v){
 const m=engine.find(v.key);if(!m||m.kind==='lora'||engine.progress().busy)fail('请等待推理结束');
 if(manager.state().some(j=>j.id===v.key&&!['done','error','paused'].includes(j.status)))fail('请先暂停下载');
 if(v.permanent!==true)fail('请确认完全删除');
 await resident.close();
 const def=models.standardPath(m,config.paths);
 await models.purge(m,config.paths,v.path,v.fp);
 if(models.samePath(def,v.path)&&manager.jobs.has(m.id))manager.control(m.id,'cancel');
 return {...await engine.inventory(config.paths),jobs:manager.state()}
}
const demoIndex=new Map(require('./illustrations.json').map(t=>[t.id,t]));
async function templates(v){
 const file=path.join(db,'PromptTemplates.json');
 const {samples,groups,english}=require('./templates.js'),demos=require('./illustrations.json');
 let doc=[];
 try{doc=JSON.parse(await io.readFile(file,'utf8'))}catch(e){if(e.code!=='ENOENT')fail('无法读取 data/PromptTemplates.json，请检查模板文件')}
 if(Array.isArray(doc))doc={version:2,groups:groups.slice(),rows:[...doc,...samples,...demos].map(t=>({model:'all',...t}))};
 if(doc?.version!==2||!Array.isArray(doc.rows)||!Array.isArray(doc.groups))fail('模板数据格式错误');
 const {rows,groups:names}=doc;
 // v26 had 18 illustration entries. Missing legacy IDs are deliberate deletions.
 if(!doc.gallery27){
  const existing=new Set(rows.map(t=>t.id));
  for(const t of rows){
   const original=demoIndex.get(t.id);
   if(original){t.topic=original.topic;t.zh=original.zh}
  }
  for(const t of demos)if(t.topic!=='illustration'&&!existing.has(t.id))rows.push({...t,group:names[5]?5:6});
  doc.gallery27=true
 }
 function result(){return {groups:names,rows,english}}
 if(v.op==='list')return result();
 const i=rows.findIndex(t=>t.id===v.id);
 const validGroup=k=>Number.isInteger(k)&&k>=0&&!!names[k];
 if(v.op==='category'){
  const k=v.group,name=String(v.name||'').trim();
  if(v.action!=='create'&&(!validGroup(k)||k===6))fail('分类不存在或受保护');
  if(v.action==='delete'){
   names[k]=null;
   for(const t of rows)if(t.group===k)t.group=6
  }else{
   if(!name||name.length>30||['全部','我的模板'].includes(name)||names.some((n,j)=>j!==k&&n?.toLowerCase()===name.toLowerCase()))fail('分类名称为空、重复或过长');
   if(v.action==='create')names.push(name);
   else if(v.action==='rename')names[k]=name;
   else fail('分类操作无效')
  }
 }else if(v.op==='delete'&&i>=0)rows.splice(i,1);
 else if(v.op==='save'){
  if(v.id!==undefined&&i<0)fail('模板已删除，请重新打开模板库');
  const {name,prompt,cover,group,model}=v;
  if(typeof name!=='string'||!name.trim()||name.length>60||typeof prompt!=='string'||!prompt.trim()||prompt.length>2048||!validGroup(group)||!['all','q','kt'].includes(model))fail('请检查名称、分类、适用模型与提示词长度');
  if(!(Number.isInteger(cover)&&cover>=0&&cover<=23)&&!demos.some(t=>t.id===cover)&&!(typeof cover==='string'&&cover.length<600000&&/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(cover)))fail('封面格式或大小不符合要求');
  const item={id:v.id||crypto.randomUUID(),name:name.trim(),prompt,cover,group,model};
  if(i>=0&&rows[i].en)rows[i]={...rows[i],...item};
  else{if(i>=0)rows.splice(i,1);rows.unshift(item)}
 }else fail('无效模板操作');
 await atomic(file,doc);return result()
}
async function api(verb,v){
 switch(verb){
  case 'templates':return templates(v);
  case 'stats':return monitor.stats();
  case 'cuda':return cuda.start(v.op);
  case 'release':{
   if(engine.progress().busy)fail('推理中无法释放，请等待当前任务结束');
   const released=await resident.close();
   if(global.gc)global.gc();
   return {released,...await monitor.stats()}
  }
  case 'perf':{
   if(engine.progress().busy)fail('请等待当前任务结束');
   if(v.prefs?.backend==='cuda'&&!cuda.status().installed)fail('请先完成 CUDA 12 组件安装');
   await resident.close();await models.performance(v.prefs);return monitor.stats()
  }
  case 'binding':{
   if(engine.progress().busy)fail('请等待当前任务结束');
   const affected=v.op==='lora'?require('./expansion.js').adapter(v.id):v.id;
   if(manager.state().some(j=>(j.id===v.id||j.id===affected)&&!['done','error'].includes(j.status)))fail('请先完成或取消该组件的下载');
   await resident.close();await models.configure(v,config.paths);
   if(manager.jobs.has(v.id))manager.control(v.id,'cancel');
   return {...await engine.inventory(config.paths),jobs:manager.state()}
  }
  case 'repair':{
   if(!repair)fail('无需重复重建');
   await rebuild();
   return {...await api('initial',{}),rebuilt:true}
  }
  case 'initial':{
   if(windows&&!headless&&maximizeNext){
    maximizeNext=false;
    execFile(path.join(root,'runtime/PixelShell.exe'),['maximize'],{windowsHide:false,timeout:4000},()=>{});
   }
   if(repair)return {repair};
   return {root:assetDir,historyDir:vault.home,migrationWarnings,history:await vault.list(),comfy:models.comfyDir(),perf:models.pref(),...config,works:await gallery(),...await engine.inventory(config.paths),jobs:manager.state()}
  }
  case 'scan':return {...await engine.inventory(config.paths),comfy:models.comfyDir()};
  case 'progress':return engine.progress();
  case 'interrupt':return engine.interrupt(v.job);
  case 'rename':return rename(v);
  case 'removeModel':return removeModel(v);
  case 'batch':return classify(v.ids,v.cat);
  case 'forgetHistory':return vault.remove(v);
  case 'jobs':return {jobs:manager.state()};
  case 'ping':return {ok:true};
  case 'comfy':{
   if(engine.progress().busy)fail('请等待任务结束');
   await models.setComfy(v.dir,v.matte===true);return {comfy:models.comfyDir()}
  }
  case 'folder':return models.choose(v,config.paths);
  case 'reveal':{
   if(v.id){const a=await read(v.id);return reveal(photoPath(a),true)}
   if(v.kind==='history')return reveal(await vault.openDir(v.mode),false);
   if(v.kind!=='out'&&!Object.hasOwn(keys,v.kind))fail('无效的文件夹');
   const m=v.key&&models.find(v.key);
   if(v.variant&&m)return reveal(models.knownVersion(m.id,config.paths,v.variant),true);
   if(v.selected&&m&&models.isCustom(m.id))return reveal(engine.fileOf(m,config.paths),true);
   const folder=v.kind==='out'?assetDir:v.kind==='lora'&&m?engine.adapters(m,config.paths):m?models.folder(m,config.paths):config.paths[v.kind];
   if(v.kind!=='out')await io.mkdir(folder,{recursive:true});return reveal(folder,false)
  }
  case 'source':{
   if(!sources.includes(v.source))fail('未知来源');
   await atomic(conf,{source:v.source,paths:Object.fromEntries(Object.entries(config.paths).map(([k,p])=>[k,persistentPath(p)]))});
   config.source=v.source;return {source:v.source}
  }
  case 'start':{
   if(!Array.isArray(v.ids)||v.ids.some(id=>!models.find(id)?.parts||models.isCustom(id)&&!models.supportsVersions(models.find(id))))fail('请先取消本地文件关联');
   for(const id of v.ids){const m=models.find(id);manager.start([id],{...config.paths,[m.kind]:models.folder(m,config.paths)},v.source||config.source)}
   return {jobs:manager.state()}
  }
  case 'control':manager.control(v.id,v.op);return {jobs:manager.state()};
  case 'trash':return trash(v.ids,!!v.removed);
  case 'update':{
   const a=await read(v.id);if(a.removed)fail('作品已移到回收目录');
   a.fav=!!v.fav;await atomic(recordPath(a.id),a);return dto(a)
  }
  default:fail('无效操作')
 }
}
const resources={'templates.webp':'templates.webp','':'index.html','style.css':'style.css','logo.png':'logo.png','icons.js':'icons.js','bridge.js':'bridge.js','ui.js':'ui.js','expansion.js':'expansion.js','samplers.js':'samplers.js','krea.js':'krea.js','catalog.json':'catalog.json'};
const mime={'.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8'};
async function dispatch(req,res){
 const json=x=>{res.setHeader('Content-Type',mime['.json']);res.end(JSON.stringify(x))};
 try{
  if(req.headers.host!==origin.slice(7)||!req.url.startsWith(prefix)||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);res.end();return}
  const file=req.url.slice(prefix.length);
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  alive=Date.now();
  if(req.method==='GET'){
   let target;
   if(/^(covers|thumbs)\/[a-z0-9-]+\.webp$/.test(file)&&demoIndex.has(path.basename(file,'.webp')))target=path.join(__dirname,file);
   else if(Object.hasOwn(resources,file))target=path.join(__dirname,resources[file]);
   else if(file.startsWith('history/'))target=await vault.serve(file.slice(8));
   else if(file.startsWith('image/')){const a=await read(file.slice(6));if(a.removed)fail('没有这张作品');target=photoPath(a)}
   else{res.writeHead(404);res.end();return}
   const st=await regular(target);if(!st)fail('找不到文件');res.setHeader('Content-Type',mime[path.extname(target)]);res.setHeader('Content-Length',st.size);
   const stream=fs.createReadStream(target);stream.on('error',()=>res.destroy());stream.pipe(res);return
  }
  if(req.method!=='POST'||!file.startsWith('api/')||req.headers['x-pixellab']!=='local')fail('不支持的请求');
  const op=file.slice(4);
  if(repair&&!['repair','initial','ping','quit','stats'].includes(op))fail('请确认重建数据库');
  if(op==='infer'){await changes;await engine.run(req,config.paths,res);return}
  if(op==='save'||op==='saveHistory'){
   const result=changes.then(()=>op==='save'?saveImage(req):vault.save(req));changes=result.catch(()=>{});json(await result);return
  }
  let data='';req.setEncoding('utf8');for await(const chunk of req){data+=chunk;if(data.length>1500000)fail('请求过大')}
  const values=JSON.parse(data||'{}');
  if(op==='collect'){await engine.collect(values.id,res);return}
  if(['templates','repair','forgetHistory','trash','comfy','update','perf','release','binding','start','control','source','rename','batch','removeModel'].includes(op)){
   const result=changes.then(()=>api(op,values));changes=result.catch(()=>{});json(await result)
  }else json(await api(op,values))
 }catch(e){if(!res.headersSent){res.statusCode=400;json({error:e.message,missing:e.missing||[]})}else res.end()}
}
let maximizeNext=false;
function launch(url){
 if(!windows||headless)return;
 const flags=['--app='+url,'--user-data-dir='+path.join(db,'DesktopProfile'),'--start-maximized','--disable-background-mode','--disable-session-crashed-bubble','--no-first-run','--no-default-browser-check'];
 for(const base of [process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean)){
  for(const bin of ['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe']){
   const app=path.join(base,bin);
   if(fs.existsSync(app)){maximizeNext=true;openExe(app,flags,()=>openExe(path.join(sys,'explorer.exe'),[url]));return}
  }
 }
 openExe(path.join(sys,'explorer.exe'),[url])
}
async function start(){
 await setup();
 const httpd=http.createServer(dispatch);
 httpd.listen(0,'127.0.0.1',()=>{
  origin='http://127.0.0.1:'+httpd.address().port;
  const url=origin+prefix;
  console.log('PixelLab 0.0.28  |  '+url);launch(url);
  if(!headless)setInterval(()=>{if(manager.active()||engine.progress().busy||cuda.status().active)alive=Date.now();else if(Date.now()-alive>150000)resident.close().finally(()=>process.exit(0))},10000).unref()
 })
}
function fatal(err){
 const text=String(err.message);try{fs.writeFileSync(path.join(db,'startup.log'),text)}catch{}
 console.error(text);process.exitCode=1;setTimeout(()=>process.exit(1),80)
}
if(windows&&!headless){
 const pipe='\\\\.\\pipe\\PixelLab-'+crypto.createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0,24);
 const only=net.createServer(peer=>{if(origin){alive=Date.now();launch(origin+prefix)}peer.end()});
 only.once('error',e=>{
  if(e.code!=='EADDRINUSE')return fatal(e);
  const peer=net.createConnection(pipe);peer.on('connect',()=>peer.end());peer.on('error',fatal)
 });
 only.listen(pipe,()=>start().catch(fatal))
}else start().catch(fatal);
