(()=>{
'use strict';
const root=document.getElementById('pxlab-studio'),$=id=>root.querySelector('#px-'+id),all=x=>[...root.querySelectorAll(x)],txt=(i,v)=>$(i).textContent=v,set=(i,v)=>$(i).value=v,val=i=>$(i).value,show=(i,v)=>$(i).toggleAttribute('hidden',!v),press=(el,v)=>el.setAttribute('aria-pressed',!!v);
const ui=(tag,cl='',title='')=>{const a=document.createElement(tag);a.className=cl;a.textContent=title;return a},button=(label,fn,cl='')=>{const a=ui('button','cursor-interaction '+cl,label);a.type='button';a.onclick=()=>guard(fn);return a},bind=(i,fn)=>$(i).onclick=()=>guard(fn);
const say=s=>/^(已|处理完成|扫描完成)/.test(s)?toast(s):txt('info',s),api=(...args)=>device.call(...args),guard=async fn=>{try{await fn()}catch(e){const msg=e.message||'操作未完成';say(msg);toast(msg,'warn');if(mode==='settings')txt('settingsInfo',msg);else if(tasks.includes(mode)){txt('err',msg);show('err',true)}}};
const dim=(w,h)=>w+' × '+h,ratio=(w,h)=>{const gcd=(a,b)=>b?gcd(b,a%b):a,n=gcd(w,h);return (w+h)/n>120?(w/h).toFixed(2)+':1':w/n+':'+h/n},clip=(n,a,b)=>Math.max(a,Math.min(n,b)),seed=()=>Math.floor(Math.random()*4294967296),stamp=()=>new Date().getTime();
const sizes=Expansion.presets;
const kSizes={'1:1':[1024,1024],'19:13':[1216,832],'13:19':[832,1216]};
const matteTypes={
 blite:['极速抠图','Lite · DIS5K','适合日常人像与产品，优先考虑处理速度。'],
 bdis:['精细抠图','DIS5K','适合发丝、毛发、细线和复杂轮廓。'],
 bhr:['2K+高清抠图','HRSOD','适合高分辨率主体。使用 2048 × 2048 分析图像，耗时和内存占用较高。'],
 bcod:['相似度抠图','COD','适合主体与环境颜色、纹理接近的图片，例如隐藏在草丛中的动物。']
};
const models={...Object.fromEntries(Object.entries(matteTypes).map(([id,t])=>[id,t[0]])),kt:'Krea 2 Turbo',qt:'Qwen-Image-2.1 Turbo',sr:'Kandinsky ImageSR 2.0',flash:'Kandinsky ImageSR 2.0 Flash'};

const tasks=['gen','edit','expand','sr','matte'],kinds={main:'主模型',lora:'LoRA',text:'文本编码器',vae:'VAE 编解码器',sr:'高清放大',matte:'图片抠图'},sourceNames={auto:'自动 · 魔搭优先',ms:'ModelScope 魔搭',mirror:'HF-Mirror',hf:'Hugging Face'};
const def=()=>({key:'qt',r:'16:9',mp:1,w:2048,h:1152,prompt:'',seed:'',seedLocked:false,steps:8,sampler:'Euler',scheduler:'manual',cfg:1,neg:'',loras:[]});
const defaultScene='保持画面不变，扩展内容';
const states={gen:def(),edit:{...def(),key:'qt',scheduler:'manual',r:'原图',mp:0,x:.5,y:.5},expand:{...def(),turboEdit:true,prompt:defaultScene,r:'自定义',mp:0,x:.5,y:.5},matte:{key:'blite',r:'原图',gpu:true,loras:[]},sr:{key:'sr',r:'2×',strength:2,loras:[]}};
const names={gen:'文生图',edit:'图片编辑',expand:'图片扩展',sr:'高清放大',matte:'图片抠图',lib:'资产管理',settings:'设置'};
let mode='gen',store,manifest=[],works=[],jobs=[],busy=false,loading=false,epoch=0,drag=null,img=null,after=null;
let selected=null,chosen=new Set(),stash=[],category='all',search='',groupKey='qt',forExpansion=false,parts={},loras={},seq=0;
const cur={gen:null,edit:null,expand:null,sr:null,matte:null},results={edit:null,expand:null,sr:null,matte:null},records=[];
const my=()=>states[mode],photo=id=>works.find(a=>a.id===id),current=()=>mode==='lib'?photo(selected):mode==='edit'?cur.edit||results.edit:cur[mode],result=()=>mode==='gen'?cur.gen:mode==='lib'?current():results[mode],isAdded=a=>!!photo(a?.savedId);
const projections={mmq:{name:'Qwen3-VL 8B 视觉投影',kind:'text',id:'mmq'}};
const needs=(m,include=['edit','expand'].includes(mode))=>{
 if(!include||m.family!=='Qwen'||!parts[m.needs[1]]?.path?.toLowerCase().endsWith('.gguf'))return m.needs;
 return [...m.needs,'mmq']
};
const entry=id=>manifest.find(m=>m.id===id)||projections[id];
const available=(s,xp)=>xp?[]:(loras[s.key]||[]);
const pool=()=>my()?available(my(),mode==='expand'):loras[groupKey]||[];
const requiredParts=m=>needs(m);
const missing=m=>[...requiredParts(m)].filter(id=>mode==='gen'&&id===m.id&&my().versionPath?
 !parts[id]?.versions?.some(a=>a.ok&&a.path===my().versionPath):!parts[id]?.ok);
function glyph(id){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',stroke:'currentColor',fill:'none','aria-hidden':'true','stroke-linecap':'round','stroke-linejoin':'round'}))svg.setAttribute(k,v);
 for(const [k,attrs] of pictograms[id]){const n=document.createElementNS(ns,k);for(const [key,value]of Object.entries(attrs))n.setAttribute(key,value);svg.append(n)}
 return svg
}
function tool(icon,label,fn,cls='bare'){
 const b=button('',fn,cls);b.title=label;b.setAttribute('aria-label',label);b.append(glyph(icon));return b
}
function ask(title,message,ok='确定',o={}){
 const d=$('modal');if(d.open)return Promise.resolve(null);
 txt('modalTitle',title);txt('modalText',message);txt('accept',ok);
 $('accept').className=o.danger?'danger':'primary';show('cancel',!o.only);show('modalField',o.value!=null);show('browse',!!o.kind);
 $('suggestCat').replaceChildren(...(o.list||[]).map(x=>new Option(x,x)));set('value',o.value??'');$('value').maxLength=o.kind?64000:30;
 $('browse').onclick=async()=>{try{const f=await api('folder',o.kind);if(f.path&&d.open)set('value',f.paths?.length>1?f.paths.join('|'):f.path)}catch(e){txt('modalText',e.message)}};
 show('continueEdit',!!o.allowOriginal);
 $('continueEdit').onclick=()=>{if(o.allowOriginal)d.close('original')};
 show('purge',!!o.purge);show('accept',!o.purgeOnly);
 $('purge').onclick=()=>{if(o.purge)d.close('purge')};
 $('cancel').onclick=()=>d.close('');$('dialogForm').onsubmit=e=>{e.preventDefault();if(o.purgeOnly)return;if(o.value!=null&&!val('value').trim())return $('value').focus();d.close('1')};
 d.returnValue='';
 return new Promise(resolve=>{d.onclose=()=>{d.onclose=null;resolve(o.allowOriginal&&d.returnValue==='original'?'original':o.purge&&d.returnValue==='purge'?'purge':d.returnValue==='1'?(o.value!=null?val('value').trim():true):null)};d.showModal();(o.value!=null?$('value'):(o.danger||o.caution)?$('cancel'):$('accept')).focus()})
}
const info=(title,message)=>ask(title,message,'知道了',{only:true});
function emptymsg(){
 txt('service',mode==='settings'?'模型管理':mode==='lib'?'资产管理':'本地推理 · 单任务');
 say(({settings:'下载完成后自动校验文件',lib:'仅显示手动添加的作品',matte:'上传或接收图片，选择抠图模型后点击立即抠图',sr:'上传原图，选择模型和倍率后点击立即放大',expand:'拖动四边与四角调整画布 · 扩展结果自动保存至本机历史',edit:'输入 @ 引用参考图，原图不会自动加入资产管理',gen:'自动保存生成历史 · 点击「添加资产」归档作品'})[mode])
}
async function single(fn){
 if(busy)return;busy=true;for(const e of all('.bar,main,#px-lib,#px-settings,.foot'))e.inert=true;
 try{await fn()}finally{busy=false;for(const e of all('.bar,main,#px-lib,#px-settings,.foot'))e.inert=false}
}
function showStep(pct,stage){
 if(device.job?.stopping)return;
 const n=clip(Math.max(+$('bar').value,Math.floor(pct)),0,100);$('bar').value=n;txt('percent',n+'%');txt('stage',stage)
}
async function progress(title,fn){
 device.begin();
 const job=device.job,stop=$('interrupt');
 stop.disabled=false;txt('stopText','强制中断');
 stop.onclick=()=>{
  if(stop.disabled)return;
  stop.disabled=true;txt('stopText','正在中断…');txt('stage','停止当前任务并清理临时文件');
  device.stop()
 };
 const d=$('progress');d.oncancel=e=>e.preventDefault();txt('progressTitle',title);$('bar').value=0;showStep(0,'准备图像');d.showModal();
 let pending=false,on=true;const started=performance.now();txt('timer','已用时 00:00');
 const clock=setInterval(()=>{const t=Math.floor((performance.now()-started)/1000);txt('timer','已用时 '+String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0'))},1000);
 const timer=setInterval(async()=>{if(pending)return;pending=true;try{const t=await api('progress');if(on&&t.busy){
  if(t.percent>=$('bar').value)showStep(t.percent,t.stage)
 }}catch{}finally{pending=false}},300);
 try{
  const out=await fn();device.check();stop.disabled=true;showStep(100,'处理完成');
  await new Promise(r=>setTimeout(r,160));return out
 }catch(err){
  if(job.stopping){
   if(!await job.stopping)throw Error('与本地服务的连接中断，无法确认模型进程已退出。请检查右上角资源占用。');
   throw Object.assign(Error('已中断本次处理'),{cancelled:true})
  }
  throw err
 }finally{on=false;clearInterval(timer);clearInterval(clock);device.job=null;stop.onclick=null;d.close();peak=null;refreshSystem()}
}

let live=null,loDirs={},toastClock,peak=null,firstRun={gen:true,edit:true,expand:true};
const toast=(s,kind='good')=>{
 const el=$('toast');txt('toastLabel',s);el.className=kind;clearTimeout(toastClock);
 if(el.showPopover){if(el.matches(':popover-open'))el.hidePopover();el.showPopover()}else el.style.display='flex';
 toastClock=setTimeout(()=>{if(el.hidePopover)el.hidePopover();else el.style.display='none'},kind==='warn'?4600:2600)
};
const duration=ms=>ms>=60000?Math.floor(ms/60000)+' 分 '+(ms%60000/1000).toFixed(1)+' 秒':(ms/1000).toFixed(1)+' 秒';
const memString=n=>Number.isFinite(n)?(n/1073741824).toFixed(1)+' GiB':'—';
const percentages=n=>Number.isFinite(n)?Math.round(n)+'%':'—';
function backendState(v){
 if(!v)return;
 $('cudaOption').disabled=!v.installed;
 show('cudaInstall',!v.installed);show('cudaBar',v.active);
 $('cudaBar').value=v.progress;txt('cudaInstall',v.active?'取消安装':'安装 CUDA 12');
 txt('cudaNote',v.active?v.stage+' · '+v.progress+'%':v.error?v.stage+'。离线安装见使用说明。':v.installed?'CUDA 12 已就绪。选择后点击「应用性能设置」。':'适用于 NVIDIA 显卡。组件从 GitHub 下载，约 1.03 GB。');
 $('cudaNote').classList.toggle('warn',!!v.error)
}
function systemStatus(snapshot){
 if(live?.cuda?.active&&snapshot.cuda?.installed)toast('CUDA 12 已安装，在性能设置中选择并应用即可');
 live=snapshot;backendState(snapshot.cuda);
 const {cpu,ram,gpu,disk,session}=live;
 const v=gpu?.total&&Number.isFinite(gpu.used)?100*gpu.used/gpu.total:null;
 const rows=[
  ['cpu','CPU',cpu,'处理器使用率'],
  ['ram','RAM',ram.load,'内存  '+memString(ram.used)+' / '+memString(ram.total)],
  ['gpu','GPU',gpu?.load,gpu?.name||'未读取到显卡计数器'],
  ['vram','GPU RAM',v,gpu?.used!=null?'显存  '+memString(gpu.used)+' / '+memString(gpu.total):'未读取到专用显存'],
  ['disk','HDD',disk?.load,disk?disk.drive+' 所在分区  '+memString(disk.used)+' / '+memString(disk.total):'未读取到磁盘容量']
 ];
 const list=[];for(const [key,label,percent,message] of rows){
  const t=root.querySelector('[data-meter="'+key+'"]'),val=key==='vram'&&v==null&&gpu?.used!=null?memString(gpu.used).replace(' GiB','G'):percentages(percent);
  t.querySelector('b').textContent=val;t.title=message+' · 点击调节性能';t.dataset.level=percent>=93?'high':percent>=80?'near':'ok';
  if($('performance').open){
   const row=ui('div','meterRow');const bar=ui('progress');bar.max=100;bar.value=percent||0;
   row.append(ui('b','',label),ui('span','muted',message),ui('span','',percentages(percent)),bar);list.push(row)
  }
 }
 if($('performance').open)$('systemRows').replaceChildren(...list);
 txt('session',session.ready?session.backend+' · '+models[session.key]+' · '+session.runs+' 次':session.busy?'加载模型中':'当前没有已缓存的模型');
 $('release').classList.toggle('resident',session.ready);
 if(!busy&&tasks.includes(mode))txt('service',session.ready?'驻留 · '+models[session.key]:'本地推理 · 单任务');
 if(peak){
  peak.ram=Math.max(peak.ram,ram.used);peak.vram=Math.max(peak.vram,gpu?.used||0);
  const metric='RAM '+percentages(ram.load)+'     GPU '+percentages(gpu?.load)+'     显存 '+(Number.isFinite(v)?percentages(v):memString(gpu?.used));
  txt('pressure',metric);$('pressure').classList.toggle('warn',ram.load>=90||v>=93);
  if($('stage').textContent.includes('解码')){peak.decodeRAM=Math.max(peak.decodeRAM,ram.used);peak.decodeVRAM=Math.max(peak.decodeVRAM,gpu?.used||0)}
 }
}
let fetchingStats=false;
async function refreshSystem(){
 if(fetchingStats)return;
 fetchingStats=true;
 try{systemStatus(await api('stats'))}catch{}finally{fetchingStats=false}
}
async function releaseResources(){
 if(busy)return;
 $('release').disabled=$('releaseMore').disabled=true;
 try{
  const data=await api('release');systemStatus(data);
  if(data.released)firstRun={gen:true,edit:true,expand:true};
  toast(data.released?'已卸载驻留模型，释放 PixelLab 占用的内存和显存':'当前没有驻留模型，无需释放');
  setTimeout(refreshSystem,1000)
 }finally{$('release').disabled=$('releaseMore').disabled=false}
}
function fillPerf(p){
 set('backend',p.backend==='cuda'&&!$('cudaOption').disabled?'cuda':'vulkan');
 options('ram',[4,6,8,10,12,16].map(n=>[n,n+' GiB']),p.ram);options('vram',[1,2,3,4,6].map(n=>[n,n+' GiB']),p.vram);
 set('idle',p.idle);set('tile',p.tile);$('batchCFG').checked=p.batch;
}
function setupStats(){
 bind('release',releaseResources);bind('releaseMore',releaseResources);
 bind('machine',async()=>{const data=await api('stats');$('performance').showModal();systemStatus(data);fillPerf(data.perf);$('performance').scrollTop=0});
 bind('cudaInstall',async()=>{
  const active=live?.cuda?.active;
  if(!active&&!await ask('安装 CUDA 12 组件','将从 GitHub 下载约 1.03 GB 的引擎和运行库。请预留 2.8 GB 临时空间。仅安装到 PixelLab 的运行目录，安装完可自行切换后端。','开始安装'))return;
  live.cuda=await api('cuda',{op:active?'cancel':'install'});backendState(live.cuda)
 });
 bind('perfClose',()=>$('performance').close());
 bind('perfDefault',()=>fillPerf({idle:10,ram:8,vram:3,batch:true,tile:'auto'}));
 bind('perfApply',async()=>{
  const prefs={backend:val('backend'),idle:+val('idle'),ram:+val('ram'),vram:+val('vram'),batch:$('batchCFG').checked,tile:val('tile')};
  if(prefs.ram>=live.ram.total/1073741824-1||live.gpu?.total&&prefs.vram>=live.gpu.total/1073741824-.5)return toast('请减小预留值，为推理留出可用空间','warn');
  if(Object.entries(prefs).some(([key,v])=>live.perf[key]!==v)){systemStatus(await api('perf',{prefs}));firstRun={gen:true,edit:true,expand:true}}
  $('performance').close();toast('性能设置已保存，将在下次推理时使用')
 });
 refreshSystem();setInterval(()=>{if(!document.hidden||busy)refreshSystem()},1800)
}
function startMeasure(s,ai){
 peak=ai?{ram:0,vram:0,decodeRAM:0,decodeVRAM:0}:null;
 txt('pressure','');show('pressure',ai);show('firstHint',false);
 const key=live?.session?.key;
 if(ai&&mode!=='sr'){
  const cold=!key||key!==s.key;
  show('firstHint',true);
  txt('firstHint',cold?'首次使用或切换模型需要校验并加载权重，可能等待较长时间。':firstRun[mode]?'首次使用此模式时可能需要加载配套组件，请耐心等待。':'将优先复用当前模型，实际驻留量由可用显存决定。')
 }
 if(peak&&live)systemStatus(live)
}

const ex='一张鲜艳黄色墙前的肩部肖像摄影。18岁可爱风格的中国女生，脸微微抬起向右倾斜，白猫放在画面左侧肩膀上。小巧尖细的下巴，细长的鼻子，长长的睫毛，透过金框圆润黄绿色镜片看着镜头，厚实光泽的粉色嘴唇微微张开，露出一点牙齿。灰褐色头发松松束成高丸子头，留有细细的刘海和后发丝。阳光照射下明亮温暖的桃色肌肤，可见细小毛孔和微妙光泽。白色上衣和浅蓝色牛仔宽肩带，金色圆环耳环和小圆形吊坠。肩膀朝正面，白猫前爪搭在左肩上，女性的手臂向下延伸，但手在画面外。白猫的脸靠近人物下巴左下方，黄绿色眼睛和粉红色鼻子。背景完全被黄色墙填充，散布树叶影子，镜片上反射出树木影像。从上方强烈阳光照射，脸颊和肩膀上有清晰明暗对比，保持猫的白毛亮度。从正面近距离位置微微仰拍，脸部占大比例，头发丸子头顶部被裁切，胸部牛仔附近处裁切下方，让人物和猫的脸都清晰可见。高饱和度黄色与浅蓝色对比，皮肤的细腻光泽，牛仔的纹理，白猫柔软的毛发，保留明快照片质感。85毫米定焦镜头，f/2.0光圈，1/500秒快门，ISO 100，自然硬光，浅景深但人物与猫眼均锐利对焦，微仰拍，照片级写实，高保真，超精细纹理，8K分辨率'
const custom='自定义',pathsJoin=(a,b)=>a+(a.includes(String.fromCharCode(92))?String.fromCharCode(92):'/')+b;
const options=(id,pairs,v)=>{const a=$(id);a.replaceChildren();for(let p of pairs){if(!Array.isArray(p))p=[p,p];a.add(new Option(p[1],p[0]))}if(v!=null)a.value=v};
const buttons=(id,labels,click)=>$(id).replaceChildren(...labels.map((l,i)=>{const b=button(l,()=>click(l,i));b.dataset.key=l;return b}));
const checkButtons=(id,label)=>[...$(id).children].forEach(b=>press(b,b.dataset.key===label));
function sourceOf(a){return a.blob||a.url}
function fmt(size){return size>=1e9?(size/1e9).toFixed(2)+' GB':size>=1e6?(size/1e6).toFixed(1)+' MB':size>=1000?Math.ceil(size/1000)+' KB':size+' B'}
function modelState(){
 if(!tasks.includes(mode)||!manifest.length)return;
 versionLabel();const m=entry(my().key),n=missing(m).length;
 txt('modelState',n?'缺 '+n+' 项 · 去安装':!(mode==='gen'&&my().versionPath&&my().versionPath!==parts[m.id]?.path)&&requiredParts(m).every(k=>parts[k]?.verified)?'已校验 · 管理':'文件齐全 · 管理');
 if(mode==='edit')txt('editHelp','只使用画布底图和提示词中 @ 引用的图片。');
 
}
function updateScan(res,clean=true){
 parts=res.parts;loras=res.loras;loDirs=res.loDirs||loDirs;
 if(clean)for(const k of ['gen','edit','expand']){
  const s=states[k],pool=available(s,k==='expand'),old=s.loras.length;
  s.loras=s.loras.filter(l=>pool.some(v=>v.name===l.name));
  if(s.loras.length!==old)say('已移除未找到的 LoRA，请检查已选列表')
 }
 modelState();loraList();if(mode==='settings')showCatalog();
 if(res.warnings?.length){say(res.warnings[0]);txt('settingsInfo',res.warnings[0])}
}
async function scan(silent=false){
 const res=await api('scan');updateScan(res);
 if(!silent&&!res.warnings?.length){const n='扫描完成 · 当前模型有 '+pool().length+' 个 LoRA';say(n)}
}
async function install(key,ids,msg){
 const list=ids.map(id=>id==='lora'?'所选流程需要匹配的本地 LoRA，放入目录后请刷新并选择':entry(id)?.name||id);
 if(await ask('模型尚未就绪',models[key]+'\n'+(msg||'请先安装或修复以下组件')+'\n\n'+list.map(x=>'•  '+x).join('\n'),'去安装')){
  groupKey=key;await go('settings');
  if(ids.includes('lora'))$('local').scrollIntoView({block:'nearest'});
  else root.querySelector('[data-part="'+ids[0]+'"]')?.scrollIntoView({block:'nearest'})
 }
}

function loraList(){
 if(!['gen','edit'].includes(mode))return;
 const a=my().loras,avail=pool().filter(l=>!a.some(x=>x.name===l.name));
 const updateWeight=change;
 txt('loraCount',a.length+' / 5');
 const stack=$('stack');stack.replaceChildren();
 a.forEach((l,i)=>{
  const row=ui('div','lrow'),title=ui('div','loraName'),name=ui('span','ellipsis',l.name.split('/').pop().replace(/\.safetensors$/i,'')),weight=ui('input');
  const remove=tool('x','移除 '+l.name,()=>{a.splice(i,1);loraList();change()},'bare loraRemove');
  const tag=ui('span','loraIndex',String(i+1).padStart(2,'0'));
  name.title=l.name;title.append(tag,name);
  const adjust=ui('div','loraAdjust'),slider=ui('input'),caption=ui('span','', '权重');
  weight.type='number';slider.type='range';
  for(const el of [weight,slider]){
   el.setAttribute('aria-label',l.name+(el===weight?' 权重':' 权重滑块'));
   el.step='.05';el.min='-2';el.max='2';el.value=l.weight
  }
  weight.oninput=()=>{if(!weight.value)return;l.weight=clip(+weight.value,-2,2);slider.value=l.weight;updateWeight()};
  weight.onblur=()=>{weight.value=l.weight};
  slider.oninput=()=>{weight.value=slider.value;l.weight=+slider.value;updateWeight()};
  adjust.append(caption,slider);
  row.append(title,weight,remove,adjust);stack.append(row)
 });
 const prompt=!pool().length?'未检测到 LoRA':a.length>=5?'已达到 5 个上限':!avail.length?'已选全部 LoRA':'＋ 选择 LoRA 模型';
 options('add',[['',prompt],...avail.map(l=>[l.name,l.recommended?'推荐 · '+l.name:l.name])],'');$('add').disabled=!avail.length||a.length>=5;
 $('loraCount').title='最多 5 个，权重范围 −2 至 2，默认 1';
}
$('add').onchange=()=>{const n=val('add'),a=my().loras;if(n&&a.length<5&&pool().some(l=>l.name===n)&&!a.some(l=>l.name===n)){a.push({name:n,weight:1});loraList();change()}};
function params(){
 if(!tasks.includes(mode))return;
 const s=my();s.key=val('model')||s.key;
 if(mode==='matte')return;
 if(mode!=='sr')s.prompt=val('prompt');
 if(s.r===custom&&!(mode==='expand'&&s.mp)){s.w=+val('w');s.h=+val('h')}
 if(mode!=='sr')getSampling(s);
 
 if(mode==='sr')s.strength=+val('strength')
}
function mattePanel(){
 const s=states.matte,t=matteTypes[s.key],ext=!!store?.comfy;
 txt('matteTag',t[1]);txt('matteUse',t[2]);txt('matteFile',entry(s.key).parts[0].local);
 show('gpuOpt',ext);$('matteGpu').checked=s.gpu;
 txt('matteDevice',s.gpu&&ext?'优先 CUDA · 可回退 CPU':'内置 CPU');
 txt('cutHelp','保留原图尺寸和已有透明度。抠图结果会保留在历史中。'+(ext?'':'在模型管理中关联支持 CUDA 的 ComfyUI 可启用加速。'))
}
$('matteGpu').onchange=()=>{states.matte.gpu=$('matteGpu').checked;mattePanel()};
function setup(){
 const s=my(),gen=mode==='gen',edit=mode==='edit',xp=mode==='expand',sr=mode==='sr';
 const cut=mode==='matte';
 const group=cut?Object.keys(matteTypes):gen?['qt','kt']:xp?['qt']:edit?['qt']:['sr','flash'];
 options('model',group.map(k=>[k,models[k]]),s.key);
 root.dataset.mode=mode;replaceAt=-1;$('file').multiple=edit;show('refs',edit);show('mention',false);
 txt('sideTitle',gen?'生成参数':names[mode]);txt('modelLabel',cut?'抠图模型':gen?'模型':edit?'图片编辑模型':xp?'扩图模型':'放大模型');
 show('openTpl',gen);show('clearPrompt',edit);show('reset',gen);show('upload',cut||sr);show('uploadCanvas',xp);show('promptWrap',!sr&&!cut);show('lora',gen||edit);
 show('sizeGroup',!cut);show('transfers',!cut);
 show('tuneHead',!sr&&!cut);show('tuneGrid',!sr&&!cut);
 show('sceneHelp',xp);
 if(xp){Object.assign(s,{neg:'',cfg:1,loras:[]})}
 $('sendEdit').title=edit?'将当前结果添加到参考图':'发送至图片编辑';
 $('sendEdit').lastChild.textContent=edit?'加到参考图':'图片编辑';
 $('sendExpand').title=xp?'在当前结果上继续扩图':'发送至图片扩展';
 $('sendSr').title=sr?'以放大结果为新原图':'发送至高清放大';
 if(cut)mattePanel();
 txt('promptLabel',gen?'提示词':xp?'扩图提示词':'编辑提示词');set('prompt',s.prompt||'');
 $('prompt').placeholder=gen?'描述你想要的画面…':xp?'留空使用「保持画面不变，扩展内容」，也可描述新增内容…':cur.edit?'描述要对画布图片进行的修改，可用 @ 引用其他参考图':'输入 @ 选择参考图，例如将 @图1 的背景换成 @图2 的场景';
 txt('sizeLabel',gen?'画幅尺寸':edit?'输出尺寸':xp?'扩展画布':'输出倍率');
 show('swap',!sr);show('lock',false);show('strip',true);$('options').className=sr?'grid3':'grid4';
 show('pick',!gen);show('example',gen);
 txt('emptyTitle',cut?'选择要抠图的图片':gen?'创作你的第一张图片':edit?'图片编辑画布':xp?'选择要扩展的图片':'选择要放大的图片');
 txt('emptyHint',gen?'输入提示词，选择模型和画幅':edit?'输入 @ 调用参考图，或拖入左侧参考图、底部历史图开始编辑':xp?'上传原图后，拖动画布边框调整留白':'点击上传或拖入文件 · PNG / JPG / WebP');
 txt('runText',cut?'立即抠图':gen?'生成预览':edit?'立即生成':xp?'立即扩图':'立即放大');
 for(const k of tasks)show(k,k===mode);
 show('gen',!sr&&!cut);if(!sr&&!cut)samplingUI(s);if(sr)set('strength',s.strength);
 const labels=cut?['原图']:sr?['1×','2×','4×']:[...((edit||xp)?['原图']:[]),...Object.keys(sizes),...(s.key.startsWith('k')?['19:13','13:19']:[]),...(edit||xp?['21:9']:[]),custom];
 if(!labels.includes(s.r))s.r=edit||xp?'原图':'16:9';
 buttons('options',labels,l=>{
  if(s.r===l)return;
  if(l===custom){const p=plan();s.w=p.w||1024;s.h=p.h||1024;set('w',s.w);set('h',s.h);if(xp){s.baseW=p.refW;s.baseH=p.refH;s.mp=0}}
  s.r=l;change();if(xp)resetPreview()
 });
 set('w',s.w||'');set('h',s.h||'');modelState();loraList();queueUI();controls()
}



function pair(key,r,mp){
 if(r===custom||!mp)return '';
 if(key==='qt')return mp===4&&sizes[r]?'official':'';
 if(key==='kt'&&mp===1&&kSizes[r])return 'official';
 if(key==='kt'&&((mp===4&&r==='1:1')||(mp===2.25&&['16:9','9:16'].includes(r))))return 'official';
 return key==='kt'&&mp===2?'community':''
}
function markSizes(s,p){
 const gen=mode==='gen',hide=s.r===custom;
 show('recLegend',gen&&!hide);
 const k=s.key;
 const label=t=>t==='official'?'官方':'社区';
 for(const b of $('options').children){
  const r=b.dataset.key;
  delete b.dataset.choice;delete b.dataset.other;
  if(!gen||r===custom)continue;
  const active=pair(k,r,s.mp),tiers=targets(k).filter(n=>pair(k,r,n));
  if(active&&!hide)b.dataset.choice=active;
  else if(!hide&&tiers.length){b.dataset.choice=pair(k,r,tiers[0]);b.dataset.other='1'}
  const hint=tiers.map(n=>label(pair(k,r,n))+' '+n+'M').join(' / ');
  b.title=r+' · '+(hint||(k.startsWith('k')?'按目标面积折算':'可选比例'));
  b.setAttribute('aria-label',b.title)
 }
 for(const b of $('mp').children){
  delete b.dataset.choice;
  if(!gen||hide){b.removeAttribute('aria-label');b.title='';continue}
  const mp=parseFloat(b.dataset.key),choice=pair(k,s.r,mp);
  if(choice)b.dataset.choice=choice;
  b.title=b.dataset.key+' · '+(choice?label(choice)+(choice==='community'&&k==='kt'?'参考像素档':'参考组合'):'按比例换算');
  b.setAttribute('aria-label',b.title)
 }
 const t=$('mpHint');delete t.dataset.choice;
 if(!gen||hide)return;
 const choice=pair(k,s.r,s.mp),size=dim(p.w,p.h);
 if(choice)t.dataset.choice=choice;
 const notes={
  qt:'官方七种画幅均在 4M 档，小尺寸按比例折算',
  kt:'建议 1M 或 4M 方图，16:9 / 9:16 可用 2.25M',

 };
 let message=choice?label(choice)+'画幅 · '+size:notes[k];
 if(k==='kt'&&s.mp===2)message='社区 2M 参考 · 比例按面积折算，建议 Euler + Beta';
 if(k==='kt'&&s.mp===1&&s.r!=='1:1'&&choice)message='Krea 演示画幅 · '+size;
 if(k==='kt'&&(Math.min(p.w,p.h)<1024||Math.max(p.w,p.h)>2048)){
  message+='。ComfyUI 建议两边在 1024～2048 px'+(['9:16','16:9'].includes(s.r)?'，可选 2.25M':'')
 }

 t.textContent=message+(s.mp>=3?' · 高占用':'');
 t.title=message+'。1M 以 1024 × 1024 为基准，实际尺寸为 '+size+' px。'
}

const targets=key=>key==='kt'?[1,2,2.25,3,4]:[1,2,3,4];
function mpButtons(s,p){
 const xp=mode==='expand',hide=mode==='matte'||mode==='sr'||(xp?cropping:s.r===custom);
 show('mpGroup',!hide);if(hide)return;
 const mp=targets(s.key),qwen=s.key.startsWith('q'),edit=mode==='edit';
 if(edit||xp)mp.unshift(0);
 const labels=mp.map(i=>i?i+'M':'原尺寸');
 if($('mp').dataset.tiers!==labels.join()){
  $('mp').dataset.tiers=labels.join();
  buttons('mp',labels,l=>{
   const state=my();state.mp=parseFloat(l)||0;
   if(mode==='expand'&&state.r===custom&&!state.mp){
    set('w',state.w);set('h',state.h)
   }
   change();if(mode==='expand')resetPreview()
  });
  $('mp').style.gridTemplateColumns='repeat('+labels.length+', minmax(0,1fr))'
 }
 checkButtons('mp',s.mp?s.mp+'M':'原尺寸');
 for(const b of $('mp').children)b.disabled=xp&&!!p.none;
 if(xp){
  if(!p.none&&s.r===custom){
   if(document.activeElement!==$('w'))set('w',p.w);
   if(document.activeElement!==$('h'))set('h',p.h)
  }
  txt('mpActual',p.none||p.err?'':'约 '+(p.w*p.h/1048576).toFixed(2)+'M');
  txt('mpHint',p.none?'上传图片后可选择目标像素数':!s.mp?'按原图与扩展边距计算尺寸':(p.resized?'等比缩小底图以适应目标尺寸':'按当前画幅计算目标尺寸')+(s.mp>=3?' · 高占用':''));
  $('mpHint').title='1M 按 1024 × 1024 计算，输出尺寸与模型网格对齐。选原尺寸可恢复本次切换前的画布。';
  return
 }
 const text=qwen?'4M 参考官方画幅，较低档按比例折算':'1M 可选 1:1、19:13、13:19 官方画幅';
 const caution=s.mp>=3?' · 高占用':'';
 const kHint=s.mp===1?'1M 可选 1:1、19:13、13:19 官方画幅':s.mp===4&&s.r==='1:1'?'官方 2K 方图':'按目标像素与所选比例折算';
 txt('mpActual',p.none||p.err?'':'约 '+(p.w*p.h/1048576).toFixed(2)+'M');
 txt('mpHint',edit&&!s.mp?'原图比例使用当前参考图尺寸，其他比例按面积换算':(s.key.startsWith('k')?kHint:text)+caution);
 $('mpHint').title=text+'。1M 按 1024 × 1024 计算，实际宽高需对齐模型网格。'
}
// Match image editing presets while respecting the existing expansion frame.
function pixelDimensions(key,r,mp,i,j,fallback){
 const grid=entry(key)?.align||16;
 if(key==='kt'&&mp===1&&kSizes[r])return kSizes[r];
 if(key==='qt'&&mp===4&&sizes[r])return sizes[r];
 return [i/j,j/i].map(v=>Math.max(grid,grid*Math.round(Math.sqrt((mp?1048576*mp:fallback)*v)/grid)))
}
function plan(){
 const s=my(),a=mode==='edit'?usedRefs()[0]:current(),r=s.r,edit=mode==='edit',xp=mode==='expand';let w=s.w,h=s.h,x=0,y=0,refW=a?.w,refH=a?.h;
 if(mode!=='gen'&&!a)return {w:0,h:0,none:true};
 if(mode==='expand'&&cropping)return {w:a.w,h:a.h,x:0,y:0,refW:a.w,refH:a.h,dx:0,dy:0,expand:false};
 if(mode==='matte')return {w:a.w,h:a.h,err:Math.max(a.w,a.h)>16384||a.w*a.h>72000000?'单边上限 16,384 px，总计不超过 7,200 万像素':''};
 if(r===custom&&xp){refW=s.baseW||a.w;refH=s.baseH||a.h}
 if(r!==custom){
  if(mode==='sr'){w=a.w*parseInt(r,10);h=a.h*parseInt(r,10)}
  else if((edit&&!s.mp||xp)&&r==='原图'){w=a.w;h=a.h}
  else if(xp){
   const [i,j]=r.split(':').map(Number);
   w=Math.max(a.w,Math.round(a.h*i/j));h=Math.max(a.h,Math.round(a.w*j/i))
  }else{
   const [i,j]=r==='原图'?[a.w,a.h]:r.split(':').map(Number);
   [w,h]=pixelDimensions(s.key,r,s.mp,i,j,a?.w*a?.h)
  }
 }
 if(xp&&s.mp&&w>0&&h>0){
  const [i,j]=r==='原图'||r===custom?[w,h]:r.split(':').map(Number);
  const [tw,th]=pixelDimensions(s.key,r,s.mp,i,j);
  // Preserve the fractional margins on reduction. Never upscale the reference.
  const scale=Math.min(1,tw/w,th/h);
  refW=Math.max(1,Math.min(tw,Math.round(refW*scale)));
  refH=Math.max(1,Math.min(th,Math.round(refH*scale)));
  w=tw;h=th
 }
 let err='';
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0)err='请输入大于零的整数宽高';
 else if(Math.max(w,h)>16384||w*h>72000000)err='单边上限 16,384 px，总计不超过 7,200 万像素';
 else if(xp&&(w<refW||h<refH))err='扩展画布不能小于原图区域 '+dim(refW,refH);
 else if(mode==='sr'&&(w>a.w*4||h>a.h*4))err='单次放大上限为 4 倍';
 const dx=xp?w-refW:0,dy=xp?h-refH:0;
 if(xp){x=Math.round(dx*s.x);y=Math.round(dy*s.y)}
 return {w,h,refW,refH,dx,dy,x,y,err,expand:xp&&!err&&(dx>0||dy>0),resized:xp&&(refW!==a.w||refH!==a.h)}
}
function controls(){
 const a=current(),s=my(),p=plan(),gen=mode==='gen',edit=mode==='edit',xp=mode==='expand',sr=mode==='sr';
 const cut=mode==='matte';
 const err=p.err||kError(s)||(cut?'':(edit?refIssue(s):'')|| (!sr&&s.seed!==''&&(!Number.isInteger(+s.seed)||+s.seed<0||+s.seed>4294967295)?'随机种子范围 0～4294967295':!sr&&(!Number.isFinite(s.cfg)||s.cfg<1||s.cfg>15)?'CFG 范围 1～15':!sr&&(!Number.isInteger(s.steps)||s.steps<1||s.steps>100)?'采样步数须为 1 到 100 的整数':''));
 txt('err',err);show('err',!!err);expansionWarning(p);
 $('run').disabled=(!sr&&!!err)||!!p.none||((gen||edit)&&!s.prompt.trim())||(xp&&(!p.expand||!!cropping));
 show('custom',s.r===custom);show('sizeGroup',!cut);mpButtons(s,p);checkButtons('options',s.r);markSizes(s,p);
 highlightRefs();txt('char',(s.prompt||'').length+' / 2048');txt('wh',p.err?'尺寸无效':p.none?'':dim(p.w,p.h));
 if(gen||edit){
  const n=entry(s.key).align,aw=Math.ceil(p.w/n)*n,ah=Math.ceil(p.h/n)*n;
  txt('suggest',p.none||p.err?'':((p.w%n||p.h%n)?'将按 '+dim(aw,ah)+' 生成，再裁切':'已对齐 '+n+' px')+(p.w*p.h>4450000?' · 超出常用像素范围':''));
  if(edit&&!p.none&&!p.err){
   const size=editSizing(p);
   if(size.lines.length)txt('suggest','尺寸偏大 · 可继续或缩放，建议输出 '+dim(size.output.w,size.output.h))
  }
  if(gen){$('example').disabled=!!s.prompt.trim();txt('emptyHint',s.prompt.trim()?'参数就绪后，点击「生成预览」':'输入提示词，选择模型和画幅')}
 }else if(xp){
  txt('suggest',a?'原图区域 '+dim(p.refW,p.refH)+' · 仅向外扩展':'请先上传图片');
  show('position',!!a);
  if(a){
   const pads=[p.x,p.dx-p.x,p.y,p.dy-p.y];
   for(const [i,k] of [...'LRTB'].entries())if(document.activeElement!==$('pad'+k))set('pad'+k,Math.max(0,pads[i]));
   for(const [i,b]of [...$('anchors').children].entries()){
    const x=i%3/2,y=Math.floor(i/3)/2;
    b.disabled=!p.expand||(!p.dx&&x!==.5)||(!p.dy&&y!==.5);
    press(b,(p.dx?s.x:.5)===x&&(p.dy?s.y:.5)===y)
   }
   txt('insets',p.expand?dim(p.refW,p.refH):'请拉开画布边框')
  }
 }else{
  if(cut)txt('matteSize',a?dim(a.w,a.h):'同原图');
  else{txt('strengthNum',s.strength);txt('inputSize',a?dim(a.w,a.h):'—');txt('outputSize',!a?'—':dim(p.w,p.h))}
 }
 const out=result(),visible=out||a;
 show('previewTools',!!visible);$('zone').classList.toggle('interactive',!!visible);
 show('xpPrevious',xp&&!!origins.get(a)?.original);
 if(xp){
  let msg=out?'结果已作为新底图，可继续扩图 · Ctrl+Z 撤销':!a?'上传图片后，调整扩展尺寸并填写提示词。':!p.expand?'选择画幅、输入边距或向外拖动边框。':'按目标尺寸直接编辑，主体位置和细节可能变化。';
  if(p.expand){
   const {W,H}=Expansion.budget(p.w,p.h),fraction=p.refW*p.refH/(p.w*p.h);
   if(p.resized)msg='已选择缩小底图，按 '+dim(p.refW,p.refH)+' 合成。';
   if(W!==p.w||H!==p.h)msg+=' 推理时补齐至 '+dim(W,H)+'，完成后裁去多余像素。';

  }
  txt('xpHelp',msg);
 }
 show('zoneTools',!cropping);
 show('scaleRef',edit&&!!cur.edit);$('scaleRef').disabled=loading;
 show('placeMode',xp&&!!a&&!cropping);
 show('crop',xp&&!!a&&!cropping);$('crop').disabled=loading||!!p.err;
 show('cropTools',!!cropping&&xp);
 if(cut){
  txt('runText',out?'重新抠图':'立即抠图');
  if(out?.run?.empty){txt('err','未识别到明显主体，透明度很低。可切换其他抠图模型重试。');show('err',true)}
  txt('matteDevice',out?.run?.backend?.split(' · ').at(-1)||(s.gpu&&store.comfy?'优先 CUDA · 可回退 CPU':'内置 CPU'))
 }
 if(!xp)switchPlacement(false);
 show('edges',xp&&!!a&&!p.err&&!cropping);frame.classList.toggle('bounds',xp&&!!a&&!p.err&&!cropping);
 for(const k of ['sendEdit','sendSr','export','sendExpand','sendMatte'])$(k).disabled=!out||loading;
 $('view').disabled=!visible||loading;$('save').disabled=!out||isAdded(out)||loading;
 txt('saveLabel',isAdded(out)?'已添加资产':'添加资产');show('save',!!out||gen);
 const area=out||(xp&&a&&!p.err?p:a)||p;
 txt('metric',!area.w||!area.h?'等待输入':dim(area.w,area.h));txt('ratio',!area.w||!area.h?'—':ratio(area.w,area.h));
 txt('title',visible?(edit?'待编辑 · ':'')+visible.name+(out&&!isAdded(out)?' · 未存入资产':''):gen?'尚未生成':'等待上传');
 return p
}
function change(){
 params();
 if(mode==='gen'){controls();if(current())say('新参数待生成 · 发送与导出使用当前作品')}
 else{
  if(mode==='expand'){
   const a=current();
   results.expand=a&&expandRecords.includes(a)&&!plan().expand&&!plan().err?a:null;
   paint();return
  }
  if(mode==='edit'&&cur.edit===results.edit&&cur.edit){paint();return}
  const had=!!results[mode];results[mode]=null;dispose(after);after=null;
  if(had&&mode==='edit'&&!cur.edit){clearStage();film();show('blank',true);controls();return}
  if(had){resetPreview();film()}
  paint()
 }
}



const dispose=a=>{if(!a)return;if(a.tagName==='CANVAS'){a.width=0;a.height=0}else a.removeAttribute('src')};
async function decode(src,max=0){
 const pic=new Image(),o=typeof src==='string'?null:URL.createObjectURL(src);pic.src=o||src;
 try{
  await pic.decode();const w=pic.naturalWidth,h=pic.naturalHeight;
  if(w*h>100000000||Math.max(w,h)>32767)throw Error('图像超过预览上限');
  if(!max||Math.max(w,h)<=max)return pic;
  const z=max/Math.max(w,h),c=canvas(w*z,h*z);const ct=c.getContext('2d');ct.imageSmoothingQuality='high';ct.drawImage(pic,0,0,c.width,c.height);dispose(pic);return c
 }finally{if(o)URL.revokeObjectURL(o)}
}
function canvas(w,h){const c=document.createElement('canvas');c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));return c}

function clearStage(){
 if(cropping)quitCrop();
 resetPreview();
 epoch++;loading=false;dispose(img);img=null;drag=null;$('surface').width=$('surface').height=1;
 for(const k of ['frame','wipe','outline','cut'])show(k,false);$('film').replaceChildren()
}
function render(c,b,a,p,m,s){
 c.save();c.imageSmoothingQuality='high';
 if(m==='expand')c.drawImage(b,p.x,p.y,p.refW,p.refH);
 else c.drawImage(b,0,0,p.w,p.h);
 c.restore()
}
const asPNG=c=>new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(Error('PNG 编码失败')),'image/png'));
const crcData=Uint32Array.from({length:256},(_,n)=>{for(let l=0;l<8;l++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
const ui32=v=>{const out=new Uint8Array(4);new DataView(out.buffer).setUint32(0,v);return out};
function block(type,bytes){
 const tag=new TextEncoder().encode(type);let crc=4294967295;
 for(const z of [tag,bytes])for(const byte of z)crc=crcData[(crc^byte)&255]^(crc>>>8);
 return [ui32(bytes.length),tag,bytes,ui32((crc^4294967295)>>>0)]
}
async function encode(pic,a,p,m,s){
 const {w,h}=p,seg=w*h>10500000&&typeof CompressionStream==='function',rows=seg?Math.ceil(650000/w):h,c=canvas(w,rows);
 try{
  const ctx=c.getContext('2d',{willReadFrequently:seg});if(!seg){render(ctx,pic,a,p,m,s);return await asPNG(c)}
  const out=[new Uint8Array([137,80,78,71,13,10,26,10]),...block('IHDR',new Uint8Array([...ui32(w),...ui32(h),8,6,0,0,0]))];
  const zip=new CompressionStream('deflate'),writer=zip.writable.getWriter(),reader=zip.readable.getReader(),stride=w*4;
  const drain=(async()=>{while(true){const {done,value}=await reader.read();if(done)break;out.push(...block('IDAT',value))}})();
  for(let y=0;y<h;y+=rows){
   const n=Math.min(rows,h-y);ctx.resetTransform();ctx.clearRect(0,0,w,rows);ctx.translate(0,-y);render(ctx,pic,a,p,m,s);
   const data=ctx.getImageData(0,0,w,n).data,bytes=new Uint8Array(n*(stride+1));
   for(let i=0;i<n;i++){const t=i*stride,k=t+i;bytes[k]=1;for(let j=0;j<stride;j++)bytes[k+j+1]=data[t+j]-(j<4?0:data[t+j-4])}
   await writer.write(bytes);if(y%(rows*3)===0){say('分段编码 PNG · '+Math.round((y+n)/h*100)+'%');await new Promise(r=>setTimeout(r,0))}
  }
  await writer.close();await drain;out.push(...block('IEND',new Uint8Array()));return new Blob(out,{type:'image/png'})
 }finally{dispose(c)}
}
const editRecords=[],expandRecords=[],srRecords=[],matteRecords=[],origins=new WeakMap();
const historyList=()=>mode==='matte'?matteRecords:mode==='sr'?srRecords:mode==='edit'?editRecords:mode==='expand'?expandRecords:records;
const historyTitle=()=>mode==='matte'?'抠图历史':mode==='sr'?'放大历史':mode==='expand'?'扩展历史':mode==='edit'?'图片编辑历史':'生成历史';
const historyGroups={gen:records,edit:editRecords,expand:expandRecords,sr:srRecords,matte:matteRecords};
async function bytesOf(a){
 if(a?.blob)return a.blob;
 if(!a?.url)throw Error('缺少图像文件');
 const r=await fetch(a.url);if(!r.ok)throw Error('无法读取图像文件，请检查文件位置');return r.blob()
}
function previewBlob(url){
 const raw=atob(url.split(',')[1]);
 return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'image/webp'})
}
function attachHistory(a,row){
 const {mode:kind,inputs,refIndex,state,crop}=row;
 if(kind==='edit')origins.set(a,{refs:inputs,refIndex});
 else if(kind!=='gen')origins.set(a,{original:inputs[0],state,crop})
}
function restoreHistory(h){
 const saved=new Map(works.filter(a=>a.historyId).map(a=>[a.historyId,a.id]));
 for(const row of h?.rows||[]){
  const a=row.result;
  if(!Object.hasOwn(historyGroups,row.mode)||!a?.params||!a?.historyId)continue;
  if(saved.has(a.historyId))a.savedId=saved.get(a.historyId);
  if(['gen','edit'].includes(row.mode)&&a.params.key==='q'){
   a.params={...a.params,key:'qt',steps:8,sampler:'Euler',scheduler:'manual',cfg:1,neg:'',loras:[]};
   delete a.params.versionPath
  }
  if(row.mode==='edit'&&!['qt'].includes(a.params.key))a.params={...structuredClone(states.edit),prompt:a.prompt||''};
  if(row.mode==='expand'){
   const upgrade=({lockOriginal,autoOutpaint,...p})=>({...p,key:'qt',loras:[],neg:'',cfg:1,turboEdit:true,
    ...(!p.turboEdit?{steps:8,sampler:'Euler',scheduler:'manual',prompt:defaultScene}:{})});
   a.params=upgrade(a.params);if(row.state)row.state=upgrade(row.state)
  }
  if(row.mode==='gen'&&!entry(a.params.key)?.align)a.params={...def(),prompt:a.prompt||''};
  attachHistory(a,row);historyGroups[row.mode].push(a);
  if(row.mode==='gen')seq=Math.max(seq,Number(/^作品 (\d+)$/.exec(a.name)?.[1])||0)
 }
}
async function persistHistory(kind,out){
 try{
  const src=origins.get(out)||{},sources=src.refs||(src.original?[src.original]:[]);
  const {blob,thumb:preview,...result}=out;
  const chunks=[blob,previewBlob(preview)];
  const inputs=[];
  for(const a of sources){
   chunks.push(await bytesOf(a));
   const {name,w,h,raw,historyId,prompt,savedId}=a;
   inputs.push({name,w,h,raw,historyId,prompt,savedId})
  }
  if(kind==='edit')for(const [i,a] of sources.entries()){
   const data=a.thumb?.startsWith('data:image/webp;')?a.thumb:await thumb(chunks[i+2]);
   chunks.push(previewBlob(data))
  }
  const meta={mode:kind,result,inputs,sizes:chunks.map(b=>b.size),state:src.state,crop:src.crop,refIndex:kind==='edit'?Math.max(0,src.refIndex):src.refIndex};
  const row=await api('saveHistory',device.packet(meta,chunks));
  Object.assign(out,row.result);
  delete out.blob;
  attachHistory(out,row);
  return true
 }catch(e){
  await info('历史记录未保存','当前结果可继续查看，请先导出 PNG 或添加到资产库。请检查磁盘空间和目录写入权限。\n\n'+e.message);
  return false
 }
}
async function clearSaved(list){
 const ids=list.map(a=>a.historyId).filter(Boolean);
 if(!ids.length)return;
 const closing=new Set(ids);
 // Keep any reference currently being edited readable when its owning record is removed.
 const hold=async a=>{
  if(!a||(!closing.has(a.url?.split('/')[1])&&!closing.has(a.thumb?.split('/')[1])))return a;
  const blob=await bytesOf(a);
  return {...a,blob,thumb:mode==='edit'?await thumb(blob):null,url:undefined,historyId:undefined}
 };
 let inputs=refs,base=cur[mode];
 if(mode==='edit'){
  inputs=[];for(const a of refs)inputs.push(await hold(a));base=refIndex<0?await hold(cur.edit):inputs[refIndex]||null
 }else if(mode==='expand'&&list.includes(base)){
  // Restore the saved input when removing the last visible expansion.
  const old=origins.get(base)?.original;
  base=expandRecords.length===list.length&&old?await hold(old).catch(()=>null):null
 }else if(mode!=='gen')base=await hold(base);
 const res=await api('forgetHistory',{mode,ids});
 if(mode==='edit')refs=inputs;
 if(mode!=='gen')cur[mode]=base;
 if(res.residual)await info('历史记录已移除','有文件仍在使用或目录中存在额外文件，部分内容保留在历史记录目录中。')
}

function nextCanvas(a){
 cur.expand=results.expand=a;
 const {w,h}=a;
 states.expand={...structuredClone(a.params),w,h,r:'原图',baseW:w,baseH:h,mp:0,x:.5,y:.5};
 switchPlacement(true);setup()
}
async function recallExpansion(a){
 nextCanvas(a);
 await loadStage();await scan(true)
}
bind('xpPrevious',()=>single(async()=>{
 const item=current(),prev=origins.get(item);
 if(!prev?.original)return;
 // The pending canvas may have a different aspect ratio than its source.
 // Restore one editable document, never a stale result layered over its margins.
 cur.expand=expandRecords.find(a=>a.historyId&&a.historyId===prev.original.historyId)||prev.original;
 states.expand=structuredClone(prev.state||item.params);
 const p=plan();
 results.expand=!p.err&&!p.expand&&expandRecords.includes(cur.expand)?cur.expand:null;
 switchPlacement(true);setup();await loadStage();say('已恢复上一步底图和边距')
}));
async function recallSr(a){
 const src=origins.get(a);if(!src)return;
 cur[mode]=src.original;results[mode]=a;states[mode]=structuredClone(a.params);
 set('compare',50);setup();await loadStage();await scan(true)
}
function recall(a){
 return ['sr','matte'].includes(mode)?recallSr(a):mode==='expand'?recallExpansion(a):mode==='edit'?recallEdit(a):go('gen',a)
}
async function recallEdit(a){
 const src=origins.get(a);if(!src)return;
 refs=src.refs.slice(0,a.params.queueLength??src.refs.length);states.edit=structuredClone(a.params);
 await editBase(a);await scan(true)
}
function film(){
 if(!tasks.includes(mode))return;
 const editing=mode==='edit',xp=mode==='expand',sr=mode==='sr',cut=mode==='matte',list=historyList();
 $('strip').classList.toggle('editHistory',editing||xp||sr||cut);
 txt('recent',historyTitle());txt('recentN',list.length);
 txt('filmEmpty',cut?'抠图结果自动保存在本机。点击记录可恢复原图和透明结果。':sr?'放大后可点击记录，拖动分界线对比原图与结果。':xp?'扩展记录自动保存在本机。点击或拖到画布继续扩图。':editing?'结果自动保存在本机。点击记录可恢复参考图、提示词和参数。':'生成结果自动保存到本机，下次打开可继续查看。');
 show('filmEmpty',!list.length);$('clear').disabled=!list.length;
 $('film').replaceChildren(...list.map(a=>{
  const c=ui('div','record'),b=button('',()=>single(()=>recall(a)),'pic'),im=new Image();
  if(editing||xp){
   b.draggable=true;im.draggable=false;
   b.ondragstart=e=>{
    dragRecord=a;e.dataTransfer.effectAllowed='copy';
    e.dataTransfer.setData('application/x-pixellab-history',mode)
   };
   b.ondragend=endRecordDrag;
   b.oncontextmenu=xp?e=>pictureMenu(e,a):e=>openMenu(e,[
    ['image-plus','添加到画布',()=>single(()=>editBase(a))],
    ['folder-plus','添加到参考图',()=>single(()=>addReference(a))],
    ['zoom-in','查看图片',()=>view(a)],['copy','复制图片',()=>copyImage(a)]
   ])
  }else b.oncontextmenu=e=>pictureMenu(e,a);
  im.loading='lazy';im.alt=a.name;im.src=a.thumb;b.append(im);press(b,a===result());
  const added=isAdded(a),save=tool(added?'check':'folder-plus',added?'取消添加资产':'添加资产',()=>single(()=>toggleAsset(a)),'');
  press(save,added);const del=tool('trash-2','删除记录',()=>single(()=>forget(a)),'');
  const bar=ui('div','quick');bar.append(save,del);c.append(b,bar);
  b.title=cut?models[a.params.key]+' · '+a.parent+' · '+dim(a.w,a.h):sr?'对比原图和放大结果 · '+a.parent+' · '+dim(a.w,a.h):xp?'拖到画布继续扩图 · '+a.parent+' · '+dim(a.w,a.h)+' px':editing?'点击恢复参数，拖到画布继续编辑或拖到左侧作为参考图 · '+a.parent:a.name;
  if(a.historyTime)b.title+='\n'+new Date(a.historyTime).toLocaleString('zh-CN',{hour12:false});
  if(a.params?.key==='kt'&&a.effects?.二次采样)b.title+='\n二次采样 · '+a.effects.二次采样;
  if(a.elapsedMs!=null){
   const time=ui('span','elapsed',duration(a.elapsedMs));
   b.title+='\n总耗时 '+duration(a.elapsedMs)+' · 包含校验、加载、推理与缩略图处理'+(a.run?(a.run.warm?' · 复用引擎':' · 新启动引擎'):' · 本地调整');
   if(a.run?.times?.vae_decode)b.title+='\n解码 '+duration(a.run.times.vae_decode);
   if(a.run?.peak?.ram)b.title+='\n系统内存峰值 '+memString(a.run.peak.ram)+(a.run.peak.vram?' · 显存 '+memString(a.run.peak.vram):'');
   c.append(time)
  }
  if(editing||xp||sr||cut){
   const type=origins.get(a)?.crop?'裁剪':cut?models[a.params.key]:sr?a.params.r:xp?a.w+'×'+a.h:(origins.get(a)?.refs.length||1)+' 张参考图';
   const label=ui('span','editTag',type);c.append(label)
  }
  return c
 }))
}
async function forget(item){
 const list=historyList(),derived=mode!=='gen',active=result(),idx=list.indexOf(item);
 if(item&&idx<0)return;
 if(!item&&!await ask('清空'+historyTitle(),'将从磁盘删除本模块的 '+list.length+' 条历史记录及其输入副本。其他模块的历史、上传原文件和已加入资产库的作品均会保留。','清空记录',{danger:true}))return;
 const removed=item?[item]:list.slice(),repaint=!item||active===item||mode==='expand'&&item===cur.expand;
 await clearSaved(removed);
 if(item)list.splice(idx,1);else list.length=0;
 for(const a of removed)origins.delete(a);
 if(repaint){
  if(derived){
   if(list.length)await recall(list[0]);
   else{
    if(mode==='expand'){
     if(removed.includes(cur.expand))cur.expand=null;
     if(cur.expand)resetImage(cur.expand)
    }
    results[mode]=null;setup();await loadStage()
   }
  }else{cur.gen=list[0]||null;await loadStage()}
 }else{if(mode==='edit')queueUI();film();controls()}
 say(item?'已删除这条记录':'已清空'+historyTitle()+'，资产库中的作品已保留')
}

let dragRecord=null;
function endRecordDrag(){
 dragRecord=null;zone.classList.remove('over');$('refs').classList.remove('over')
}
function addReference(a){
 if(!a)return;
 const i=refs.indexOf(a);
 if(i<0&&refs.length>=refLimit())return info('参考图已满','请先移除一张参考图');
 if(i<0)refs.push(a);
 queueUI();controls();
 const index=refs.indexOf(a);
 $('refList').children[index]?.scrollIntoView({block:'nearest'});
 say((i<0?'已添加为':'已在参考图列表 · ')+refName(index))
}
async function editBase(a,generated=false){
 if(!a||mode!=='edit')return;
 refIndex=-1;cur.edit=results.edit=a;
 const s=states.edit;
 Object.assign(s,{r:'原图',mp:0,w:a.w,h:a.h});
 if(generated)s.prompt='';
 hideMention();setup();await loadStage();
 say('已载入画布 · 输入提示词继续编辑')
}

async function loadStage(){
 clearStage();dispose(after);after=null;
 const a=current(),tag=epoch;film();show('blank',!a);loading=!!a;controls();if(!a)return;
 try{
  const bitmap=await decode(sourceOf(a),mode==='expand'&&!Expansion.budget(a.w,a.h).blocked?0:1600);
  if(tag!==epoch){dispose(bitmap);return}
  img=bitmap;const out=result();
  if(mode!=='gen'&&mode!=='expand'&&out&&a!==out){const tmp=await decode(sourceOf(out),1600);if(tag!==epoch||out!==result()){dispose(tmp);if(tag!==epoch)return}else after=tmp}
  loading=false;show('frame',true);paint()
 }catch(e){if(tag===epoch){loading=false;say('无法读取图像，请检查文件位置');cur[mode]=null;if(mode!=='gen')results[mode]=null;show('blank',true);controls()}}
}
function paint(){
 if(!tasks.includes(mode))return;
 const p=controls(),a=current();if(!img||!a)return;
 const edit=mode==='expand',t=edit?displayObject():after?result():a,c=$('surface'),z=edit&&!Expansion.budget(t.w,t.h).blocked?1:Math.min(1,1600/Math.max(t.w,t.h));
 c.width=Math.max(1,Math.round(t.w*z));c.height=Math.max(1,Math.round(t.h*z));const ct=c.getContext('2d');ct.scale(c.width/t.w,c.height/t.h);
 if(edit&&!after&&!p.err)render(ct,img,a,p,'expand',my());else ct.drawImage(after||img,0,0,t.w,t.h);
 show('outline',!after&&p.expand);
 if(edit&&p.expand)Object.assign($('outline').style,{left:p.x*100/p.w+'%',top:p.y*100/p.h+'%',width:p.refW*100/p.w+'%',height:p.refH*100/p.h+'%'});
 const split=mode==='sr'&&!!after;show('wipe',split);show('cut',split);
 if(split){
  const value=+val('compare');$('cut').style.left=value+'%';ct.save();ct.beginPath();ct.rect(0,0,t.w*value/100,t.h);ct.clip();ct.clearRect(0,0,t.w,t.h);ct.imageSmoothingEnabled=false;ct.drawImage(img,0,0,t.w,t.h);ct.restore()
 }
 fit()
}
function resetImage(a){
 if(mode!=='edit')cur[mode]=a;
 if(mode==='gen'){
  const s=structuredClone(a.params);if(s.key==='kt'&&!s.krea)s.krea={...Krea.defaults(),rng:'cuda'};states.gen={...def(),...s};if(!entry(s.key)?.align)states.gen=def();
  hydrate(my());my().seedLocked=true;
  
  return
 }
 results[mode]=null;
 if(mode==='edit'){
  refs.push(a);
  if(refs.length===1)Object.assign(states.edit,{r:'原图',mp:0,w:a.w,h:a.h})
 }
 if(mode==='expand'){
  Object.assign(states.expand,{r:'原图',mp:0,x:.5,y:.5,w:a.w,h:a.h,baseW:a.w,baseH:a.h,prompt:defaultScene});switchPlacement(true)
 }
 if(mode==='sr'){Object.assign(states.sr,{r:'2×',strength:2});set('compare',50)}
}
async function go(target,asset=null){
 if(target==='settings')forExpansion=mode==='expand';
 if(tasks.includes(mode)&&store&&$('model').options.length)params();
 clearStage();dispose(after);after=null;$('media').replaceChildren();mode=target;chosen.clear();emptymsg();
 for(const e of all('[data-tab]'))press(e,e.dataset.tab===target);
 show('desk',tasks.includes(target));show('lib',target==='lib');show('settings',target==='settings');
 if(target==='settings'){showCatalog();await scan(true);$('items').parentElement.scrollTop=0;return}
 if(target==='lib'){
  if(asset){selected=asset.id;category='all';search='';set('search','')}
  library();return
 }
 if(asset)resetImage(asset);if(target==='expand'&&!results.expand)switchPlacement(true);setup();await loadStage();
 if(mode===target)await scan(true)
}
// Peek at the encoded dimensions before asking the browser to allocate a bitmap.
// Unknown formats and long JPEG headers fall through to the browser's decoder.
async function originalSize(file){
 const bytes=new DataView(await file.slice(0,262144).arrayBuffer()),n=bytes.byteLength;
 if(n<24)return;
 const u8=i=>bytes.getUint8(i),u16=i=>bytes.getUint16(i),u32=i=>bytes.getUint32(i);
 if(u32(0)===0x89504e47&&u32(4)===0x0d0a1a0a&&u32(12)===0x49484452)return [u32(16),u32(20)];
 if(n>=30&&u32(0)===0x52494646&&u32(8)===0x57454250){
  if(u32(12)===0x56503858){
   const le24=i=>bytes.getUint16(i,true)+u8(i+2)*65536;
   return [1+le24(24),1+le24(27)]
  }
  if(u32(12)===0x5650384c&&u8(20)===47){
   const a=bytes.getUint32(21,true);
   return [(a&16383)+1,((a>>>14)&16383)+1]
  }
  if(u32(12)===0x56503820)return [bytes.getUint16(26,true)&16383,bytes.getUint16(28,true)&16383]
 }
 if(u16(0)===0xffd8){
  for(let i=2;i+9<n;){
   if(u8(i++)!==255)break;
   while(i<n&&u8(i)===255)i++;
   if(i+8>=n)break;
   const m=u8(i++);if(m===0xda||m===0xd9)break;
   if(m===1||m>=0xd0&&m<=0xd7)continue;
   const len=u16(i);if(len<2)break;
   if(m>=192&&m<=207&&![196,200,204].includes(m))return [u16(i+5),u16(i+3)];
   i+=len
  }
 }
}
async function preflight(file){
 const wh=await originalSize(file);
 if(!wh)return true;
 const [w,h]=wh;
 if(w*h>100000000||Math.max(w,h)>32767){
  await info('原图超过预览上限','文件标注为 '+dim(w,h)+' px。为避免解码占用过多内存，已停止读取。请先缩小原图。');
  return false
 }
 if(w*h>16777216||Math.max(w,h)>8192){
  return !!await ask('大图载入提醒','原图 '+dim(w,h)+' px，仅解码一份像素就需要约 '+Math.ceil(w*h*4/1048576)+' MiB。建议先缩小原图。继续载入后仍需将扩图画布调到保护范围内。','继续载入',{caution:true})
 }
 return true
}

async function upload(file){
 if(!file||!['expand','sr','matte'].includes(mode))return;
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))return info('无法打开图片','仅支持 PNG、JPG 和 WebP 图片');
 let pic;
 try{
  if(mode==='expand'&&!await preflight(file))return;
  pic=await decode(file);const {width:w,height:h}=pic;dispose(pic);
  await go(mode,{name:file.name,blob:file,w,h,raw:true});
  if(mode==='expand'&&Expansion.budget(plan().w,plan().h).warn)
   toast(Expansion.budget(plan().w,plan().h).blocked?'扩图尺寸过大，请先调整画布':'大尺寸扩图占用较高，建议先缩至 2M 以内','warn');
  else say('已选择原图 · '+dim(w,h)+' · 原图不会加入资产管理')
 }catch(e){await info('无法读取图片',e.message.includes('上限')?'原图超过预览上限，请先缩小原图。':'请检查文件是否完好。')}
}
async function thumb(blob){
 const im=await decode(blob,420),c=canvas(im.width,im.height);c.getContext('2d').drawImage(im,0,0);dispose(im);
 const data=c.toDataURL('image/webp',.88);dispose(c);return data
}
const detachedAssets=new WeakMap();
async function toggleAsset(a){
 if(!isAdded(a)){
  const saved=detachedAssets.get(a);
  if(saved){
   await api('trash',{ids:[saved.id],removed:false});
   works.unshift(saved);selected=a.savedId=saved.id;detachedAssets.delete(a);
   if(stash.some(x=>x.id===saved.id)){stash=[];show('undo',false)}
   film();controls();say('已重新添加资产');return
  }
  return addAsset(a)
 }
 const item=photo(a.savedId);
 await api('trash',{ids:[item.id],removed:true});
 stash=[item];detachedAssets.set(a,item);works=works.filter(x=>x.id!==item.id);
 chosen.delete(item.id);if(selected===item.id)selected=null;
 show('undo',true);film();controls();say('已移出资产管理，生成历史已保留')
}
async function addAsset(a){
 if(!a||!sourceOf(a)||a.raw||isAdded(a))return;
 if(detachedAssets.has(a))return toggleAsset(a);
 const blob=await bytesOf(a);
 const {blob:ignored,url,savedId,...meta}=a;
 if(!meta.thumb?.startsWith('data:'))meta.thumb=await thumb(blob);
 const asset=await device.save(meta,blob);a.savedId=asset.id;works.unshift(asset);selected=asset.id;film();controls();
 say('已添加资产 · '+asset.path)
}
async function send(target,asset=null){
 let a=asset||result()||(mode==='edit'?cur.edit:null);if(!a)return;
 if(target===mode&&mode==='edit')return addReference(a);
 if(target===mode&&mode==='expand'){resetPreview();say('已将结果设为底图，可拖动边框继续扩图');return}
 if(target==='edit'&&refs.length>=refLimit()){
  await go('edit');return info('参考图已满',models[states.edit.key]+' 最多支持 '+refLimit()+' 张参考图。请删除一张或更换支持更多参考图的模型后再发送。')
 }
 if(a.url&&!a.blob){const r=await fetch(a.url);if(!r.ok)throw Error('无法读取文件');a={...a,blob:await r.blob()}}
 if(target==='edit'&&!a.thumb?.startsWith('data:'))a={...a,thumb:await thumb(a.blob)};
 await go(target,a);say(target==='edit'?'已追加为'+refName(refs.length-1):'已接收「'+a.name+'」 · '+dim(a.w,a.h))
}
function editSizing(p){
 const output=Expansion.fitEdit(p),inputs=usedRefs().map(Expansion.fitEdit),lines=[];
 const compare=(name,a,b)=>{
  if(a.w!==b.w||a.h!==b.h)lines.push(name+'　'+dim(a.w,a.h)+' → '+dim(b.w,b.h))
 };
 usedRefs().forEach((a,i)=>compare(refName(usedIndices()[i]),a,inputs[i]));
 compare('输出',p,output);
 return {output,inputs,lines}
}
async function confirmEdit(p){
 const {output,inputs,lines}=editSizing(p);
 if(lines.length){
  const msg='当前尺寸超出 PixelLab 的 Qwen 2K 建议范围，可能导致显存不足。建议按原比例缩小（单位 px）。\n\n'+lines.join('\n')+'\n\n选择「继续」将按当前设置生成，不缩小超限图片，可能导致显存或内存不足。两种方式均保留原始文件，仅对本次生效。';
  const choice=await ask('图片编辑尺寸过大',msg,'等比缩放并生成',{caution:true,allowOriginal:true});
  if(!choice)return false;
  if(choice==='original'){
   p.inputs=usedRefs().map(({w,h})=>({w,h}));
   p.originalEdit={output:p.w+'x'+p.h,refs:p.inputs.map(({w,h})=>w+'x'+h)};
   return true
  }
 }
 Object.assign(p,output,{inputs});return true
}
async function imageForModel(obj,size){
 const image=await decode(sourceOf(obj));
 try{return await encode(image,obj,size,'raw',{})}
 finally{dispose(image)}
}
function expansionWarning(p){
 const risk=mode==='expand'&&!p.none&&Expansion.valid(Expansion.layout(p),p.w,p.h)?Expansion.budget(p.w,p.h):null;
 const showRisk=!!risk?.warn;
 show('xpRisk',showRisk);
 if(mode!=='expand')return;
 txt('runText',!p.none&&!p.err&&!p.expand?'请先选择画幅或调整边距':risk?.blocked?'调整扩图尺寸':(showRisk?'确认尺寸并扩图':'立即扩图'));
 if(!showRisk)return;
 const fit=Expansion.reduce(p);
 $('xpRisk').classList.toggle('blocked',risk.blocked);
 txt('riskTitle',risk.blocked?'超出扩图保护范围':'大尺寸扩图 · 高占用');
 txt('riskSize',dim(risk.W,risk.H)+' · '+(risk.area/Expansion.Mi).toFixed(2)+'M');
 txt('riskNote',risk.blocked?'画布和对齐尺寸均需单边 ≤ 2752 px，面积 ≤ 430.08 万像素。':'超过 2M，内存与显存占用较高。将启用 512 px 分块编解码。');
 txt('safeSize','等比缩至 '+dim(fit.w,fit.h)+' px');
 $('safeSize').title='同步缩小画布、原图区域和四边留白，保留源文件'
}
function applyFit(p){
 const fit=Expansion.reduce(p);
 if(!fit)return;
 setPads(fit.pads,fit);switchPlacement(true);resetPreview();
 say('已缩至 '+dim(fit.w,fit.h)+' px · 原始文件未改动')
}
bind('safeSize',()=>{if(mode==='expand')applyFit(plan())});
async function confirmExpansion(p){
 const risk=Expansion.budget(p.w,p.h);
 if(!risk.warn)return true;
 const fit=Expansion.reduce(p);
 const leading='输出 '+dim(p.w,p.h)+' px，模型按 '+dim(risk.W,risk.H)+' px 处理，约 '+(risk.area/Expansion.Mi).toFixed(2)+'M。\n\n';
 if(risk.blocked){
  if(await ask('扩图尺寸过大，已拦截',leading+'PixelLab 将扩图限制在单边 2752 px、总计 4,300,800 像素以内，以降低卡顿或显存不足的风险。\n\n可将原图区域和四边留白一起缩至 '+dim(fit.w,fit.h)+' px。原始文件保持不变，确认新画布后再点「立即扩图」。','等比缩小'))applyFit(p);
  return false
 }
 return !!await ask('大尺寸扩图可能占用较多内存',leading+'推理期间可能出现卡顿或显存不足。本次将分块编解码，仍需为主模型预留内存与显存。\n\n建议先取消并缩至 '+dim(fit.w,fit.h)+' px，或确认后按当前尺寸继续。','继续扩图',{caution:true})
}
// Display transparency in the editor only. Use one sharp, neutral RGB reference during inference.
function turboPrompt(s,p){
 const text=s.prompt.trim()||defaultScene;

 const {left,right,top,bottom}=Expansion.layout(p);
 if(Math.abs(left-right)<=1&&Math.abs(top-bottom)<=1)return text;
 return text+'。以原图为基准，向'+[['左',left],['右',right],['上',top],['下',bottom]].filter(([,n])=>n).map(([d,n])=>d+'扩展'+n+'像素').join('，')+'。'
}
async function runExpansion(v,a,p){
 const input=await imageForModel(a,{w:p.refW,h:p.refH});
 device.check();showStep(1,'准备原图 · Qwen Image 2.1 Turbo');
 const output=await device.infer(v,[input]);device.check();
 showStep(96,'还原目标尺寸');
 return crop(output,p,entry('qt').align)
}


async function prepareInput(a,p,s){
 if(mode==='gen')return null;
 if(mode==='edit'){
  const files=[];let total=0;
  for(const [i,ref] of usedRefs().entries()){
   device.check();
   const bytes=await imageForModel(ref,p.inputs[i]);total+=bytes.size;
   if(total>350000000)throw Error('参考图数据量过大，请降低分辨率');
   files.push(bytes)
  }
  return files
 }
 const ref=sourceOf(a);if(ref.type==='image/png'&&!a.raw)return ref;
 const im=await decode(ref);try{return await encode(im,a,{w:a.w,h:a.h},'raw',s)}finally{dispose(im)}
}
async function crop(blob,p,grid){
 if(!(p.w%grid||p.h%grid)&&!(mode==='expand'&&Math.min(p.w,p.h)<128))return blob;
 const b=await decode(blob),c=canvas(p.w,p.h);
 try{c.getContext('2d').drawImage(b,0,0);return await asPNG(c)}finally{dispose(c);dispose(b)}
}
async function run(){
 params();if(controls().none||$('run').disabled)return;
 const s=structuredClone(my()),m=entry(s.key),p=plan(),a=mode==='edit'?usedRefs()[0]:current(),gen=mode==='gen',edit=mode==='edit',xp=mode==='expand',sr=mode==='sr';
 const cut=mode==='matte',before=xp?structuredClone(s):null;
 if(p.err)return info('输出尺寸超出限制','原图 '+dim(a.w,a.h)+' px，按 '+s.r+' 输出将达到 '+dim(p.w,p.h)+' px。\n\n'+p.err+'。请降低倍率或先缩小原图。');
 if(edit){s.canvasRef=refIndex;s.queueLength=refs.length;if(!await confirmEdit(p))return}
 if(xp){
  if(!await confirmExpansion(p))return;
  await refreshSystem();
  if(live?.ram?.free<2*1024**3)return info('可用内存不足','系统剩余内存低于 2 GiB，已停止扩图。请点击右上角「释放」或关闭其他占用较高的程序后重试。')
 }
 const began=performance.now();
 const inv=await api('scan');updateScan(inv,false);const lack=missing(m);
 if(!sr&&!cut&&s.loras.some(l=>!pool().some(v=>v.name===l.name)))lack.push('lora');
 if(lack.length)return install(m.id,lack);
 if(!sr&&!cut){s.seed=seedReady(s);my().seed=s.seed;set('seed',s.seed);syncSeed(my())}
 const v={mode:xp?'edit':mode,key:m.id,w:p.w,h:p.h,...(cut?{gpu:s.gpu&&!!store.comfy}:sr?{factor:parseInt(s.r,10),strength:s.strength}:{prompt:xp?turboPrompt(s,p):edit?mappedPrompt(s):s.prompt,seed:s.seed,steps:s.steps,cfg:s.cfg,sampler:s.sampler,scheduler:s.scheduler,neg:s.neg,loras:s.loras})};
 if(edit&&p.originalEdit)v.originalEdit=p.originalEdit;
 if(xp){
  v.turboOutpaint=true;
  const risk=Expansion.budget(v.w,v.h);
  if(risk.warn)v.confirmSize=risk.W+'x'+risk.H
 }
 if(gen){
  const file=s.versionPath||parts[s.key]?.path;
  if(file)v.versionPath=s.versionPath=file
 }
 if(ktEnabled(s))v.krea=structuredClone(s.krea);
 else delete s.krea;
 try{
  startMeasure(s,true);
  const out=await progress(cut?'正在抠图 · '+models[s.key]:sr?'正在高清放大':xp?'正在扩展图片':edit?'正在编辑图片':'正在生成图片',async()=>{
   let blob;
   if(xp)blob=await runExpansion(v,a,p);
   else{
    const input=await prepareInput(a,p,s);showStep(1,'准备推理');
    blob=await device.infer(v,input);showStep(96,'正在准备预览');
    if(!sr&&!cut)blob=await crop(blob,p,m.align)
   }
   device.check();
   const name=gen?'作品 '+String(++seq).padStart(3,'0'):a.name.replace(/(?: · (?:图片编辑|图生图))+$/,'').replace(/\.(png|jpe?g|webp)$/i,'').replace(/(?: · 扩图)+$/,'')+' · '+(cut?'抠图':edit?'图片编辑':xp?'扩图':s.r);
   const meta={name,type:names[mode],model:models[s.key],params:s,cat:'未分类',w:p.w,h:p.h,prompt:s.prompt||'',loras:s.loras,thumb:await thumb(blob),blob};
   if(v.krea)meta.effects=Krea.describe(v.krea,v.seed);
   if(!gen)Object.assign(meta,{parent:a.name,parentID:a.savedId||a.id,input:dim(a.w,a.h),originalPrompt:a.prompt||a.originalPrompt,
    effects:cut?{输出:'透明 PNG · 保留原图尺寸',抠图模式:matteTypes[s.key][1]}:edit?{参考图:usedRefs(s).map((f,i)=>refName(usedIndices(s)[i])+' · '+f.name+' · '+dim(f.w,f.h)+(f.w===p.inputs[i].w&&f.h===p.inputs[i].h?'':' → '+dim(p.inputs[i].w,p.inputs[i].h))).join('\n')}:xp?{扩图方式:'Turbo · 直接编辑',扩图指令:v.prompt,推理尺寸:dim(Expansion.budget(p.w,p.h).W,Expansion.budget(p.w,p.h).H),左右扩展:p.x+' / '+(p.dx-p.x)+' px',上下扩展:p.y+' / '+(p.dy-p.y)+' px',原图区域:dim(p.refW,p.refH),底图处理:'原图参考',网格对齐:'外侧补齐并裁回'}:{放大倍率:s.r,创意强度:s.strength+' / 8'}});
   meta.elapsedMs=Math.round(performance.now()-began);
   meta.run={...device.lastRun,peak:{...peak}};
   device.check();if(!sr&&!cut)firstRun[mode]=false;
   return meta
  });
  if(gen){cur.gen=out;records.unshift(out)}else{
   results[mode]=out;
   if(xp){origins.set(out,{original:a,state:before});expandRecords.unshift(out);nextCanvas(out)}
   if(cut){origins.set(out,{original:a});matteRecords.unshift(out)}
   if(sr){origins.set(out,{original:a});srRecords.unshift(out);set('compare',50)}
   if(edit){const sources=refs.slice();
    let baseIndex=refIndex;
    if(cur.edit&&baseIndex<0){
     baseIndex=sources.indexOf(cur.edit);
     if(baseIndex<0)baseIndex=sources.push(cur.edit)-1
    }
    origins.set(out,{refs:sources,refIndex:baseIndex});editRecords.unshift(out)}
  }
  const stored=await persistHistory(mode,out);
  if(edit)await editBase(out,true);else await loadStage();
  if(stored)say('处理完成 · '+duration(out.elapsedMs)+' · 已保存到'+historyTitle()+(edit?' · 输入提示词继续编辑':''))
 }catch(e){
  if(e.cancelled){say('已中断本次处理 · 画布和参数已保留');return}
  if(e.missing?.length){await scan(true);return install(s.key,e.missing,e.message)}
  say('处理失败 · 已保留当前图像');await info(e.message?.startsWith('显存不足')?'显存不足':'处理未完成',e.message||'请检查显卡和权重文件')
 }
}



function download(a){
 if(!a||a.raw)return;
 const link=ui('a'),url=a.blob?URL.createObjectURL(a.blob):a.url;link.href=url;link.download=a.file||a.name+'.png';
 document.body.append(link);link.click();link.remove();if(a.blob)setTimeout(()=>URL.revokeObjectURL(url),30000);say('已请求导出 PNG')
}

const categories=()=>[...new Set(['未分类','风景素材','课程配图','海报设计',...works.map(a=>a.cat)])];
function matching(){
 return works.filter(a=>(category==='all'||(category==='fav'?a.fav:a.cat===category.slice(2)))&&[a.name,a.file,a.prompt,a.cat,a.model,a.path,a.params?.seed,a.parent,a.originalPrompt,...(a.loras||[]).map(x=>x.name)].join(' ').toLowerCase().includes(search))
}
const checked=()=>matching().filter(a=>chosen.has(a.id)).map(a=>a.id);
function selection(){
 const group=matching(),n=checked().length;
 $('allCheck').indeterminate=!!n&&n<group.length;$('allCheck').checked=n>0&&n===group.length;$('allCheck').disabled=!group.length;
 $('delete').disabled=$('batch').disabled=!n;txt('total',n?'已选 '+n+' / '+group.length:'共 '+group.length+' 件');
 for(const node of all('.tile input'))node.checked=chosen.has(node.dataset.id)
}
function library(){
 const cats=categories();if(category.startsWith('c:')&&!cats.includes(category.slice(2)))category='all';
 options('cat',[['all','全部作品'],['fav','已收藏'],...cats.map(k=>['c:'+k,k])],category);
 const list=matching();
 if(!list.some(a=>a.id===selected))selected=list[0]?.id||null;
 show('noItems',!list.length);txt('noTitle',works.length?'没有匹配的作品':'资产库还是空的');txt('noHint',works.length?'可以调整分类或搜索关键词':'生成或处理图片后，点击「添加资产」即可在这里管理。');txt('start',works.length?'清除筛选':'前往文生图');
 $('media').replaceChildren(...list.map(a=>{
  const el=ui('div','tile'),pick=button('',()=>{selected=a.id;details()},'pic'),im=new Image(),label=ui('label','cursor-interaction'),input=ui('input','cursor-interaction');
  im.loading='lazy';im.src=a.thumb;im.alt='';pick.dataset.id=a.id;pick.title=a.file;pick.append(im,ui('b','',a.file),ui('small','',a.cat+' · '+dim(a.w,a.h)));
  el.oncontextmenu=e=>pictureMenu(e,a);pick.ondblclick=()=>view(a);input.type='checkbox';input.setAttribute('aria-label','选择 '+a.file);input.dataset.id=a.id;input.onchange=()=>{if(input.checked)chosen.add(a.id);else chosen.delete(a.id);selection()};
  const q=ui('div','quick'),fav=tool('star',a.fav?'取消收藏':'收藏',()=>favorite(a),'');press(fav,!!a.fav);
  q.append(tool('zoom-in','查看大图',()=>view(a),''),fav,tool('trash-2','删除资产',()=>discard([a.id]),''));
  label.append(input);el.append(pick,label,q);return el
 }));
 selection();details()
}
function details(){
 const a=photo(selected);
 for(const name of ['meta','fav','zoom','fnBox'])show(name,!!a);show('newCat',false);
 txt('name','资产详情');txt('pathLabel',a?'文件路径':'默认保存位置');txt('path',a?.path||store.root);
 if(!a)return;
 all('.tile .pic').forEach(b=>press(b,b.dataset.id===a.id));
 $('filename').dataset.id=a.id;set('filename',a.file.slice(0,-4));txt('renameStatus','按回车或移开焦点自动保存');$('renameStatus').className='';
 press($('fav'),!!a.fav);txt('text',a.prompt||'无提示词');options('assigned',categories(),a.cat);
 const s=a.params||{},gen=a.type==='文生图';
 const unavailable=!!s.key&&!entry(s.key);
 show('reuse',gen&&!unavailable);
 const data=[['来源',a.type],['模型',unavailable?'历史模型（已移除）':a.model],['尺寸',dim(a.w,a.h)]];
 if(a.elapsedMs!=null)data.push(['总耗时',duration(a.elapsedMs)]);
 if(s.mp&&!a.run?.passes&&s.r!==custom&&a.type!=='高清放大')data.push(['目标像素数',s.mp+'M']);
 const run=a.run;
 if(run?.backend)data.push(['推理后端',run.backend]);
 if(run?.times){
  const timing=Object.entries({loading:'读取权重',encode_prompt:'编码提示词',vae_encode:'图像编码',sample:'采样',vae_decode:'图像解码'}).filter(([k])=>run.times[k]>0).map(([k,v])=>v+' '+duration(run.times[k]));
  if(timing.length)data.push(['阶段耗时',timing.join(' · ')])
 }
 if(run?.modelFile&&!unavailable)data.push(['模型文件',run.modelFile]);
 if(run?.warm!=null&&a.type!=='高清放大')data.push(['引擎状态',run.warm?'复用进程':'新启动进程'],['VAE 分块',run.tile?run.tile+' px':'关闭']);
 if(run?.peak?.ram)data.push(['系统内存峰值',memString(run.peak.ram)]);
 if(run?.peak?.vram)data.push(['显存峰值',memString(run.peak.vram)]);
 if(run?.peak?.decodeRAM)data.push(['解码时采样','内存 '+memString(run.peak.decodeRAM)+(run.peak.decodeVRAM?' / 显存 '+memString(run.peak.decodeVRAM):'')]);
 if(a.parent)data.push(['来源作品',a.parent],['原始尺寸',a.input]);if(a.originalPrompt&&a.prompt!==a.originalPrompt)data.push(['原提示词',a.originalPrompt]);
 if(gen||['图片编辑','图片扩展'].includes(a.type)&&a.model!=='本地画布'&&!run?.localErase){data.push(['步数 / CFG',s.steps+' / '+s.cfg],['采样器',s.sampler],['调度器',Sampling.schedules[s.scheduler]||'旧版未记录'],['随机种子',s.seed],['种子锁定',s.seedLocked==null?'旧版未记录':s.seedLocked?'已锁定':'未锁定']);if(s.neg)data.push(['负面提示词',s.neg])}
 if(a.effects)data.push(...Object.entries(a.effects));
 if(gen||['图片编辑','图片扩展'].includes(a.type)&&a.model!=='本地画布'&&!run?.localErase)data.push(['LoRA',a.loras?.length?a.loras.map(l=>l.name+' × '+l.weight).join('\n'):'未使用']);
 data.push(['保存时间',new Date(a.created).toLocaleString('zh-CN',{hour12:false})]);
 $('props').replaceChildren(...data.flatMap(([key,v])=>[ui('dt','',key),ui('dd','',String(v))]))
}
async function rename(){
 const field=$('filename'),a=photo(field.dataset.id),name=field.value.trim();if(!a||a.file.slice(0,-4)===name)return;
 const id=a.id;
 try{
  const changed=await api('rename',{id,name});Object.assign(a,changed);
  const b=all('.tile .pic').find(e=>e.dataset.id===id);if(b){b.title=a.file;b.querySelector('b').textContent=a.file}
  if(selected===id){txt('path',a.path);if(field!==document.activeElement)set('filename',a.file.slice(0,-4));txt('renameStatus','按回车或移开焦点自动保存');$('renameStatus').className=''}
  say('已重命名 · '+a.file)
 }catch(e){
  if(selected===id){set('filename',a.file.slice(0,-4));txt('renameStatus',e.message);$('renameStatus').className='warn'}say(e.message)
 }
}
async function favorite(a){
 if(!a)return;const i=matching().indexOf(a),r=await api('update',{id:a.id,cat:a.cat,fav:!a.fav});
 Object.assign(a,r);if(selected===a.id&&category==='fav'&&!a.fav)selected=matching()[Math.min(i,matching().length-1)]?.id;
 library();if($('large').open){if(current())view(current());else closePhoto()}say(a.fav?'已收藏':'已取消收藏')
}
async function categorize(ids,cat){
 if(!ids.length)return;
 if(!cat)cat=await ask('批量分类','为选中的 '+ids.length+' 件资产选择或新建分类。','应用分类',{value:'',list:categories()});
 if(!cat?.trim())return;
 const moved=await api('batch',{ids,cat});for(const item of moved.items)Object.assign(photo(item.id),item);
 chosen.clear();library();say('已将 '+ids.length+' 件作品标记为「'+cat.trim()+'」')
}
async function discard(ids){
 if(!ids.length||!await ask('删除资产',ids.length===1?'将「'+photo(ids[0]).file+'」移至回收目录？':'将选中的 '+ids.length+' 件资产移至回收目录？','确认删除',{danger:true}))return;
 const i=matching().findIndex(a=>a.id===selected);
 await api('trash',{ids,removed:true});stash=works.filter(a=>ids.includes(a.id));works=works.filter(a=>!ids.includes(a.id));chosen.clear();
 if(ids.includes(selected))selected=matching()[Math.min(i,matching().length-1)]?.id;
 library();show('undo',true);say('已移除 '+ids.length+' 件资产');
 if($('large').open){if(current())view(current());else closePhoto()}
}
async function restore(){
 await api('trash',{ids:stash.map(a=>a.id),removed:false});works=works.concat(stash).sort((a,b)=>b.created-a.created);selected=stash[0]?.id;
 stash=[];show('undo',false);if(mode==='lib')library();else if(tasks.includes(mode)){film();controls()}say('已恢复上次删除的资产')
}
let shown=null,zoomLevel=1,fullURL='',pan=null;
function releaseURL(){if(fullURL)URL.revokeObjectURL(fullURL);fullURL=''}
function closePhoto(){dismissMenu();if($('large').open)$('large').close();releaseURL();$('fullImage').removeAttribute('src');shown=null;pan=null}
function viewerScale(n){
 if(!shown)return;
 const area=$('scroll'),im=$('fullImage'),w=area.clientWidth,h=area.clientHeight,fit=Math.min(w/shown.w,h/shown.h);
 const oldW=area.scrollWidth,oldH=area.scrollHeight,fx=(area.scrollLeft+w/2)/oldW,fy=(area.scrollTop+h/2)/oldH;
 zoomLevel=clip(n==='actual'?1/fit:n,.05,Math.max(16,1/fit));
 im.style.width=Math.max(1,Math.round(shown.w*fit*zoomLevel))+'px';im.style.height=Math.max(1,Math.round(shown.h*fit*zoomLevel))+'px';
 area.scrollLeft=area.scrollWidth*fx-w/2;area.scrollTop=area.scrollHeight*fy-h/2;txt('z',Math.round(fit*zoomLevel*100)+'%')
}
function view(a){
 if(!a)return;
 const lib=mode==='lib';show('bigCopy',lib);shown=a;releaseURL();
 if(lib){selected=a.id;details()}
 const list=lib?matching():[a];txt('idx',lib?(list.indexOf(a)+1)+' / '+list.length:'');
 for(const id of ['prev','next'])show(id,lib&&list.length>1);
 for(const id of ['bigFav','bigDel'])show(id,lib);show('bigExport',!a.raw);
 press($('bigFav'),!!a.fav);txt('favText',a.fav?'已收藏':'收藏');
 txt('fileName',a.file||a.name);txt('fileSize',dim(a.w,a.h)+' px');
 if(a.blob)fullURL=URL.createObjectURL(a.blob);
 $('fullImage').src=fullURL||a.url;if(!$('large').open)$('large').showModal();viewerScale(1)
}
function flip(dir){
 if(mode!=='lib')return;
 const list=matching(),n=list.length;if(n>1)view(list[(list.indexOf(shown)+dir+n)%n])
}
const viewer=$('scroll');
viewer.onwheel=e=>{e.preventDefault();viewerScale(zoomLevel*(e.deltaY>0?.85:1/.85))};
viewer.onpointerdown=e=>{if(e.button!==0)return;pan={x:e.clientX,y:e.clientY,l:viewer.scrollLeft,t:viewer.scrollTop};viewer.setPointerCapture(e.pointerId)};
viewer.onpointermove=e=>{if(pan){viewer.scrollLeft=pan.l+pan.x-e.clientX;viewer.scrollTop=pan.t+pan.y-e.clientY}};
viewer.onpointerup=viewer.onlostpointercapture=()=>pan=null;
$('large').oncancel=e=>{e.preventDefault();closePhoto()};
$('large').onkeydown=e=>{if($('modal').open)return;if(['ArrowLeft','ArrowRight','+','=','-'].includes(e.key)){e.preventDefault();if(e.key.startsWith('Arrow'))flip(e.key==='ArrowLeft'?-1:1);else viewerScale(zoomLevel*(e.key==='-'?.8:1.25))}};
window.addEventListener('resize',()=>{if(shown)viewerScale(zoomLevel)});

const labels={queued:'等待下载',loading:'下载中',verify:'校验中',pausing:'正在暂停',paused:'已暂停',canceling:'正在取消',error:'下载失败',done:'已完成'};
const jobFor=id=>jobs.find(j=>j.id===id&&j.status!=='done');
const forOutpaint=m=>forExpansion&&m.id==='qt';
const kit=m=>forOutpaint(m)?needs(m,true):m.needs;
const unavailable=m=>kit(m).filter(id=>!parts[id]?.ok);
const pendingFor=m=>kit(m).filter(id=>entry(id)?.parts&&!parts[id].custom&&!parts[id].present&&!jobFor(id));
const pct=j=>Math.min(j.status==='done'?100:99.99,100*j.done/j.total);
let pollLock=false;
function jobState(arr){
 jobs=arr;const n=jobs.filter(j=>!['done','paused','error'].includes(j.status)).length;
 show('count',n>0);txt('count',n)
}
async function action(verb,args){
 const res=await api(verb,args);jobState(res.jobs);if(res.parts)updateScan(res);else showCatalog()
}
async function start(ids){if(!ids.length)return;await action('start',{ids,source:store.source})}
async function poll(){
 if(pollLock||!jobs.some(j=>!['done','paused','error'].includes(j.status)))return;
 pollLock=true;
 try{
  const resp=await api('jobs'),changed=resp.jobs.some(j=>j.status==='done'&&!jobs.find(a=>a.id===j.id&&a.status==='done'));
  const shift=JSON.stringify(resp.jobs)!==JSON.stringify(jobs);jobState(resp.jobs);
  if(changed){await scan(true);toast('模型已下载并校验完成')}else if(shift&&mode==='settings')showCatalog()
 }finally{pollLock=false}
}
async function showPlace(params){
 const r=await api('reveal',params);
 if(r?.fallback)toast('已打开所在目录，请按文件名查找')
}
async function commitVersion(id,op,extra){
 const r=await api('binding',{id,op,...extra});
 if(id===states.gen.key&&(op==='version-set'||op==='version-forget'&&states.gen.versionPath===extra.path))delete states.gen.versionPath;
 jobState(r.jobs);updateScan(r);refreshSystem();
 return r.parts[id]
}
async function browseVersions(id){
 let files;
 try{files=(await api('folder',{id,op:'multi'})).paths}
 catch(e){
  const f=await ask('浏览外部模型',e.message+'\n选择与 '+(models[id]||entry(id).name)+' 匹配的模型。多条路径请用竖线 | 分隔。','加入版本列表',{value:'',kind:{id,op:'multi'}});
  if(!f)return;
  files=f.split('|').map(p=>p.trim()).filter(Boolean)
 }
 if(!files?.length)return;
 const before=parts[id].versions?.length||0,p=await commitVersion(id,'version-add',{paths:files}),n=p.versions.length-before;
 toast(n?'已添加 '+n+' 个版本'+(p.ok?' · 默认 '+p.basename:''):'所选文件已在版本列表中')
}
async function removeVersion(m,a){
 const shared=manifest.filter(x=>x.id!==groupKey&&x.needs?.includes(m.id));
 const canDelete=a.present&&!!a.fp,permanentOnly=a.standard&&canDelete;
 if(a.standard&&!canDelete)throw Error('文件已变化，请刷新列表');
 const note=(a.external?'外部模型文件':'模型文件')+(a.active?' · 当前默认':'')+(a.present?' · '+fmt(a.size):'')+'\n'+a.path+
  (shared.length?'\n\n其他使用此组件的模型\n'+shared.map(x=>models[x.id]).join('、'):'')+
  (a.standard?'':'\n\n仅移除关联会保留磁盘上的文件。')+
  (canDelete?'\n\n完全删除会永久删除上述本地文件，不进入回收站。其他使用此文件的程序也会受影响。':'');
 const answer=await ask('删除模型文件',note,'仅移除关联',{purge:canDelete,purgeOnly:permanentOnly,caution:true});
 if(!answer)return;
 if(answer==='purge'){
  await action('removeModel',{key:m.id,path:a.path,fp:a.fp,permanent:true});
  if(states.gen.versionPath===a.path)delete states.gen.versionPath;
  const p=parts[m.id];toast('已完全删除 '+a.name+(a.active&&p?.ok?' · 新默认 '+p.basename:''))
 }else if(!a.standard){
  const p=await commitVersion(m.id,'version-forget',{path:a.path});
  toast('已移除关联，磁盘文件已保留'+(a.active&&p.ok?' · 默认 '+p.basename:''))
 }
}

function versionsCard(m,p,j){
 const wrap=ui('section','versions'),head=ui('div','line wrap');
 head.append(ui('span','versionCount','本地版本 · '+(p.versions?.length||0)));
 const browse=button('浏览外部模型',()=>browseVersions(m.id),'warm push');
 browse.prepend(glyph('folder-search'));browse.title='可一次选中多个文件，保留现有默认版本';
 browse.disabled=!!j;head.append(browse);wrap.append(head);
 const list=ui('div','versionList');
 for(const a of p.versions||[]){
  const row=ui('div','versionRow'+(a.active?' current':'')),meta=ui('div','verMeta');
  const name=ui('span','verName',a.name);name.title=a.path;
  const hints=[a.format,a.present?fmt(a.size):'',a.standard?'标准文件':a.external?'外部文件':'本地文件'].filter(Boolean);
  if(a.issue)hints.push(a.issue);
  const desc=ui('small',a.issue?'warn':'muted',hints.join(' · '));desc.title=a.path;
  meta.append(name,desc);
  if(a.legacy||a.external){const line=ui('small','externalPath');line.append(ui('span','externalTag',a.legacy?'旧目录':'外部'),document.createTextNode(a.path));meta.append(line)}
  const locate=tool('folder-open','打开所在位置',()=>showPlace({kind:m.kind,key:m.id,variant:a.path}));
  locate.disabled=!a.present;row.append(locate,meta);
  if(a.active)row.append(ui('span','defaultTag',a.ok?'默认使用':'默认失效'));
  else{
   const b=button('设为默认',async()=>{const part=await commitVersion(m.id,'version-set',{path:a.path});toast('已设为默认 · '+part.basename)},'bare accent');
   b.disabled=!!j||!a.ok;row.append(b)
  }
  const del=button('删除',()=>removeVersion(m,a),'bare danger');
  del.disabled=!!j;del.title=a.standard?'删除本地文件':'移除关联或完全删除';row.append(del);list.append(row)
 }
 if(list.children.length)wrap.append(list);
 const hint=!m.parts?'GGUF 视觉投影':m.kind==='main'||m.kind==='text'?'Safetensors / SFT / 单文件 GGUF 量化':'Safetensors / SFT';
 wrap.append(ui('small','muted',hint+' · 可多选'));
 return wrap
}
function partCard(id){
 const m=entry(id),p=parts[id],j=jobFor(id),card=ui('article','component'),top=ui('div','line wrap');
 card.dataset.part=id;
 const kind=!m.parts?'视觉投影':m.kind==='sr'?'放大模型':kinds[m.kind];
 const label=ui('span','piece line',kind);label.prepend(glyph(m.kind==='text'?'type':m.kind==='vae'?'layers':'box'));
 top.append(label,ui('strong','',p.custom?(models[id]||m.name.split(' · ')[0]):m.name));
 if(m.size||p.size)top.append(ui('small','',fmt(p.custom?p.size:m.size)));
 const state=ui('span','push '+(p.ok?'good':p.present||p.custom?'warn':'muted'),p.ok?p.custom?'已关联':p.verified?'已校验':'已安装':p.present?'文件异常':p.custom?'关联失效':j?'':m.parts?'未安装':'图片编辑需要');top.append(state);
 if(!j&&!p.versions?.some(a=>a.standard)&&m.parts){
  const man=ui('a','bare','手动下载');man.href='https://huggingface.co/'+m.repo+'/blob/'+m.revision+'/'+m.parts[0].remote;man.target='_blank';man.rel='noopener noreferrer';man.append(glyph('external-link'));
  top.append(man,button(p.custom?'下载默认文件':'下载模型',()=>start([id]),'warm'))
 }
 card.append(top);
 if(m.parts&&m.repo){
  const src=ui('small','muted','来源 · '+m.repo);
  src.style.overflowWrap='anywhere';
  src.title='自动下载顺序 · ModelScope → HF-Mirror → Hugging Face';
  card.append(src)
 }
 if(m.parts)card.append(folderLine(m.kind,p.dir,id,!!j));
 card.append(versionsCard(m,p,j));
 if(j)card.append(progressRow(j));return card
}
function versionLabel(){
 if(!tasks.includes(mode))return;
 const s=my(),p=parts[s.key],gen=mode==='gen';
 show('quickVersion',gen);show('modelVersion',!gen&&(!!p?.present||!!p?.custom));
 if(!gen){
  if(p){txt('modelVersion',(p.ok?'默认 · ':'请检查 · ')+p.basename);$('modelVersion').title=p.path+' · 点击管理版本'}
  return
 }
 const list=p?.versions||[],chosen=s.versionPath||p?.path,selected=list.find(a=>a.path===chosen);
 const pick=$('versionPick'),btn=$('setDefault');
 const opts=list.map(a=>{
  const name=list.some(b=>a!==b&&a.name===b.name)?a.name+' · '+a.path:a.name;
  const o=new Option((a.active?'默认 · ':'')+(!a.ok?'不可用 · ':'')+name+(a.external?'  [外部]':''),a.path);
  o.title=a.path;o.disabled=!a.ok;return o
 });
 if(!selected){
  const placeholder=new Option(s.versionPath?'原文件不可用，请重新选择':list.length?'请选择主模型文件':'暂无文件，请前往模型管理','');
  placeholder.disabled=true;opts.unshift(placeholder)
 }
 pick.replaceChildren(...opts);pick.value=selected?.path||'';pick.disabled=!list.some(a=>a.ok);
 pick.title=selected?.path||s.versionPath||'本地可用的主模型文件';
 btn.disabled=!selected?.ok||selected.active;
 txt('setDefault',selected?.active&&selected.ok?'当前为默认':'设为默认');
 const def=list.find(a=>a.active);
 txt('quickDefault',def?'默认 · '+def.name:'尚未指定默认文件');
 show('quickDefault',!!list.length&&!selected?.active);
 $('quickDefault').title=def?.path||''
}
$('versionPick').onchange=()=>{
 const s=my();if(mode!=='gen')return;
 const choice=val('versionPick');
 if(choice===parts[s.key]?.path)delete s.versionPath;else s.versionPath=choice;
 modelState()
};
bind('setDefault',()=>single(async()=>{
 if(mode!=='gen'||!val('versionPick'))return;
 const p=await commitVersion(my().key,'version-set',{path:val('versionPick')});
 toast('已设为默认 · '+p.basename)
}));

async function associate(id,op){
 const p=parts[id],m=entry(id),lora=op==='lora';
 const msg=lora?'修改「'+models[id]+'」的 LoRA 扫描目录。其他型号的目录保持不变，原文件不会移动。':'设置「'+m.name+'」的下载与扫描目录。只需选择文件夹，原文件不会移动。'+(p.custom?' 已关联的外部文件仍优先使用。':'');
 const path=await ask(lora?'更改 LoRA 目录':'更改目录',msg,'保存并扫描',{value:lora?loDirs[id]:p.dir,kind:{id,op}});
 if(!path)return;
 const res=await api('binding',{id,op,path});jobState(res.jobs);updateScan(res);
 toast('已更新目录并完成扫描');refreshSystem()
}
function folderLine(kind,path,key,locked=false){
 const line=ui('div','folderRow');
 const open=tool('folder-open','打开目录',()=>showPlace({kind,key})),place=ui('span','place',path),change=button('更改目录',()=>associate(key,kind==='lora'?'lora':'dir'),'bare');
 change.disabled=locked;place.title=path;line.append(open,place,change);return line
}

async function removeModel(m,file=parts[m.id].path){
 const a=parts[m.id].versions?.find(v=>v.path===file);
 if(!a)throw Error('请刷新版本列表后重试');
 return removeVersion(m,a)
}
function progressRow(j){
 const row=ui('div','job'),top=ui('div','line wrap'),bar=ui('progress');
 bar.max=100;bar.value=pct(j);bar.setAttribute('aria-label',entry(j.id).name+' 下载进度');
 const status=ui('span','accent',labels[j.status]+'  '+pct(j).toFixed(1)+'%'),text=ui('span','muted',fmt(j.done)+' / '+fmt(j.total)+(j.speed?' · '+fmt(j.speed)+'/s':'')+(j.channel?' · '+sourceNames[j.channel]:''));
 const controls=ui('div','line push'),control=(op,label)=>button(label,()=>action('control',{id:j.id,op}),'bare');
 if(['loading','verify','queued'].includes(j.status))controls.append(control('pause','暂停'));
 if(j.status==='paused')controls.append(control('resume','继续'));
 if(j.status==='error')controls.append(button('重试',()=>start([j.id]),'warm'));
 if(j.status!=='canceling')controls.append(control('cancel','取消'));
 top.append(status,text,controls);row.append(top,bar);
 if(j.message)row.append(ui('small','warn',j.message));return row
}

function showCatalog(){
 if(mode!=='settings')return;
 const m=entry(groupKey),groups=manifest.filter(x=>x.needs),nav=$('kinds'),n=unavailable(m).length,pending=pendingFor(m),total=pending.reduce((s,id)=>s+entry(id).size,0);
 txt('modelSummary',groups.filter(x=>!unavailable(x).length).length+' / '+groups.length+' 组文件齐全');
 const top=nav.scrollTop,scroller=$('items').parentElement,keepScroll=scroller.scrollTop;
 nav.replaceChildren();
 const families=[
  ['wand-sparkles','Qwen Image 2.1','生成与编辑',[['qt','Turbo']]],
  ['layers','Krea 2','图像生成',[['kt','Turbo']]],
  ['scan','Kandinsky ImageSR 2.0','放大',[['sr','标准版'],['flash','Flash']]],
  ['scissors','BiRefNet v2','抠图',Object.keys(matteTypes).map(id=>[id,models[id]])]
 ];
 for(const [icon,family,role,children] of families){
  const section=ui('section','family'),header=ui('div','line familyTitle');
  header.append(glyph(icon),ui('strong','',family),ui('small','muted push',role));section.append(header);
  const nested=ui('div','branches');
  for(const [id,name] of children){
   const x=entry(id);
   const b=button('',()=>{groupKey=x.id;showCatalog();$('items').parentElement.scrollTop=0}),items=kit(x),ready=items.length-unavailable(x).length,j=items.map(jobFor).find(Boolean);
   b.dataset.group=x.id;press(b,m.id===x.id);
   const status=j?labels[j.status]+' '+pct(j).toFixed(1)+'%':ready===items.length?'已就绪':items.length===1?'未安装':ready+' / '+items.length;
   b.setAttribute('aria-label',models[id]+' · '+status);b.title=models[id]+' · '+status;
   b.append(ui('span','',name),ui('small',j?'accent':ready===items.length?'good':'muted',status));nested.append(b)
  }
  section.append(nested);nav.append(section)
 }
 nav.scrollTop=top;
 const currentGroup=nav.querySelector('[aria-pressed="true"]');
 if(currentGroup&&nav.dataset.current!==m.id){
  nav.dataset.current=m.id;currentGroup.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 txt('kindTitle',models[m.id]);txt('fileN',n?(forOutpaint(m)?'扩图缺 ':'还缺 ')+n+' 个组件':forOutpaint(m)?'扩图组件齐全':needs(m,true).some(id=>!parts[id]?.ok)?'文生图已就绪 · 编辑需视觉投影':'组件已齐全');
 show('kitRun',pending.length>0);txt('kitText',(forOutpaint(m)?'下载扩图所需文件 · ':'下载模型及配套 · ')+fmt(total));$('kitRun').onclick=()=>guard(()=>start(pending));
 $('items').replaceChildren(...needs(m,true).map(partCard));
 $('accel').replaceChildren();show('accel',m.kind==='matte');
 if(m.kind==='matte'){
  const setup=button(store.comfy?'更改 ComfyUI 目录':'关联 ComfyUI 目录',async()=>{
   const dir=await ask('可选的 CUDA 加速','选择可信的 ComfyUI 整合包根目录，将使用其中的 Python、PyTorch 和图像依赖。该设置与 PE 共用。','关联',{value:store.comfy,kind:{id:m.id,op:'dir'}});
   if(dir){store.comfy=(await api('comfy',{dir,matte:true})).comfy;showCatalog();toast('已关联本地 ComfyUI')}
  },'bare accent');
  const row=ui('div','line wrap');row.append(setup,ui('small','muted',store.comfy||'不关联时使用内置 CPU'));
  if(store.comfy)row.append(button('取消关联',async()=>{store.comfy=(await api('comfy',{dir:''})).comfy;showCatalog()},'bare'));
  $('accel').append(ui('span','muted','推理环境'),row)
 }
 const local=$('local');local.replaceChildren();show('local',!!m.align);
 if(m.align){
  const list=loras[m.id]||[],head=ui('div','line wrap'),refresh=button('刷新扫描',()=>scan(),'bare accent');
  refresh.prepend(glyph('refresh-cw'));refresh.classList.add('push');
  head.append(glyph('layers'),ui('strong','','LoRA'),ui('small','muted','本地 '+list.length+' 个'),refresh);
  local.append(head,ui('small','',m.folder+' 专用目录。放入兼容的 LoRA 后刷新，最多选择 5 个。'),folderLine('lora',loDirs[m.id],m.id));
  if(!list.length)local.append(ui('small','muted','尚未检测到其他 LoRA'));
  else{const rows=ui('div','adapterList');for(const l of list){const row=ui('div','line');row.append(ui('span','place',l.name),ui('small','push',fmt(l.size)));rows.append(row)}local.append(rows)}
 }
 scroller.scrollTop=keepScroll;
 txt('settingsInfo',m.kind==='matte'?'抠图使用单文件权重。可下载标准模型，或浏览外部模型后设为默认。':m.align?'专用目录会扫描主模型文件。其他目录的版本可通过「浏览外部模型」添加，文生图时可快速切换。':'此放大流程使用主模型和配套 VAE，无需文本编码器或 LoRA。')
}
async function focusModel(local=false){groupKey=my().key;await go('settings');if(local)$('local').scrollIntoView({block:'nearest'})}

// The primary schedule remains independent unless the "community 2M" recipe or
// the full official reset is requested. Store all knobs with the history item.
function ktEnabled(s){return mode==='gen'&&s.key==='kt'}
const kInputs={rng:'kRng',flow:'kFlow',shift:'kShift',balance:'kBalance',amount:'kAmount',gain:'kGain',second:'kSecond',steps:'kSteps',denoise:'kDenoise',method:'kMethod',schedule:'kSchedule'};
function kLayout(k){
 show('kBalFields',k.balance);show('kRefineFields',k.second);show('kSecondReset',k.second);
 const aura=k.flow==='aura';
 $('kShift').min=aura?0.1:0;$('kShift').max=aura?10:3;
 txt('kShiftNote',aura?'ModelSamplingAuraFlow · 建议从 1.73 开始。使用 Simple 或 Beta，数值与原生曲线不同。':'原生 Shift 默认 1.15。锁定种子后，可小幅调节对比明暗与纹理。');
 for(const [id,amount,gain] of [['kMild',25,1],['kCommunity',100,4]])press($(id),k.amount===amount&&k.gain===gain)
}
function kDraw(s){
 show('krea',ktEnabled(s));if(!ktEnabled(s))return;
 const k=s.krea={...Krea.defaults(),...s.krea};
 for(const [key,id] of Object.entries(kInputs)){
  if($(id).type==='checkbox')$(id).checked=k[key];else set(id,k[key]??'')
 }
 kLayout(k)
}
function kRead(s){
 if(!ktEnabled(s))return;
 const k=s.krea={};
 for(const [key,id] of Object.entries(kInputs)){
  const el=$(id);
  k[key]=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:el.valueAsNumber):el.value
 }
 kLayout(k)
}
function kError(s){
 if(!ktEnabled(s))return '';
 const k=s.krea;
 return Krea.issue(k)||(k.flow==='aura'&&s.scheduler==='discrete'?'AuraFlow 请使用 Simple 或 Beta 调度器':'')
}
for(const id of Object.values(kInputs))$(id).oninput=()=>{
 if(id==='kFlow'){
  set('kShift',val(id)==='aura'?1.73:1.15);
  if(val(id)==='aura'&&val('scheduler')==='discrete')set('scheduler','simple')
 }
 change();syncPreset(my())
};
bind('kShiftReset',()=>{set('kShift',val('kFlow')==='aura'?1.73:1.15);change()});
bind('kMild',()=>{set('kAmount',25);set('kGain',1);change()});
bind('kCommunity',()=>{set('kAmount',100);set('kGain',4);change()});
bind('kSecondReset',()=>{
 const d=Krea.defaults();
 for(const key of ['method','schedule','steps','denoise'])set(kInputs[key],d[key]);change()
});
bind('kCompare',()=>{
 const s=my();params();s.mp=2;
 if(s.r===custom)s.r='1:1';
 s.krea=Krea.defaults();preset(s,1);setup();change();toast('已套用 2M · Euler + Beta，保留提示词和种子设置')
});


function sampleList(s){return Sampling.profiles[s.key]}

function preset(s,index=0){
 const {sampler,scheduler,steps,cfg}=sampleList(s)[index];
 Object.assign(s,{sampler,scheduler,steps,cfg})
}
function hydrate(s){
 if(!Sampling.profiles[s.key])return;
 const base=Sampling.profiles[s.key][0];
 if(!Sampling.labels(s.key).includes(s.sampler))s.sampler=base.sampler;
 if(!Sampling.grids(s.key).includes(s.scheduler))s.scheduler=base.scheduler;
 if(s.steps<1||s.steps>100||!Number.isInteger(s.steps))s.steps=base.steps;
 if(s.scheduler==='manual'&&s.steps!==8)s.scheduler='simple';
 if(s.seed==null)s.seed='';
 if(s.seedLocked==null)s.seedLocked=s.seed!==''
}
function syncSeed(s){
 const lock=!!s.seedLocked;
 txt('seedHint',lock?'已锁定 · 连续生成沿用':'每次随机');
 $('seedLock').replaceChildren(glyph(lock?'lock-keyhole':'lock-keyhole-open'),document.createTextNode(lock?'已锁定':'锁定'));
 press($('seedLock'),lock);
 $('seedLock').title=lock?'解锁后每次生成使用新种子':'锁定当前种子';
 $('seedLock').setAttribute('aria-label',lock?'解锁随机种子':'锁定随机种子')
}
function syncPreset(s){
 const list=sampleList(s),i=list.findIndex(t=>t.sampler===s.sampler&&t.scheduler===s.scheduler&&t.steps===+s.steps&&t.cfg===+s.cfg);
 set('preset',i);txt('presetNote',list[i]?.note||'自定义采样组合，点击恢复推荐可回到默认参数。');
 $('cfg').disabled=mode==='expand';$('cfgReset').disabled=mode==='expand';
 $('useOfficial').title=mode==='expand'?'恢复扩图推荐参数':'恢复官方工作流的采样设置';
 $('steps').disabled=false;
 $('neg').disabled=+s.cfg<=1;show('advanced',mode!=='expand');
 $('neg').placeholder=+s.cfg<=1?'CFG 大于 1 时可用':'输入要避免的内容';
 $('steps').title='采样步数 1 至 100';
 if(s.key==='qt'&&s.steps!==8)txt('presetNote','自定义步数已使用 Simple。重置采样可恢复 8 步固定序列。');
 syncSeed(s)
}
function samplingUI(s){
 hydrate(s);kDraw(s);
 const presets=$('preset');presets.replaceChildren();
 const groups=new Map();
 for(const [i,a] of sampleList(s).entries()){
  if(!groups.has(a.source)){const group=ui('optgroup');group.label=a.source;groups.set(a.source,group);presets.append(group)}
  const label=(mode==='expand'?a.source:i===0?'官方':a.source==='社区参考'?'社区':'引擎')+' · '+a.sampler+' + '+Sampling.schedules[a.scheduler].replace(' · 8 步','')+' · '+a.steps+' 步';
  groups.get(a.source).append(new Option(label,i))
 }
 const custom=new Option('自定义组合',-1);custom.disabled=true;presets.append(custom);
 options('sampler',Sampling.labels(s.key),s.sampler);
 options('scheduler',Sampling.grids(s.key).map(k=>[k,Sampling.schedules[k]]),s.scheduler);
 for(const k of ['steps','cfg','neg','seed'])set(k,s[k]??'');
 syncPreset(s)
}
function getSampling(s){
 kRead(s);
 
 s.seed=val('seed');s.cfg=+val('cfg');s.neg=val('neg');s.sampler=val('sampler');s.scheduler=val('scheduler');s.steps=+val('steps')
}
function choosePreset(i){
 const s=my();preset(s,i);samplingUI(s);change()
}
function seedReady(s){
 if(s.seedLocked&&s.seed!=='')return +s.seed;
 let n=seed();if(s.seed!==''&&n===+s.seed)n=(n+1)>>>0;return n
}
function seedChanged(){
 const s=my();s.seed=val('seed');controls();syncSeed(s)
}
bind('useOfficial',()=>{if(ktEnabled(my()))my().krea=Krea.defaults();choosePreset(0)});
$('preset').onchange=()=>choosePreset(+val('preset'));
$('seed').oninput=()=>{my().seedLocked=val('seed')!=='';seedChanged()};
bind('seedLock',()=>{
 const s=my();s.seedLocked=!s.seedLocked;
 if(s.seedLocked&&val('seed')==='')set('seed',seed());seedChanged()
});
bind('dice',()=>{set('seed',seed());my().seedLocked=true;seedChanged()});
function tune(k){
 const s=my();
 if(s.key==='qt'&&val('scheduler')==='manual'&&+val('steps')!==8){
  if(k==='scheduler')set('steps',8);else set('scheduler','simple')
 }
 change();syncPreset(s)
}
for(const k of ['steps','sampler','scheduler','cfg'])$(k).oninput=()=>tune(k);
bind('stepReset',()=>{const s=my(),t=sampleList(s)[0];set('steps',t.steps);if(s.key==='qt')set('scheduler',t.scheduler);tune('steps')});
bind('cfgReset',()=>{set('cfg',Sampling.profiles[my().key][0].cfg);tune('cfg')});
function manualDimensions(){
 const s=my();
 if(mode==='expand'&&s.mp&&s.r===custom){
  const p=plan();s.mp=0;s.baseW=p.refW;s.baseH=p.refH
 }
 change()
}
for(const k of ['neg','strength'])$(k).oninput=change;
for(const k of ['w','h'])$(k).oninput=manualDimensions;
bind('clearPrompt',()=>{
 if(mode!=='edit'||busy)return;
 hideMention();set('prompt','');change();syncInk();$('prompt').focus()
});
$('prompt').oninput=e=>{change();if(!e.isComposing)suggestRefs()};
$('compare').oninput=()=>{splitPosition();paint()};
$('strip').addEventListener('wheel',e=>{
 const rail=$('film');
 if(e.ctrlKey||e.metaKey||rail.scrollWidth<=rail.clientWidth)return;
 const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;
 if(!d)return;
 e.preventDefault();
 rail.scrollLeft+=d*(e.deltaMode===1?32:e.deltaMode===2?rail.clientWidth:1)
},{passive:false});

(()=>{
 const labels={all:'通用',q:models.qt,kt:models.kt},box=$('library'),list=$('tplList');
 let items=[],groups=[],english=[],filter=-1,selected=null,cover=23,locked=false,initial='';
 const note=t=>txt('tplNotice',t);
 const values=()=>({name:val('tplName'),prompt:val('tplText'),group:+val('tplGroup'),model:val('tplModel'),cover});
 const dirty=()=>JSON.stringify(values())!==initial;
 const allow=async()=>!dirty()||await ask('放弃未保存的修改？','可以先取消并保存到「我的模板」。','放弃修改',{caution:true});
 const isDemo=c=>typeof c==='string'&&/^[a-z0-9-]+$/.test(c);
 const art=(c,full=false)=>{
  const el=ui('span','tplArt'),tile=ui('span');
  if(isDemo(c)){
   const im=new Image();im.alt='';im.decoding='async';im.loading=full?'eager':'lazy';im.src=(full?'covers/':'thumbs/')+c+'.webp';el.append(im);return el
  }else if(typeof c==='number'){
   tile.style.backgroundImage='url(templates.webp)';
   tile.style.backgroundSize='400% 600%';
   tile.style.backgroundPosition=(c%4*100/3)+'% '+(Math.floor(c/4)*20)+'%'
  }else{tile.style.backgroundImage='url("'+c+'")';tile.style.backgroundSize='cover';tile.style.backgroundPosition='center'}
  el.append(tile);return el
 };
 function preview(){
  const el=$('tplPreview'),enabled=isDemo(cover);
  el.replaceChildren(art(cover,true));el.classList.toggle('zoomable',enabled);
  el.title=enabled?'查看原始示例图':'';el.tabIndex=enabled?0:-1;
  if(enabled)el.setAttribute('role','button');else el.removeAttribute('role')
 }
 bind('tplPreview',()=>{
  if(!isDemo(cover))return;
  txt('demoName',selected.name+' · '+cover);$('demoImage').src='covers/'+cover+'.webp';$('demoViewer').showModal()
 });
 $('tplPreview').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();$('tplPreview').click()}};
 bind('demoClose',()=>$('demoViewer').close());
 $('demoViewer').onclose=()=>$('demoImage').removeAttribute('src');
 function details(t){
  selected=t;cover=t.cover;initial=JSON.stringify({name:t.name,prompt:t.prompt,group:t.group,model:t.model,cover});
  set('tplName',t.name);set('tplText',t.prompt);set('tplGroup',t.group);set('tplModel',t.model);
  preview();
  txt('tplKind',t.en?'内置模板':t.id?'我的模板':'新建模板');
  txt('saveTpl','保存');
  show('delTpl',!!t.id);
  $('useCurrent').disabled=!val('prompt').trim();
  note(t.en?(t.topic?'sjh9714 · '+t.id+(t.reference?' · 原站编辑示例，需参考图 '+t.reference:' · 点击封面查看原图'):'保存会更新内置模板。'):'');
  for(const b of list.children)press(b,!!t.id&&b.dataset.id===t.id)
 }
 let topic='';
 $('topic').onchange=()=>guard(async()=>{
  const next=val('topic');
  if(locked||!await allow()){set('topic',topic);return}
  topic=next;draw(true)
 });
 const fresh=()=>({name:'',prompt:val('prompt'),group:filter>=0?filter:6,model:'all',cover:23});
 function draw(auto=false){
  const q=val('findTpl').trim().toLowerCase();
  const base=items.filter(t=>filter===-2?!t.en:filter<0||filter===t.group);
  const hasTopics=filter>=0&&base.some(t=>t.topic);
  show('topicBar',hasTopics);
  if(!hasTopics)topic='';
  else{
   const counts=new Map();
   for(const t of base){
    const k=t.topic||'other';
    if(!counts.has(k))counts.set(k,{name:t.zh||'其他模板',n:0});
    counts.get(k).n++
   }
   if(!counts.has(topic))topic='';
   $('topic').replaceChildren(new Option('全部分类 · '+base.length,''),...[...counts].map(([k,t])=>new Option(t.name+' · '+k+' ('+t.n+')',k)));
   set('topic',topic);
   txt('topicN',counts.size+' 类')
  }
  const rows=base.filter(t=>(!topic||(t.topic||'other')===topic)&&[t.name,t.en,t.prompt,t.id,t.topic,t.zh,labels[t.model],groups[t.group],english[t.group]].join(' ').toLowerCase().includes(q));
  txt('tplCount',rows.length+' 个');
  [...$('tplTabs').children].forEach(b=>press(b,+b.dataset.filter===filter));
  list.replaceChildren(...rows.map(t=>{
   const b=button('',async()=>{if(t.id!==selected?.id&&await allow())details(t)});
   b.dataset.id=t.id;b.title=t.name+' · '+(t.en||'')+' · '+labels[t.model];
   b.append(art(t.cover),ui('strong','',t.name),ui('small','',t.topic?t.zh+' · '+t.en:(t.en||groups[t.group])+' · '+labels[t.model]));
   press(b,t.id===selected?.id);return b
  }));
  if(!rows.length)list.append(ui('p','muted',q?'没有匹配的模板':'点击「新建模板」保存常用提示词。'));
  if(auto)details(rows[0]||fresh());
  list.scrollTop=0
 }
 async function work(fn){
  if(locked)return;
  locked=true;$('tplEdit').inert=true;list.inert=true;
  try{await fn()}catch(e){note(e.message)}finally{locked=false;$('tplEdit').inert=false;list.inert=false}
 }
 function receive(data){
  ({groups,rows:items,english}=data);
  $('tplTabs').replaceChildren();$('tplGroup').replaceChildren();
  $('tplModel').replaceChildren(...Object.entries(labels).map(([k,n])=>new Option(n,k)));
  for(const [i,n] of ['全部','我的模板',...groups].entries()){
   if(!n)continue;
   const k=i===0?-1:i===1?-2:i-2;
   const b=button(n,async()=>{if(locked||!await allow())return;filter=k;topic='';set('findTpl','');draw(true)});
   b.dataset.filter=k;b.title=english[k]||n;$('tplTabs').append(b);
   if(k>=0)$('tplGroup').add(new Option(n,k))
  }
  if(filter>=0&&!groups[filter])filter=-1
 }
 const groupBox=$('groupBox');
 function groupRows(){
  $('groupRows').replaceChildren();
  groups.forEach((n,k)=>{
   if(!n)return;
   const count=items.filter(t=>t.group===k).length;
   const row=ui('div','line');row.append(ui('span','ellipsis',n),ui('small','muted',count+' 个'));
   if(k!==6)row.append(button('重命名',()=>manage('rename',k),'bare push'),button('删除',()=>manage('delete',k),'bare removeGroup'));
   $('groupRows').append(row)
  })
 }
 async function manage(action,group){
  let name;
  if(action==='delete'){
   if(!await ask('删除分类？','「'+groups[group]+'」内的模板会移至「未分类」，不会删除模板。','删除分类',{danger:true}))return
  }else{
   name=await ask(action==='create'?'新建分类':'重命名分类','分类名称最多 30 个字符。','保存',{value:groups[group]||''});
   if(!name)return
  }
  groupBox.inert=true;
  try{
   receive(await api('templates',{op:'category',action,group,name}));
   if(action==='create'){filter=groups.length-1;set('findTpl','')}
   groupRows();draw(true);txt('groupInfo','已保存分类设置')
  }catch(e){txt('groupInfo',e.message)}finally{groupBox.inert=false}
 }
 bind('catTpl',async()=>{if(locked||!await allow())return;groupRows();txt('groupInfo','删除分类后，模板移至「未分类」。');groupBox.showModal()});
 bind('groupDone',()=>groupBox.close());bind('groupAdd',()=>manage('create'));

 $('findTpl').oninput=()=>draw(!dirty());
 bind('openTpl',()=>single(async()=>{
  if(mode!=='gen')return;
  receive(await api('templates',{op:'list'}));filter=-1;topic='';set('findTpl','');draw(true);
  await new Promise(done=>{box.onclose=done;box.showModal();$('findTpl').focus()});
  $('prompt').focus()
 }));
 bind('exitTpl',async()=>{if(!locked&&await allow())box.close()});
 box.oncancel=e=>{e.preventDefault();$('exitTpl').click()};
 bind('newTpl',async()=>{if(!locked&&await allow()){details(fresh());$('tplName').focus()}});
 bind('useCurrent',()=>set('tplText',val('prompt')));
 bind('pickCover',()=>$('coverFile').click());
 $('coverFile').onchange=()=>work(async()=>{
  const f=$('coverFile').files[0];set('coverFile','');if(!f)return;
  if(!['image/png','image/webp','image/jpeg'].includes(f.type))throw Error('请选择 PNG、JPG 或 WebP 图片');
  cover=await thumb(f);preview();note('')
 });
 async function save(){
  const t=values();if(!t.name.trim()||!t.prompt.trim())return note('请填写模板名称和提示词。');
  await work(async()=>{
   const builtIn=selected.en;
   receive(await api('templates',{op:'save',...t,id:selected.id}));
   filter=builtIn?t.group:-2;topic=builtIn&&items.find(x=>x.id===selected.id)?.topic===topic?topic:'';set('findTpl','');draw();
   details(builtIn?items.find(x=>x.id===selected.id):items[0]);
   list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
   note(builtIn?'已保存模板':'已保存到我的模板')
  })
 }
 bind('saveTpl',save);
 bind('delTpl',async()=>{
  if(!await ask('删除模板？','将删除「'+selected.name+'」，已生成的图片和历史记录不受影响。','删除',{danger:true}))return;
  await work(async()=>{receive(await api('templates',{op:'delete',id:selected.id}));draw(true)})
 });
 bind('applyTpl',async()=>{
  const text=val('tplText');if(!text.trim())return note('请先填写提示词');
  if(val('prompt').trim()&&val('prompt')!==text&&!await ask('替换当前提示词？','将用模板内容替换文生图提示词，其他参数保持不变。','替换'))return;
  const family=val('tplModel'),mismatch=family!=='all'&&!my().key.startsWith(family);
  set('prompt',text);change();box.close();say(mismatch?'已填入提示词 · 推荐使用 '+labels[family]+'，当前模型未切换':'已填入提示词')
 })
})();


bind('example',()=>{set('prompt',ex);change();$('prompt').focus()});
bind('reset',()=>{states.gen=def();setup();say('已还原参数')});

bind('swap',()=>{const t=val('w');set('w',val('h'));set('h',t);manualDimensions()});
for(const k of ['pick','upload','uploadCanvas'])bind(k,()=>pickFiles());
$('file').onchange=()=>{const list=[...$('file').files];$('file').value='';if(list.length)guard(()=>single(()=>loadFiles(list,replaceAt)))};
const zone=$('zone'),frame=$('frame');
let zoomPx=null,panX=0,panY=0,grab=null,placing=true,space=false;
// All selection coordinates are source pixels, independent of CSS zoom and DPR.
let cropping=null;
function areaPoint(e,w,h){
 const b=frame.getBoundingClientRect();
 return [clip((e.clientX-b.left)/b.width*w,0,w),clip((e.clientY-b.top)/b.height*h,0,h)]
}
function updateCrop(g,e){
 const {w,h}=current(),[x,y]=areaPoint(e,w,h).map(Math.round),r=g.rect;
 let l=Math.min(x,g.u),t=Math.min(y,g.v),cw=Math.abs(x-g.u),ch=Math.abs(y-g.v);
 if(r){
  const dx=x-g.u,dy=y-g.v;
  l=r.l;t=r.t;cw=r.cw;ch=r.ch;
  if(g.grip==='move'){
   l=clip(l+dx,0,w-cw);t=clip(t+dy,0,h-ch)
  }else{
   const right=l+cw,bottom=t+ch;
   if(g.grip.includes('l')){l=clip(l+dx,0,right-1);cw=right-l}
   if(g.grip.includes('r'))cw=clip(cw+dx,1,w-l);
   if(g.grip.includes('t')){t=clip(t+dy,0,bottom-1);ch=bottom-t}
   if(g.grip.includes('b'))ch=clip(ch+dy,1,h-t)
  }
 }
 const valid=cw>0&&ch>0;
 cropping.rect=valid?{l,t,cw,ch}:null;
 show('cropBox',valid);$('cropApply').disabled=!valid||(cw===w&&ch===h);
 txt('cropSize',valid?'保留 '+dim(cw,ch)+' px · 拖动边框调整，框内移动':'拖动框选保留区域 · Esc 取消');
 if(valid)Object.assign($('cropBox').style,{left:l*100/w+'%',top:t*100/h+'%',width:cw*100/w+'%',height:ch*100/h+'%'})
}
function quitCrop(){
 cropping=null;show('cropBox',false);show('cropTools',false);
 zone.classList.remove('cropping');root.classList.remove('cropping');
 for(const el of [$('desk').querySelector('.side'),$('strip'),$('desk').querySelector('.actions')])el.inert=false
}
function cancelCrop(){
 if(!cropping)return;
 quitCrop();paint();resetPreview()
}
bind('crop',()=>{
 if(!interactive()||mode!=='expand'||cropping)return;
 params();cropping={state:structuredClone(my()),rect:null};zone.classList.add('cropping');root.classList.add('cropping');
 for(const el of [$('desk').querySelector('.side'),$('strip'),$('desk').querySelector('.actions')])el.inert=true;
 txt('cropSize','拖动框选保留区域 · Esc 取消');$('cropApply').disabled=true;
 paint();resetPreview();$('cropCancel').focus()
});
bind('cropCancel',cancelCrop);
bind('cropApply',()=>single(async()=>{
 if(!cropping?.rect||mode!=='expand')return;
 const start=performance.now(),source=current(),state=cropping.state,rect=cropping.rect,{l,t,cw:w,ch:h}=rect;
 if(w*h>72000000||Math.max(w,h)>16384)return info('裁剪区域过大','保留范围不能超过 7,200 万像素，单边不能超过 16,384 px。');
 const pic=await decode(sourceOf(source)),temp=canvas(w,h);
 try{
  if(pic.width!==source.w||pic.height!==source.h)throw Error('底图尺寸已变化，请重新上传');
  temp.getContext('2d').drawImage(pic,l,t,w,h,0,0,w,h);
  const blob=await asPNG(temp);
  const out={name:source.name.replace(/\.(png|jpe?g|webp)$/i,'').replace(/(?: · 裁剪)+$/,'')+' · 裁剪',
   type:'图片扩展',model:'本地画布',params:state,w,h,cat:'未分类',prompt:'',loras:[],blob,thumb:await thumb(blob),
   parent:source.name,parentID:source.id||source.savedId,input:dim(source.w,source.h),
   effects:{处理方式:'裁剪',左上角:l+'，'+t,保留区域:dim(w,h)},elapsedMs:Math.round(performance.now()-start)};
  origins.set(out,{original:source,crop:rect,state:structuredClone(state)});
  await persistHistory('expand',out);
  expandRecords.unshift(out);quitCrop();nextCanvas(out);await loadStage();
  say('已裁剪至 '+dim(w,h)+' · Ctrl+Z 撤销')
 }finally{dispose(pic);dispose(temp)}
}));
window.addEventListener('keydown',e=>{
 if(busy||loading||e.isComposing||document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
 if(mode==='expand'&&cropping&&(e.key==='Escape'||e.key==='Enter')){
  e.preventDefault();if(e.key==='Escape')cancelCrop();else if(cropping.rect)$('cropApply').click();return
 }
 if(!e.ctrlKey||e.shiftKey||e.altKey||e.key.toLowerCase()!=='z')return;
 if(mode==='expand'&&(cropping||origins.get(current())?.original)){
  e.preventDefault();if(e.repeat)return;
  if(cropping)cancelCrop();else $('xpPrevious').click()
 }
});

const detailSources=new Map();
const interactive=()=>!loading&&!busy&&tasks.includes(mode)&&!!current();
const dpi=()=>window.devicePixelRatio||1;
const displayObject=()=>{
 if(mode!=='expand')return result()||current();
 const p=plan();return p.err?current():p
};
function layer(id,obj){
 const el=$(id),old=detailSources.get(id),source=obj&&sourceOf(obj);
 if(old&&old.source!==source){
  el.removeAttribute('src');if(old.blob)URL.revokeObjectURL(old.url);detailSources.delete(id)
 }
 if(source&&!detailSources.has(id)){
  const blob=typeof source!=='string',url=blob?URL.createObjectURL(source):source;
  detailSources.set(id,{source,blob,url});el.src=url
 }
 show(id,!!source)
}
function clearDetail(){layer('sharp',null);layer('rawSharp',null)}
function splitPosition(){
 const v=clip(+val('compare'),0,100);
 $('cut').style.left=v+'%';$('rawSharp').style.clipPath='inset(0 '+(100-v)+'% 0 0)'
}
function autoScale(o){
 const pad=mode==='expand'?56:0;
 return Math.min(Math.max(1,zone.clientWidth-pad)/o.w,Math.max(1,zone.clientHeight-pad)/o.h)*dpi()
}
function fit(){
 if(!tasks.includes(mode)||!current()||!img||!zone.clientWidth||frame.hidden)return;
 const o=displayObject(),fitZoom=autoScale(o),z=zoomPx??fitZoom;
 const width=o.w*z/dpi(),height=o.h*z/dpi();
 frame.style.width=width+'px';frame.style.height=height+'px';
 const boundX=(zone.clientWidth+width)*.48,boundY=(zone.clientHeight+height)*.48;
 panX=clip(panX,-boundX,boundX);panY=clip(panY,-boundY,boundY);
 frame.style.transform='translate('+panX+'px,'+panY+'px)';
 txt('viewRatio',Number((z*100).toFixed(1))+'%');
 $('zoomIn').disabled=z>=Math.max(16,fitZoom*2);$('zoomOut').disabled=z<=Math.min(.02,fitZoom/4);
 press($('one'),zoomPx===1);
 const out=result(),xp=mode==='expand'&&(!out||o.expand||!!cropping);
 if(xp||Math.max(width,height)*dpi()<1400&&z<.999)return clearDetail();
 if(mode==='sr'&&out){layer('sharp',out);layer('rawSharp',current());splitPosition()}
 else{layer('rawSharp',null);layer('sharp',out||current())}
}
function resetPreview(){
 zoomPx=null;panX=panY=0;grab=null;zone.classList.remove('moving');clearDetail();fit()
}
function scalePreview(delta,x=0,y=0){
 if(!interactive())return;
 const f=autoScale(displayObject()),old=zoomPx??f;
 zoomPx=clip(old*delta,Math.min(.02,f/4),Math.max(16,f*2));
 panX=x+(panX-x)*zoomPx/old;panY=y+(panY-y)*zoomPx/old;fit()
}
function switchPlacement(v){
 placing=!!v;zone.classList.toggle('placing',placing);press($('placeMode'),placing);
 txt('placeMode',placing?'移动原图':'平移视图');$('placeMode').title=placing?'点击切换到平移视图':'点击切换到移动扩图中的原图'
}
function setPads(arr,initial=plan()){
 const [l,r,t,b]=arr.map(n=>clip(Math.round(n)||0,0,16384)),s=my();
 Object.assign(s,{baseW:initial.refW,baseH:initial.refH,r:custom,mp:0,w:initial.refW+l+r,h:initial.refH+t+b,x:l+r?l/(l+r):.5,y:t+b?t/(t+b):.5});
 set('w',s.w);set('h',s.h);change()
}
bind('padReset',()=>{const a=current();if(a){
 Object.assign(my(),{r:'原图',mp:0,w:a.w,h:a.h,baseW:a.w,baseH:a.h,x:.5,y:.5});
 set('w',a.w);set('h',a.h);change();switchPlacement(true);resetPreview()
}});
for(const d of 'LRTB'){
 const e=$('pad'+d);
 e.oninput=()=>{if(e.value!=='')setPads([...'LRTB'].map(k=>+val('pad'+k)))};
 e.onblur=()=>{if(mode==='expand'&&current())controls()}
}
buttons('anchors',['左上','上','右上','左','居中','右','左下','下','右下'],(_,i)=>{my().x=(i%3)/2;my().y=Math.floor(i/3)/2;change()});
for(const d of ['T','TR','R','BR','B','BL','L','TL']){
 const h=ui('div','edgeHandle edge'+d);h.dataset.edge=d;h.title='拖动调节画布';$('edges').append(h)
}
bind('placeMode',()=>switchPlacement(!placing));
bind('zoomIn',()=>scalePreview(1.25));bind('zoomOut',()=>scalePreview(.8));
bind('one',()=>{if(interactive()){zoomPx=1;panX=panY=0;fit()}});
bind('viewRatio',resetPreview);bind('restoreView',resetPreview);
window.addEventListener('keydown',e=>{if((mode==='expand')&&e.code==='Space'&&!/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)){space=true;e.preventDefault()}});
window.addEventListener('keyup',e=>{if(e.code==='Space')space=false});window.addEventListener('blur',()=>space=false);
zone.addEventListener('wheel',e=>{
 if(e.target.closest('.zoneTools'))return;
 if(!interactive()||grab)return;
 e.preventDefault();const b=zone.getBoundingClientRect();
 scalePreview(e.deltaY>0?1/1.14:1.14,e.clientX-b.x-b.width/2,e.clientY-b.y-b.height/2)
},{passive:false});
zone.addEventListener('pointerdown',e=>{
 if(e.target.closest('.zoneTools'))return;
 if(!interactive()||e.button!==0)return;
 e.preventDefault();const p=plan(),box=frame.getBoundingClientRect(),xp=mode==='expand'&&!p.err;
 const z=box.width/(xp?p.w:displayObject().w);
 const edge=e.target.dataset.edge,split=mode==='sr'&&!!result()&&(e.target===$('cut')||Math.abs(e.clientX-(box.left+box.width*val('compare')/100))<9);
 const start={id:e.pointerId,x:e.clientX,y:e.clientY,z,p};
 if(cropping&&!space&&e.clientX>=box.left&&e.clientY>=box.top&&e.clientX<=box.right&&e.clientY<=box.bottom){
  const a=current(),[u,v]=areaPoint(e,a.w,a.h);
  if(cropping){const grip=e.target.closest('[data-grip]')?.dataset.grip;grab={type:'crop',...start,u:Math.round(u),v:Math.round(v),grip,rect:grip&&cropping.rect};updateCrop(grab,e)}
 }else if(split)grab={type:'split',...start};
 else if(xp&&edge){
  zoomPx=z*dpi();grab={...start,type:'edge',edge,px:panX,py:panY}
 }else if(xp&&!space&&(placing||e.shiftKey)&&e.clientX>=box.left+p.x*z&&e.clientX<=box.left+(p.x+p.refW)*z&&e.clientY>=box.top+p.y*z&&e.clientY<=box.top+(p.y+p.refH)*z)grab={type:'place',...start,sx:my().x,sy:my().y};
 else grab={type:'pan',id:e.pointerId,x:e.clientX-panX,y:e.clientY-panY};
 zone.classList.add('moving');zone.setPointerCapture(e.pointerId)
});
zone.addEventListener('pointermove',e=>{
 if(grab?.id!==e.pointerId)return;
 const g=grab,p=g.p;
 if(g.type==='crop')return updateCrop(g,e);
 if(g.type==='pan'){panX=e.clientX-g.x;panY=e.clientY-g.y;fit();return}
 if(g.type==='split'){
  const b=frame.getBoundingClientRect();set('compare',clip((e.clientX-b.left)*100/b.width,0,100));splitPosition()
 }else if(g.type==='edge'){
  const old=[p.x,p.dx-p.x,p.y,p.dy-p.y],pad=[...old],dx=Math.round((e.clientX-g.x)/g.z),dy=Math.round((e.clientY-g.y)/g.z);
  for(const [i,k] of [...'LRTB'].entries())if(g.edge.includes(k))pad[i]=clip(old[i]+[-dx,dx,-dy,dy][i],0,16384-(i<2?p.refW:p.refH)-old[i^1]);
  if((p.refW+pad[0]+pad[1])*(p.refH+pad[2]+pad[3])>72000000)return;
  panX=g.px+((pad[1]-old[1])-(pad[0]-old[0]))*g.z/2;panY=g.py+((pad[3]-old[3])-(pad[2]-old[2]))*g.z/2;
  setPads(pad,p);return
 }else{
  if(p.dx)my().x=clip(g.sx+(e.clientX-g.x)/(g.z*p.dx),0,1);
  if(p.dy)my().y=clip(g.sy+(e.clientY-g.y)/(g.z*p.dy),0,1)
 }
 paint()
});
for(const k of ['pointerup','pointercancel','lostpointercapture'])zone.addEventListener(k,e=>{
 if(grab?.id===e.pointerId){
  if(grab.type==='crop'&&k==='pointerup')updateCrop(grab,e);
  grab=null;zone.classList.remove('moving')}
});
zone.addEventListener('dblclick',e=>{if(!e.target.closest('.zoneTools')&&interactive()&&!e.target.dataset.edge&&!cropping)resetPreview()});
window.addEventListener('resize',fit);


let refs=[],refIndex=-1,replaceAt=-1,mentionIndex=0,peekStart=-1;
const refLimit=()=>Sampling.limits[states.edit.key]||1,refName=i=>i<0?'画布底图':'图'+(i+1);
function placeRef(i){
 if(mode!=='edit'||!refs[i])return;
 return single(async()=>{refIndex=i;await queueChanged();say('画布底图 · '+refName(i))})
}
function queueUI(){
 if(mode!=='edit')return;
 const limit=refLimit();txt('refN',refs.length+' / '+limit);
 $('refUpload').disabled=refs.length>=limit;
 txt('refNote','可拖入历史图片，点击编号插入提示词。');
 $('refList').replaceChildren(...refs.map((a,i)=>{
  const box=ui('section','refCard'),pic=button('',()=>view(a),'refPic');
  pic.draggable=true;
  pic.ondragstart=e=>{e.dataTransfer.setData('application/x-pixellab-ref',String(i));e.dataTransfer.effectAllowed='copy'};
  pic.ondragend=()=>zone.classList.remove('over');
  pic.oncontextmenu=e=>openMenu(e,[
   ['image-plus','添加到画布',()=>placeRef(i)],['at-sign','插入提示词',()=>insertRef(i,false)],
   ['zoom-in','查看图片',()=>view(a)],['copy','复制图片',()=>copyImage(a)]
  ]);
  const im=new Image();im.src=a.thumb;im.draggable=false;im.alt=refName(i);pic.title=a.name+' · '+dim(a.w,a.h);pic.append(im);
  press(pic,i===refIndex);const bar=ui('div','line refBar');
  const at=button('@'+refName(i),()=>insertRef(i,false),'bare accent');at.title='插入到提示词';
  bar.append(at,tool('replace','更改'+refName(i),()=>pickFiles(i)),tool('trash-2','删除'+refName(i),()=>single(()=>deleteRef(i))));
  const tag=ui('span','refSize',dim(a.w,a.h));pic.append(tag);box.append(pic,bar);return box
 }));
 if(!refs.length)$('refList').append(ui('p','muted refEmpty','可将底部历史图片拖到这里，输入 @ 引用。'))
}
function pickFiles(i=-1){
 replaceAt=i;$('file').multiple=mode==='edit'&&i<0;$('file').value='';$('file').click()
}
async function loadFiles(files,index=-1){
 if(!files.length)return;
 if(mode!=='edit')return upload(files[0]);
 if(index<0&&refs.length+files.length>refLimit())return info('参考图数量超限',models[my().key]+' 最多接收 '+refLimit()+' 张，本次还可添加 '+(refLimit()-refs.length)+' 张。原有参考图已保留。');
 const list=[];
 for(const f of files){
  if(!['image/png','image/jpeg','image/webp'].includes(f.type))throw Error('仅支持 PNG、JPG 和 WebP 图片');
  const pic=await decode(f);const {width:w,height:h}=pic;dispose(pic);
  list.push({blob:f,raw:true,name:f.name,w,h,thumb:await thumb(f)})
 }
 if(index>=0){if(!refs[index])return;refs[index]=list[0]}
 else refs.push(...list);
 if(index>=0&&index===refIndex)await queueChanged();
 else{queueUI();controls()}
 say(index<0?'已添加 '+list.length+' 张参考图':'已更改'+refName(index))
}
// Keep the original bytes while a reference is in the queue. Repeated scaling
// resamples from this source and never modifies an asset or an older history item.
const scaleSources=new WeakMap();
bind('scaleRef',()=>single(async()=>{
 const a=cur.edit;
 if(mode!=='edit'||!a||loading)return;
 params();
 const master=scaleSources.get(a)||a,box=$('scaleBox'),best=Expansion.editTarget(master);
 const labels=['scaleW','scaleH','scaleP'];
 $('scaleThumb').src=a.thumb;
 txt('scaleFrom',refName(refIndex)+' · 当前 '+dim(a.w,a.h)+' px');
 txt('scaleModel',models[my().key]+' · 推荐尺寸');
 txt('scaleBest',dim(best.w,best.h)+' px');
 const same=({w,h})=>w===a.w&&h===a.h;
 $('scaleNow').disabled=same(best);
 $('scaleReset').disabled=same(master);
 let target;
 function refresh(size,key){
  target=null;
  const good=size&&[size.w,size.h].every(x=>Number.isSafeInteger(x)&&x>0);
  if(good){
   const values=[size.w,size.h,+((master.w>=master.h?size.w/a.w:size.h/a.h)*100).toFixed(4)];
   labels.forEach((id,i)=>{if(id!==key)set(id,values[i])})
  }
  const error=!good?'请输入正整数宽高或大于零的百分比。':Math.max(size.w,size.h)>16384||size.w*size.h>72000000?'单边不能超过 16,384 px，总像素不能超过 7,200 万。':'';
  const warn=!error&&Expansion.budget(size.w,size.h).blocked;
  if(!error&&!same(size))target=size;
  $('scaleApply').disabled=!target;
  $('scaleHint').classList.toggle('warn',!!error||warn);
  txt('scaleHint',error||(warn?'超出模型建议范围，生成时可能需要更多显存。':'仅更改当前参考图，保留原始文件。')+(my().r==='原图'&&!my().mp?' 输出尺寸跟随参考图。':' 已单独设置的输出尺寸不变。'))
 }
 for(const id of labels)$(id).oninput=()=>{
  const n=$(id).valueAsNumber;
  if(!Number.isFinite(n)||n<=0||(id!=='scaleP'&&!Number.isInteger(n)))return refresh(null,id);
  const z=id==='scaleW'?n/master.w:id==='scaleH'?n/master.h:n/100*Math.max(a.w,a.h)/Math.max(master.w,master.h);
  const w=Math.round(master.w*z),h=Math.round(master.h*z);
  refresh(w||h?{w:Math.max(1,w),h:Math.max(1,h)}:null,id)
 };
 refresh(a);
 $('scaleReset').onclick=()=>refresh(master);
 $('scaleCancel').onclick=()=>box.close('');
 $('scaleNow').onclick=()=>{target=best;box.close('apply')};
 $('scaleForm').onsubmit=e=>{e.preventDefault();if(target)box.close('apply')};
 box.returnValue='';
 const ok=await new Promise(done=>{box.onclose=()=>{box.onclose=null;done(box.returnValue==='apply')};box.showModal();$('scaleW').select()});
 if(!ok||!target)return;
 const {w,h}=target;
 const base=scaleSources.get(a)||{w:a.w,h:a.h,name:a.name,blob:await bytesOf(a)};
 const blob=w===base.w&&h===base.h?base.blob:await imageForModel(base,{w,h});
 const next={name:base.name,raw:true,blob,w,h,thumb:await thumb(blob)};
 scaleSources.set(next,base);
 if(refIndex<0)cur.edit=next;else refs[refIndex]=next;await queueChanged();say('已将'+refName(refIndex)+'缩放至 '+dim(w,h)+' px')
}));
async function queueChanged(){
 if(refIndex>=0)cur.edit=refs[refIndex]||null;results.edit=editRecords.includes(cur.edit)?cur.edit:null;hideMention();setup();await loadStage()
}
async function deleteRef(i){
 const s=my(),used=Array.from(s.prompt.matchAll(/(?:[@＠]图片?(\d+)|<image(\d+)>)/gi)).some(m=>+(m[1]||m[2])===i+1);
 if(used&&!await ask('删除'+refName(i),'会同时移除提示词中对应的 @ 引用，其余图片将重新编号。','删除',{danger:true}))return;
 refs.splice(i,1);
 s.prompt=s.prompt.replace(/(?:[@＠]图片?(\d+)|<image(\d+)>)/gi,(t,a,b)=>{const n=+(a||b);return n===i+1?'':n>i+1?'@图'+(n-1):t});
 if(i===refIndex)cur.edit=null;
 refIndex=i===refIndex?-1:refIndex-(i<refIndex?1:0);
 await queueChanged();say('已移除参考图')
}
// Keep the native textarea for IME, selection, undo and keyboard navigation.
function syncInk(){
 const box=$('prompt'),ink=$('promptColors');
 if(ink.hidden)return;
 ink.style.width=box.clientWidth+'px';ink.style.height=box.clientHeight+'px';
 ink.scrollTop=box.scrollTop;ink.scrollLeft=box.scrollLeft
}
function highlightRefs(){
 const box=$('prompt'),ink=$('promptColors'),v=box.value;
 const stamp=mode+'|'+refs.length+'|'+v;
 if(ink.stamp===stamp)return;
 ink.stamp=stamp;ink.replaceChildren();let ptr=0;
 if(mode==='edit')for(const hit of v.matchAll(/[@＠]图片?(\d+)/g)){
  const index=Number(hit[1]);if(!index||index>refs.length)continue;
  const token=ui('mark','',hit[0]);
  ink.append(document.createTextNode(v.slice(ptr,hit.index)),token);ptr=hit.index+hit[0].length
 }
 if(ptr)ink.append(document.createTextNode(v.slice(ptr)+'\u200b'));
 ink.hidden=!ptr;box.classList.toggle('withRefs',!!ptr);syncInk()
}
$('prompt').addEventListener('scroll',syncInk);
new ResizeObserver(syncInk).observe($('prompt'));
function hideMention(){show('mention',false);peekStart=-1;mentionIndex=0}
function insertRef(i,replace=true){
 const box=$('prompt'),from=replace&&peekStart>=0?peekStart:box.selectionStart;
 box.setRangeText('@'+refName(i)+' ',from,box.selectionEnd,'end');hideMention();box.focus();change()
}
function suggestRefs(){
 hideMention();if(mode!=='edit'||!refs.length)return;
 const input=$('prompt'),prefix=input.value.slice(0,input.selectionStart),m=prefix.match(/[@＠](?:图片?(\d*))?$/);
 if(!m)return;peekStart=m.index;
 const buttons=refs.map((a,i)=>{
  const b=button(refName(i),()=>insertRef(i),'bare mentionBtn'),im=new Image();im.src=a.thumb;im.alt='';b.prepend(im);
  b.onmousedown=e=>e.preventDefault();b.hidden=!!m[1]&&!String(i+1).startsWith(m[1]);return b
 }).filter(b=>!b.hidden);
 if(!buttons.length)return hideMention();
 $('mention').replaceChildren(...buttons);press(buttons[0],true);show('mention',true);
 $('mention').scrollIntoView({block:'nearest'})
}
$('prompt').addEventListener('keydown',e=>{
 if(e.isComposing||$('mention').hidden)return;
 const a=[...$('mention').children];
 if(e.key==='Escape'){e.preventDefault();return hideMention()}
 if(['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)){
  e.preventDefault();mentionIndex=(mentionIndex+(['ArrowDown','ArrowRight'].includes(e.key)?1:-1)+a.length)%a.length;
  a.forEach((b,i)=>press(b,i===mentionIndex));a[mentionIndex].scrollIntoView({block:'nearest'})
 }else if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();a[mentionIndex]?.click()}
});
$('prompt').addEventListener('blur',()=>setTimeout(()=>{if(!$('mention').contains(document.activeElement))hideMention()},110));
$('prompt').addEventListener('click',suggestRefs);
$('prompt').addEventListener('compositionend',suggestRefs);
bind('refUpload',()=>pickFiles());
function usedIndices(s=states.edit){
 const indices=new Set();
 if(cur.edit)indices.add(refIndex<0?refs.indexOf(cur.edit):refIndex);
 for(const match of s.prompt.matchAll(/(?:[@＠]图片?(\d+)|<image(\d+)>)/gi)){
  const i=+(match[1]||match[2])-1;
  if(refs[i])indices.add(i)
 }
 return [...indices]
}
function usedRefs(s){return usedIndices(s).map(i=>i<0?cur.edit:refs[i])}
function mappedPrompt(s){
 const order=usedIndices(s);
 return s.prompt.replace(/(?:[@＠]图片?(\d+)|<image(\d+)>)/gi,(_,n,m)=>'<image'+(order.indexOf(+(n||m)-1)+1)+'>')
}
function refIssue(s){
 const invalid=Array.from(s.prompt.matchAll(/(?:[@＠]图片?|<image)(\d+)/gi)).find(m=>+m[1]<1||+m[1]>refs.length);
 if(s.prompt.trim()&&!invalid&&!usedRefs(s).length)return '请用 @ 选择参考图，或将参考图拖到画布';
 if(invalid)return '找不到图'+invalid[1]+'，请重新选择参考图';
 if(usedRefs(s).length>refLimit())return '包含画布底图在内，当前模型最多支持 '+refLimit()+' 张参考图';
 return ''
}
for(const el of [$('refs'),$('zone')]){
 el.ondragover=e=>{e.preventDefault();if(!busy&&!cropping&&mode!=='gen')el.classList.add('over')};
 el.ondragleave=e=>{if(!el.contains(e.relatedTarget))el.classList.remove('over')};
 el.ondrop=e=>{e.preventDefault();el.classList.remove('over');const index=e.dataTransfer.getData('application/x-pixellab-ref');
 if(dragRecord&&e.dataTransfer.getData('application/x-pixellab-history')===mode){
  const a=dragRecord;endRecordDrag();
  if(mode==='expand'&&el===zone&&!busy&&!cropping&&expandRecords.includes(a)){
   guard(()=>single(async()=>{
    params();const currentSettings=structuredClone(states.expand);
    cur.expand=results.expand=a;
    states.expand={...currentSettings,w:a.w,h:a.h,baseW:a.w,baseH:a.h,mp:0,r:'原图',x:.5,y:.5};
    switchPlacement(true);setup();await loadStage();say('已载入历史图片，拖动边框继续扩展')
   }))
  }
  if(mode==='edit'&&!busy&&editRecords.includes(a))guard(()=>single(()=>el===zone?editBase(a):addReference(a)));
  return
 }
 if(index!==''&&el===zone&&mode==='edit'&&!busy){guard(()=>placeRef(+index));return}
 const list=Array.from(e.dataTransfer.files);if(!busy&&!cropping&&mode!=='gen')guard(()=>single(()=>loadFiles(list)))}
}



all('button,input[type=checkbox],summary,select,a').forEach(b=>{b.classList.add('cursor-interaction');if(b.tagName==='BUTTON'&&b.id!=='px-accept'&&b.id!=='px-scaleApply')b.type='button'});
for(const el of all('[data-tab]'))el.onclick=()=>guard(async()=>{
 if(!store||busy||el.dataset.tab===mode)return;
 if(el.dataset.tab==='settings'&&tasks.includes(mode))groupKey=my().key;
 const target=el.dataset.tab;
 const task=go(target);
 if(!reduceMotion.matches){
  const panel=$(target==='lib'||target==='settings'?target:'desk');
  panel.animate([{opacity:.52},{opacity:1}],{duration:180,easing:'cubic-bezier(.2,.76,.25,1)'})
 }
 await task
});
$('model').onchange=()=>{
 const s=my(),next=val('model');
 if(mode==='edit'&&refs.length>Sampling.limits[next]){
  set('model',s.key);return info('参考图数量超限',models[next]+' 最多接收 '+Sampling.limits[next]+' 张，当前有 '+refs.length+' 张。请移除多余参考图后再更换模型。')
 }
 s.key=next;delete s.versionPath;s.loras=[];
 if(mode==='gen'){
  s.mp=s.key.startsWith('q')?4:1;
  if(next.startsWith('q')&&!sizes[s.r]&&s.r!==custom)s.r='1:1';
  if(next==='kt')Object.assign(s,{r:'1:1',w:1024,h:1024,neg:''})
 }
 if(mode==='edit'&&!targets(s.key).includes(s.mp))s.mp=0;
 if(mode!=='sr'&&mode!=='matte')preset(s);
 
setup();change();guard(()=>scan(true))
};

bind('modelVersion',()=>focusModel());
bind('run',()=>single(run));bind('refresh',()=>scan());bind('manage',()=>focusModel(true));bind('modelState',()=>focusModel());
bind('save',()=>single(()=>addAsset(result())));bind('all',()=>go('lib',photo(result()?.savedId)));bind('clear',()=>single(()=>forget()));
for(const k of ['sendEdit','toEdit'])bind(k,()=>single(()=>send('edit')));
for(const k of ['sendExpand','toExpand'])bind(k,()=>single(()=>send('expand')));
for(const k of ['sendMatte','toMatte'])bind(k,()=>single(()=>send('matte')));
for(const k of ['sendSr','toSr'])bind(k,()=>single(()=>send('sr')));
for(const k of ['view','zoom'])bind(k,()=>view(result()||current()));
for(const k of ['export','libExport'])bind(k,()=>download(result()));
for(const k of ['fav','bigFav'])bind(k,()=>favorite(current()));
bind('bigDel',()=>discard([selected]));bind('bigExport',()=>download(shown));bind('back',closePhoto);
bind('prev',()=>flip(-1));bind('next',()=>flip(1));
bind('minus',()=>viewerScale(zoomLevel*.8));bind('more',()=>viewerScale(zoomLevel*1.25));
bind('z',()=>viewerScale(1));bind('fit',()=>viewerScale(1));bind('actual',()=>viewerScale('actual'));
bind('reuse',async()=>{const asset=current();resetFrom(asset);await go('gen');say('已载入生成参数，请核对 LoRA 和提示词后再生成')});
function resetFrom(asset){
 const s=structuredClone(asset.params);if(!s||!entry(s.key)?.align)throw Error('找不到原始模型参数');
 states.gen={...def(),...s};
 if(s.key==='kt'&&!s.krea)states.gen.krea={...Krea.defaults(),rng:'cuda'};
 hydrate(states.gen);states.gen.seedLocked=true;
 
}
bind('start',async()=>{if(!works.length)await go('gen');else{set('search','');search='';category='all';chosen.clear();library()}});
$('cat').onchange=()=>{category=val('cat');chosen.clear();library()};
$('search').oninput=()=>{search=val('search').toLowerCase().trim();chosen.clear();library()};
$('scale').oninput=()=>{$('media').style.setProperty('--tile',val('scale')+'px')};$('scale').oninput();
$('assigned').onchange=()=>guard(()=>categorize([selected],val('assigned')));
bind('plusCat',()=>{show('newCat',$('newCat').hidden);set('catName','');if(!$('newCat').hidden)$('catName').focus()});
bind('setCat',()=>{if(val('catName').trim())return categorize([selected],val('catName').trim())});
$('catName').onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')$('setCat').click()};
$('allCheck').onchange=e=>{for(const a of matching())if(e.target.checked)chosen.add(a.id);else chosen.delete(a.id);selection()};
bind('batch',()=>categorize(checked()));bind('delete',()=>discard(checked()));bind('undo',()=>single(restore));
$('filename').onchange=()=>guard(rename);$('filename').onkeydown=e=>{if(e.isComposing)return;if(e.key==='Escape')set('filename',current().file.slice(0,-4));if(['Enter','Escape'].includes(e.key))e.target.blur()};
bind('openAssets',()=>showPlace({kind:'out'}));
bind('historyDir',()=>showPlace({kind:'history',mode}));
bind('reveal',async()=>{try{await showPlace({id:current()?.id,kind:'out'})}catch(e){await info('无法打开所在位置',e.message+'\n'+$('path').textContent)}});
bind('scan',()=>scan());
$('source').onchange=()=>guard(async()=>{
 const name=val('source');
 try{const data=await api('source',{source:name});store.source=data.source;showCatalog();say('已保存下载源，新任务将使用此设置')}
 catch(e){set('source',store.source);throw e}
});
new ResizeObserver(fit).observe(zone);
window.addEventListener('focus',()=>{if(!busy&&store&&!document.querySelector('dialog[open]'))guard(()=>scan(true))});
// The native host owns window shortcuts. Keep the canvas independent of page zoom.
const canvasMenu=ui('div','desktopCanvasMenu');
canvasMenu.hidden=true;
canvasMenu.setAttribute('role','menu');
canvasMenu.setAttribute('aria-label','画布操作');
root.append(canvasMenu);
let menuCleanup;
function dismissMenu(){
 if(canvasMenu.hidden)return;
 canvasMenu.hidden=true;canvasMenu.inert=true;
 menuCleanup=setTimeout(()=>canvasMenu.replaceChildren(),reduceMotion.matches?0:140)
}
function openMenu(e,actions){
 e.preventDefault();e.stopPropagation();dismissMenu();
 if(!actions.length||busy)return;
 clearTimeout(menuCleanup);canvasMenu.replaceChildren();canvasMenu.inert=false;
 const host=e.target.closest('dialog[open]')||root;
 host.append(canvasMenu);
 for(const [icon,label,fn] of actions){
  const item=button(label,()=>{dismissMenu();return fn()});
  item.prepend(glyph(icon));item.setAttribute('role','menuitem');canvasMenu.append(item)
 }
 canvasMenu.hidden=false;
 canvasMenu.style.left=clip(e.clientX,4,Math.max(4,innerWidth-canvasMenu.offsetWidth-5))+'px';
 canvasMenu.style.top=clip(e.clientY,4,Math.max(4,innerHeight-canvasMenu.offsetHeight-5))+'px'
}
async function imagePNG(a){
 const data=await bytesOf(a);
 if(data.type==='image/png')return data;
 const im=await decode(data);
 try{
  const c=canvas(im.naturalWidth||im.width,im.naturalHeight||im.height);
  try{c.getContext('2d').drawImage(im,0,0);return await asPNG(c)}finally{dispose(c)}
 }finally{dispose(im)}
}
async function copyImage(a){
 if(!a)return;
 let message;
 try{
  if(!navigator.clipboard?.write||!window.ClipboardItem)throw Error('当前运行环境不支持复制图片');
  await navigator.clipboard.write([new ClipboardItem({'image/png':imagePNG(a)})]);
  message='已复制图片'
 }catch(err){message='复制失败，请检查剪贴板权限或图片大小'}
 if($('large').open){
  txt('copyStatus',message);clearTimeout(copyClock);copyClock=setTimeout(()=>txt('copyStatus',''),2400)
 }else toast(message,message.startsWith('已')?'good':'warn')
}
let copyClock;
const copyStatus=ui('span','copyStatus');copyStatus.id='px-copyStatus';copyStatus.setAttribute('role','status');$('large').append(copyStatus);
function assetActions(a){
 if(mode!=='lib'||!a)return [];
 return [['edit','square-pen'],['expand','expand'],['sr','scan']].map(([target,icon])=>
  [icon,'发送到'+names[target],()=>single(async()=>{
   if($('large').open)closePhoto();
   await send(target,a)
  })])
}
function pictureMenu(e,a){
 if(a)openMenu(e,[['copy','复制图片',()=>copyImage(a)],['zoom-in','查看图片',()=>view(a)],...assetActions(a)])
}
$('scroll').oncontextmenu=e=>{if(shown)openMenu(e,[['copy','复制图片',()=>copyImage(shown)],...assetActions(shown),['maximize-2','适合窗口',()=>viewerScale(1)],['scan','实际大小  1:1',()=>viewerScale('actual')]])};
bind('bigCopy',()=>copyImage(shown));bind('libCopy',()=>copyImage(current()));
async function newCanvas(){
 if(!tasks.includes(mode))return;
 params();dismissMenu();hideMention();replaceAt=-1;
 cur[mode]=null;if(mode!=='gen')results[mode]=null;
 if(mode==='edit')refIndex=-1;
 const s=my();s.prompt='';s.neg='';
 if(mode==='expand'){s.r='原图';s.mp=0;s.x=s.y=.5;delete s.baseW;delete s.baseH}
 if(mode==='sr')set('compare',50);
 set('prompt','');set('neg','');$('file').value='';
 if(cropping)quitCrop();
 setup();await loadStage();emptymsg();say('已新建画布 · 历史记录已保留')
}
bind('newCanvas',()=>single(newCanvas));

window.addEventListener('pointerdown',e=>{if(!canvasMenu.contains(e.target))dismissMenu()},true);
window.addEventListener('resize',dismissMenu);
window.addEventListener('blur',dismissMenu);
window.addEventListener('wheel',e=>{
 dismissMenu();
 if(e.ctrlKey)e.preventDefault();
},{capture:true,passive:false});
window.addEventListener('keydown',e=>{
 const key=e.key.toLowerCase();
 if(key==='escape'&&!canvasMenu.hidden){dismissMenu();e.preventDefault();e.stopImmediatePropagation();return}
 if(key==='f5'||key==='f12'||(e.ctrlKey&&['r','w','l','t','n','p','s','u','+','=','-','0'].includes(key))||(e.altKey&&['arrowleft','arrowright'].includes(key))){
  e.preventDefault();e.stopImmediatePropagation();
  if(!e.ctrlKey||document.querySelector('dialog[open]')||!interactive()||e.target.closest?.('input,textarea,select,[contenteditable]'))return;
  if(key==='0')resetPreview();
  if(key==='+'||key==='=')scalePreview(1.25);
  if(key==='-')scalePreview(.8)
 }
},true);
zone.addEventListener('contextmenu',e=>{
 e.preventDefault();
 if(grab||e.target.closest('.zoneTools')||cropping)return;
 const actions=[['image-plus','新建画布',()=>single(newCanvas)]];
 if(interactive()){
  const picture=result()||current();
  actions.unshift(['copy','复制图片',()=>copyImage(picture)]);
  if((mode==='gen'||mode==='edit')&&picture){
   for(const [key,icon] of [['edit','square-pen'],['expand','expand'],['sr','scan'],['matte','scissors']])
    if(key!==mode)actions.push([icon,names[key],()=>single(()=>send(key))])
  }
  for(const [icon,name,id] of [['maximize-2','适应窗口','restoreView'],['scan','实际大小  1:1','one'],['plus','放大','zoomIn'],['minus','缩小','zoomOut'],['expand','调整尺寸…','scaleRef'],['crop','裁剪图片','crop'],['folder-plus','添加资产','save'],['download','导出 PNG…','export']]){
   const el=$(id);
   if(!el||el.disabled||el.closest('[hidden]')||!el.getClientRects().length)continue;
   actions.push([icon,name,()=>el.click()])
  }
 }
 openMenu(e,actions)
});
window.addEventListener('keydown',e=>{if($('progress').open&&['Tab','Enter',' '].includes(e.key))return;if($('progress').open||busy){if(e.key==='F5'||(e.ctrlKey&&['r','w'].includes(e.key.toLowerCase()))||$('progress').open){e.preventDefault();e.stopPropagation()}}},true);
window.addEventListener('beforeunload',e=>{if($('progress').open){e.preventDefault();e.returnValue=true}});
window.addEventListener('dragover',e=>e.preventDefault());window.addEventListener('drop',e=>e.preventDefault());
async function init(){
 const arr=await device.catalog();let init=await api('initial');
 if(init.repair){
  const yes=await ask('存储目录异常',init.repair+'\n\n重建将补齐目录、备份失效索引并重新读取现有作品。无法恢复已删除的图片。取消后可先退出再恢复备份。','重建数据库',{caution:true});
  if(!yes){window.close();document.body.textContent='已取消重建。请恢复目录后重新启动 PixelLab。';return}
  init=await api('repair')
 }
 manifest=arr;store=init;works=init.works;parts=init.parts;loras=init.loras;loDirs=init.loDirs;setupStats();
 restoreHistory(init.history);
 const invalid=init.history?.invalid;delete store.history;
 $('source').title='自动下载优先使用魔搭，失败后依次尝试 HF-Mirror、Hugging Face。手动选择时仅使用指定来源。';
 options('source',Object.entries(sourceNames),init.source);jobState(init.jobs);await go('gen');root.dataset.ready='1';
 if(init.rebuilt)toast('数据库已重建 · 保留现有图片与分类');
 if(init.migrationWarnings?.length||invalid)toast([init.migrationWarnings?.length?init.migrationWarnings.length+' 件旧资产未移动，请检查原文件和目录权限':'',invalid?invalid+' 条历史记录不完整，已跳过':''].filter(Boolean).join(' · '),'warn');
 setInterval(()=>guard(poll),600);
 setInterval(()=>{if(!busy&&tasks.includes(mode)&&!document.hidden&&!document.querySelector('dialog[open]')&&!['px-add','px-model','px-versionPick'].includes(document.activeElement?.id))guard(async()=>{
  const n=await api('scan');if(JSON.stringify(parts)!==JSON.stringify(n.parts)||JSON.stringify(loras)!==JSON.stringify(n.loras))updateScan(n)
 })},15000)
}
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
function installHints(){
 const tip=ui('aside','pxHint'),head=ui('strong'),detail=ui('div');
 tip.id='px-hint';tip.setAttribute('role','tooltip');tip.setAttribute('popover','manual');
 tip.append(head,detail);root.append(tip);
 const help={gen:'输入提示词生成图片',edit:'使用参考图，或在画布上连续编辑',expand:'用 Turbo 向外扩展画面',sr:'放大图片并增强细节',matte:'提取主体，生成透明背景图片',lib:'管理已添加的作品',settings:'管理模型与下载任务'};
 for(const el of all('[data-tab]'))el.dataset.hint=help[el.dataset.tab]||'';
 const selector='[title],[data-hint],button[aria-label],button[data-tab]';
 let anchor=null,delay,timer,oldTitle=null,prior;
 function close(){
  clearTimeout(delay);
  if(!anchor)return;
  clearTimeout(timer);
  if(oldTitle!==null&&!anchor.hasAttribute('title'))anchor.title=oldTitle;
  if(prior===null)anchor.removeAttribute('aria-describedby');else anchor.setAttribute('aria-describedby',prior);
  anchor=null;oldTitle=null;tip.classList.remove('shown');
  timer=setTimeout(()=>{if(tip.matches(':popover-open'))tip.hidePopover()},reduceMotion.matches?0:125)
 }
 function enter(el){
  if(el===anchor)return;
  close();
  if(!el||el.closest('[inert],[hidden]')||el.matches('option,svg title')||!tip.showPopover)return;
  const label=(el.getAttribute('aria-label')||el.innerText||'').trim();
  const content=(el.getAttribute('title')||el.dataset.hint||el.getAttribute('aria-label')||'').trim();
  if(!content)return;
  clearTimeout(timer);anchor=el;prior=el.getAttribute('aria-describedby');oldTitle=el.getAttribute('title');
  if(oldTitle!==null)el.removeAttribute('title');
  delay=setTimeout(()=>{
   if(!el.isConnected||!el.getClientRects().length||el.closest('[inert],[hidden]'))return close();
   const lines=content.split('\n');
   head.textContent=label&&label.length<=22&&label!==content&&!content.startsWith(label)?label:lines.shift();
   detail.textContent=head.textContent===label&&label!==content&&!content.startsWith(label)?content:lines.join('\n');
   detail.hidden=!detail.textContent;
   const host=el.closest('dialog[open]')||root;
   if(tip.parentElement!==host){if(tip.matches(':popover-open'))tip.hidePopover();host.append(tip)}
   if(!tip.matches(':popover-open'))tip.showPopover();
   const r=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight;
   const center=r.left+r.width/2,left=clip(center-w/2,10,Math.max(10,innerWidth-w-10));
   const above=r.top>=h+20||r.top>innerHeight-r.bottom&&r.bottom+h+20>innerHeight;
   tip.dataset.side=above?'top':'bottom';
   tip.style.setProperty('--pin',clip(center-left,13,w-13)+'px');
   tip.style.left=left+'px';tip.style.top=clip(above?r.top-h-11:r.bottom+11,9,Math.max(9,innerHeight-h-9))+'px';
   el.setAttribute('aria-describedby',[prior,tip.id].filter(Boolean).join(' '));
   tip.classList.add('shown')
  },210)
 }
 root.addEventListener('pointerover',e=>{
  if(e.pointerType==='touch'||e.buttons)return;
  const el=e.target.closest(selector);
  if(anchor?.contains(e.target)&&(!el||!anchor.contains(el)))return;
  enter(el)
 },true);
 root.addEventListener('pointerout',e=>{if(anchor?.contains(e.target)&&!anchor.contains(e.relatedTarget))close()},true);
 root.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))enter(e.target.closest(selector))});
 for(const event of ['pointerdown','dragstart','focusout','scroll','resize','blur','keydown','close'])window.addEventListener(event,close,true);
 new MutationObserver(()=>{if(anchor&&(!anchor.isConnected||anchor.closest('[hidden],[inert]')))close()}).observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert']})
}
installHints();
const topBar=root.querySelector('.bar');
new ResizeObserver(()=>{
 $('toast').style.top=Math.ceil(topBar.getBoundingClientRect().bottom+10)+'px'
}).observe(topBar);

guard(init)
})();
