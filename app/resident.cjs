'use strict';
const Expansion=require('./expansion.js');
const cuda=require('./cuda.cjs');
// One resident worker, one shared DGL context. Model paths are local, and the
// user's strings enter through the native input API, not through script source.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const models=require('./models.cjs'),sampling=require('./samplers.js');
const home=path.resolve(__dirname,'../runtime/sd'),binary=path.join(home,'PixelEngine.exe');
const norm=p=>p.split(path.sep).join('/'),GiB=1024**3;
function frame(script,prompt,negative,check=false){
 const parts=[script,prompt||'',negative||''].map(s=>Buffer.from(s,'utf8')),head=Buffer.alloc(16);
 parts.forEach((b,i)=>head.writeUInt32LE(b.length,i*4));head.writeUInt32LE((prompt===null?0:1)|(check?2:0),12);
 return Buffer.concat([head,...parts])
}
function tiling(v,prefs){
 if(v.expand&&Expansion.budget(v.w,v.h).warn)return 512;
 if(prefs.tile==='off')return 0;
 if(prefs.tile!=='auto')return Number(prefs.tile);
 return v.w*v.h>=3000000||os.freemem()<6*GiB?512:v.w*v.h>1050000||Math.max(v.w,v.h)>1536?768:0
}
const graphKey=v=>v.expand?'qx':v.mode==='edit'?({qt:'qte',q:'qe'})[v.key]:v.key;
function renderSource(v,dirs,cwd,files,tile,vision,mainPath){
 const m=models.find(v.key),key=graphKey(v);const spec=sampling.validate(v);
 if(!['q','qt','kt','qe','qte','qx'].includes(key))throw Error('找不到模型工作流');
 const local=name=>norm(path.resolve(cwd,name)),ref=id=>norm(models.fileOf(models.find(id),dirs));
 const count=v.inputs?.length||1;
 const args={model_path:mainPath?norm(mainPath):ref(v.key),vae_path:ref(m.needs[2]),text_path:ref(m.needs[1]),output_path:local('output.png'),
  lora_paths:files.map(f=>norm(f.path)),seed:v.seed,method:spec.method,scheduler:spec.scheduler,steps:v.steps,
  width:Math.ceil(v.w/m.align)*m.align,height:Math.ceil(v.h/m.align)*m.align,
  reference_path:local('input.png'),reference_paths:Array.from({length:v.expand?1:count},(_,i)=>local(i?'ref'+i+'.png':'input.png')),reference_area:count>1&&!v.expand?1048576:Math.max(4194304,v.w*v.h*1.1|0)};
 if(v.expand){
  if(v.key!=='q'||v.mode!=='edit'||!Expansion.valid(v.box,v.w,v.h)||Expansion.budget(v.w,v.h).blocked)throw Error('请检查扩图模型、画布和边距');
  if(!files.length||files.length>5||files.length!==v.loras.length)throw Error('扩图 LoRA 未正确加载，请重新选择');
  const {W,H}=Expansion.budget(v.w,v.h);
  Object.assign(args,{width:W,height:H})
 }
 let source=fs.readFileSync(path.join(__dirname,'graphs',key+'.dgl'),'utf8');
 source=source.replace(/, params_backend = "cpu"/g,'').replace(/^    (prompt|negative_prompt) = .*$/gm,'').replace('fn main()','fn main(prompt, negative_prompt)');
 const headerEnd=source.indexOf('\n}');
 source=source.replace(/^    (\w+) = (.*)$/gm,(all,name,def,offset)=>{
  if(offset>=headerEnd)return all;
  if(name==='lora_strengths')return '    lora_strengths = ['+v.loras.map(x=>x.weight.toFixed(4)).join(',')+']';
  if(name==='cfg_scale')return '    cfg_scale = '+v.cfg.toFixed(3);
  if(!Object.hasOwn(args,name))return all;
  return '    '+name+' = '+JSON.stringify(args[name])
 });
 if(v.key==='kt'&&v.cfg===1){
  source=source.replace(/    pos = predictor\(model, condition([\s\S]*?)\n    neg_cond = [\s\S]*?    predict = cfg\(pos, neg, scale = cfg_scale\)/,'    predict = predictor(model, condition$1')
 }
 if(v.key==='qt'&&spec.scheduler!=='manual'){
  source=source.replace(/^    sigmas = tensor::vector\(\[.*?\]\)$/m,'    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)')
 }
 if(key==='kt')source=require('./krea.js').build(source,v);
 if(vision)source=source.replace(/(text = load_text_encoder\(.*)\)/,(_,s)=>s+', vision_path = '+JSON.stringify(ref(vision))+')');
 if(tile){
  const opt=', tiling = tiling(tile_size_w = '+tile+', tile_size_h = '+tile+', target_overlap = 0.25)';
  source=source.replace('vae_decode(vae, dit_to_vae_latents(vae, latent))','vae_decode(vae, dit_to_vae_latents(vae, latent)'+opt+')')
   .replaceAll('vae_encode(vae, pixels, rng = rng)','vae_encode(vae, pixels, rng = rng'+opt+')');
 }
 return source
}
let slot=null,quitting=null,retiring=null;
function status(){
 return {backend:slot?.backend,key:slot?.loaded?slot.key:null,ready:!!slot?.loaded,busy:!!slot?.pending,runs:slot?.runs||0,expiresAt:slot?.expiresAt||0,ramLimit:slot?.limit||null}
}
function close(force=false){
 if(quitting){if(force)retiring?.kill('SIGKILL');return quitting}
 const w=slot;if(!w)return Promise.resolve(false);
 slot=null;clearTimeout(w.timer);w.closing=true;retiring=w.proc;
 quitting=new Promise(resolve=>{
  const timer=setTimeout(()=>w.proc.kill('SIGKILL'),4000);timer.unref();
  w.proc.once('close',()=>{clearTimeout(timer);resolve(true)});
  if(force)w.proc.kill('SIGKILL');else w.proc.stdin.end(Buffer.alloc(16))
 }).finally(()=>{quitting=null;retiring=null});
 return quitting
}
function niceError(msg){
 if(/device memory precheck/i.test(msg)){
  const m=msg.match(/need\s+[\d.]+ MB device\s*\/\s*([\d.]+) MB budget,\s*available\s+[\d.]+ MB device\s*\/\s*([\d.]+) MB budget/i);
  const detail=m?'本次预算需求 '+m[1]+' MB，当前可用 '+m[2]+' MB。':'';
  return '显存不足，Vulkan 显存预检查未通过。'+detail+'\n请点击右上角「释放」，关闭其他占用显存的应用，或降低输出分辨率（图生图建议先试 2M 或 1M），再重新生成。'
 }
 if(/out[_ ]of[_ ](memory|device_memory)|allocat.*fail|budget exceeded|memory budget.*exceed/i.test(msg))return '可用内存或显存不足。请尝试 1M、512 分块或关闭批量 CFG，再检查其他程序的占用。';
 return '推理失败，请检查模型版本与配套组件。'+(msg?'\n'+msg.slice(-380):'')
}
function launch(key,fingerprint,pref){
 const limit=Math.max(1,Math.floor(Math.min(os.totalmem()/GiB-pref.ram,os.freemem()/GiB-Math.min(pref.ram,4))));
 const env={...process.env,PL_VRAM:String(-pref.vram),PL_RAM:String(limit),PL_BATCH:pref.batch?'on':'off'};
 const location=cuda.home(pref);
 const proc=spawn(path.join(location,'PixelEngine.exe'),[],{windowsHide:true,stdio:['pipe','pipe','pipe'],cwd:location,shell:false,env});
 let accept,reject;
 const ready=new Promise((a,b)=>{accept=a;reject=b});
 const w={backend:location===home?'Vulkan':'CUDA 12',proc,key,fingerprint,ready,limit,loaded:false,pending:null,runs:0,errors:'',lines:''};slot=w;
 const boot=setTimeout(()=>{reject(Error('启动推理引擎超时，请检查显卡驱动'));proc.kill()},45000);boot.unref();
 let buffer='';
 proc.stdout.setEncoding('utf8');proc.stderr.setEncoding('utf8');
 proc.stderr.on('data',chunk=>{
  const lines=(w.lines+chunk).split(/[\r\n]/);w.lines=lines.pop().slice(-600);
  for(const line of lines){
   if(!line)continue;
   if(/\[E\]|error|fail|invalid|memory|missing|unsupported/i.test(line))w.errors=(w.errors+' '+line).slice(-1050);
   w.pending?.onLine(line)
  }
 });
 proc.stdout.on('data',chunk=>{
  const lines=(buffer+chunk).split(/\r?\n/);buffer=lines.pop().slice(-300);
  for(const line of lines){
   if(line==='PL_READY'){clearTimeout(boot);accept();continue}
   const t=w.pending;if(!t)continue;
   if(line==='PL_OK'){w.pending=null;t.ok()}
   if(line==='PL_ERROR'){w.pending=null;setTimeout(()=>t.fail(Error(niceError(w.errors||w.lines))),25)}
  }
 });
 const failed=e=>{clearTimeout(boot);reject(e);w.pending?.fail(e);w.pending=null};
 proc.stdin.on('error',e=>failed(Error('推理进程连接中断，'+e.message)));
 proc.on('error',e=>{failed(Error('无法启动 PixelEngine.exe，请完整解压程序。'+e.message));if(slot===w)slot=null});
 proc.once('close',code=>{
  if(slot===w)slot=null;clearTimeout(w.timer);clearTimeout(boot);
  const detail=code===21||(code>>>0)===0xc0000135?'请检查 Microsoft Visual C++ x64 运行库及 Vulkan 驱动。':code===22?'引擎与运行库版本不匹配，请完整解压。':niceError(w.errors||w.lines||'退出代码 '+code);
  failed(Error('模型进程已退出。'+detail+(w.backend==='CUDA 12'?' 如果 CUDA 不可用，请在资源与性能中切回 Vulkan。':'')))
 });
 return w
}
async function execute(v,dirs,cwd,selection,report,signal){
 signal?.throwIfAborted();
 const {fingerprint,files,vision}=selection,pref=models.pref(),tile=tiling(v,pref);
 if(quitting)await quitting;
 if(slot&&slot.fingerprint!==fingerprint)await close();
 signal?.throwIfAborted();
 const warm=!!slot?.loaded;
 const w=slot||launch(v.key,fingerprint,pref);
 clearTimeout(w.timer);w.expiresAt=0;w.errors='';
 report(24,warm?'复用模型会话':'首次加载模型，可能需要较长时间');
 try{
  await w.ready;
  signal?.throwIfAborted();
  const script=renderSource(v,dirs,cwd,files,tile,vision,selection.mainPath);
  let phase='load',pass=1,previous=0;
  const refine=v.key==='kt'&&v.krea?.second?v.krea.steps:0;
  const split=refine?v.steps/(v.steps+refine):1;
  function sampleProgress(x,label){
   const next=pass===2;
   report(42+43*(next?split+(1-split)*x:split*x),(next?'二次采样':refine?'首次采样':'采样')+label)
  }
  const times={};
  const onLine=line=>{
   const timing=line.match(/\b(loading tensors|encode_prompt|vae_encode|sample|sampling|vae_decode) completed(?:, taking | in )([\d.]+)\s*(ms|s)/i);
   if(timing){
    const name={'loading tensors':'loading',sampling:'sample'}[timing[1]]||timing[1];
    times[name]=(times[name]||0)+Math.round(Number(timing[2])*(timing[3]==='ms'?1:1000))
   }
   const count=line.match(/^@PL (\S+) (\d+)\/(\d+)$/);
   if(count&&+count[3]>0){
    const [,kind,i,total]=count,x=Math.min(1,+i/+total);
    if(kind==='tiling'&&(phase==='decode'||phase==='sample')){phase='decode';report(86+7*x,'分块解码 · '+i+' / '+total)}
    else if(kind==='sampling'){
     if(refine&&pass===1&&(+i<previous||phase==='between'||(previous&&+i===1&&previous===1&&+total===1)))pass=2;
     phase='sample';previous=+i;sampleProgress(x,' · '+i+' / '+total)
    }
    else if(/decod/i.test(kind)&&phase==='decode')report(86+7*x,'解码图像 · '+i+' / '+total);
    else if(kind==='loading'&&phase==='load')report(25+10*x,'加载模型权重')
   }
   if(/encode_prompt|encode prompt|text encod/i.test(line)&&phase==='load')report(37,'处理提示词');
   if(/sampling started/i.test(line)){
    if(refine&&(phase==='between'||previous>0))pass=2;
    phase='sample';sampleProgress(0,'中')
   }
   if(refine&&pass===1&&/sample completed|sampling completed/i.test(line)){
    phase='between';report(42+43*split,'准备二次采样')
   }else if(/sample completed|sampling completed|vae_decode started/i.test(line)){phase='decode';report(86,tile?'分块解码 · '+tile+' px':'解码图像')}
   if(/vae_decode completed/i.test(line))report(93,'输出图片')
  };
  const payload=frame(script,v.prompt,v.neg||'');
  await new Promise((ok,fail)=>{w.pending={ok,fail,onLine};w.proc.stdin.write(payload,e=>{if(e)fail(e)})});
  w.loaded=true;w.runs++;
  if(pref.idle===0)await close();
  else if(pref.idle>0){w.expiresAt=Date.now()+pref.idle*60000;w.timer=setTimeout(()=>{if(slot===w&&!w.pending)close()},pref.idle*60000);w.timer.unref()}
  return {backend:w.backend,warm,tile,ramLimit:w.limit,vramReserve:pref.vram,times}
 }catch(e){await close(true);throw e}
}
process.once('exit',()=>{if(slot)slot.proc.kill()});
module.exports={execute,status,close,frame,renderSource,tiling,binary};

