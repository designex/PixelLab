'use strict';
// A short lived local process handles PE before the diffusion worker starts.
const fs=require('node:fs/promises'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const binary=path.resolve(__dirname,'../runtime/pe/llama-server.exe');
const http=require('node:http');
// Use a direct loopback socket even when the model downloader uses a system proxy.
function local(port,route,headers,body){
 return new Promise((ok,no)=>{
  const req=http.request({host:'127.0.0.1',port,path:route,method:body?'POST':'GET',headers,
    agent:false,createConnection:()=>net.createConnection({host:'127.0.0.1',port}),signal:AbortSignal.timeout(body?taskTimer:2000)},ok);
  req.on('error',no);req.end(body)
 })
}
async function readBody(response){
 let s='';response.setEncoding('utf8');for await(const block of response){s+=block;if(s.length>2000000)throw Error('本地增强服务返回值异常')}
 return s
}
const files=async paths=>{const s=await Promise.all(paths.map(p=>fs.stat(p).catch(()=>null)));return s.every(a=>a?.isFile())};
async function locate(root,matte=false){
 if(root)for(const code of [root,path.join(root,'ComfyUI')]){
  if(!await files([path.join(code,'comfy','sd.py'),...matte?[]:[path.join(code,'comfy_extras','nodes_textgen.py')]]))continue;
  for(const parent of [root,code,path.dirname(code)])for(const exe of ['python_embeded/python.exe','python_embedded/python.exe','python/python.exe','venv/Scripts/python.exe','.venv/Scripts/python.exe']){
   const python=path.join(parent,exe);
   if(await files([python]))return {python,code}
  }
 }
 if(matte)throw Error('请选择带 Python 的 ComfyUI 整合包根目录。也可直接使用内置 CPU 环境。');
 throw Error('此 Safetensors PE 需要带 Python 的新版 ComfyUI。请在模型管理里指定整合包根目录，或切换为内置引擎使用的 GGUF。')
}
function fields(mode){
 const edit=mode==='edit';return {id:edit?'pei':'pet',system:edit?'phi':'pht',edit}
}
function needs(mode,file){
 const {id,system,edit}=fields(mode);return [id,system,...(edit&&/\.gguf$/i.test(file)?['pev']:[])]
}
// Only a final, explicitly named field may enter the diffusion prompt.
// Never forward reasoning, an unparsed reply, or an error from the server.
const peOutput=message=>Object.assign(Error(message),{code:'PE_OUTPUT'});
function parse(raw){
 let t=String(raw||'').trim();
 if(/<think(?:ing)?>/i.test(t)&&!/<\/think(?:ing)?>/i.test(t))t='';
 t=t.split(/<\/think(?:ing)?>/i).at(-1).trim();
 const read=(value,depth=0)=>{
  if(depth>4||!value)return '';
  if(typeof value==='string'){
   try{return read(JSON.parse(value),depth+1)}catch{return ''}
  }
  if(typeof value!=='object')return '';
  if(Array.isArray(value))return value.length===1?read(value[0],depth+1):'';
  const v=value.rewritten_prompt;
  if(typeof v==='string'&&v.trim()&&!v.includes('\0')&&Buffer.byteLength(v)<58000&&!/<\/?(?:think|thinking)>/i.test(v))return v.trim();
  for(const k of ['output','answer','result','data','response']){
   const s=read(value[k],depth+1);if(s)return s
  }
  return ''
 };
 const direct=read(t);if(direct)return direct;
 let start=-1,depth=0,inside=false,slash=false;
 for(let j=0;j<t.length;j++){
  const c=t[j];
  if(!depth&&c!=='{')continue;
  if(slash){slash=false;continue}
  if(inside&&c==='\\'){slash=true;continue}
  if(c==='"'){inside=!inside;continue}
  if(inside)continue;
  if(c==='{'){if(!depth)start=j;depth++}
  if(c==='}'&&!--depth){
   const json=t.slice(start,j+1),v=read(json)||read(json.replace(/,\s*}$/,'}'));
   if(v)return v
  }
 }
 throw peOutput('PE 没有返回有效的 rewritten_prompt。请核对增强模型和对应系统指令，或关闭增强后再试。')
}
async function streamPrompt(res,report){
 let buf='',raw='',count=0;
 const dec=new TextDecoder();
 const line=s=>{
  s=s.trim();if(!s.startsWith('data:'))return;
  const part=s.slice(5).trim();if(!part||part==='[DONE]')return;
  let obj;try{obj=JSON.parse(part)}catch{throw peOutput('增强模型返回了不完整的数据。')}
  if(obj.error)throw Error('增强模型未能完成请求，请核对权重或减少参考图。');
  const choice=obj.choices?.[0];
  if(choice?.finish_reason==='content_filter')throw Error('增强模型拒绝了本次请求。');
  const content=choice?.delta?.content??choice?.message?.content;
  if(typeof content==='string')raw+=content;
  else if(Array.isArray(content))for(const item of content)if(item?.type==='text')raw+=item.text||'';
  if(raw.length>250000)throw peOutput('增强模型输出超出长度限制。');
  if(++count%48===0)report(27+Math.min(9,count/180),'PE 增强提示词 · 已生成 '+count+' 段')
 };
 for await(const chunk of res){
  const lines=(buf+dec.decode(chunk,{stream:true})).split('\n');buf=lines.pop();
  if(buf.length>1000000)throw peOutput('增强模型输出超出长度限制。');
  for(const s of lines)line(s)
 }
 line(buf+dec.decode());
 return parse(raw)
}

const taskTimer=1800000;
async function withProcess(exe,args,cwd,run,signal){
 signal?.throwIfAborted();
 const proc=spawn(exe,args,{windowsHide:true,cwd,shell:false,stdio:['ignore','pipe','pipe'],env:{...process.env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',NO_PROXY:'127.0.0.1,localhost'}});
 let last='',ended=false,failed;
 for(const s of [proc.stderr,proc.stdout]){s.setEncoding('utf8');s.on('data',b=>{last=(last+b).slice(-1300)})}
 const exit=new Promise(ok=>{
  proc.once('error',e=>{failed=e.message;ended=true;ok(-1)});
  proc.once('close',c=>{ended=true;ok(c)})
 });
 const timer=setTimeout(()=>{failed='超过 30 分钟，任务已停止';proc.kill()},taskTimer);
 const check=()=>{if(ended)throw Error('提示词增强进程已退出。'+(failed||last.trim().slice(-300)||'请检查内存、显卡驱动与模型格式。'))};
 const kill=()=>{if(!ended)proc.kill('SIGKILL')};
 signal?.addEventListener('abort',kill,{once:true});
 try{return await run(check,exit)}finally{signal?.removeEventListener('abort',kill);clearTimeout(timer);if(!ended)proc.kill();await exit}
}
function reservePort(){
 return new Promise((ok,no)=>{const server=net.createServer();server.once('error',no);server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>ok(port))})})
}
async function llama(job,cwd,report,signal){
 const port=await reservePort(),token=crypto.randomBytes(24).toString('hex');
 const args=['-m',job.file,'--alias','pixel-pe','--host','127.0.0.1','--port',String(port),'--api-key',token,'--offline','--no-ui','--no-warmup','-np','1','-c','16384','--reasoning','on','--gpu-layers','auto','--jinja'];
 if(job.images.length)args.push('--mmproj',job.mmproj,'--image-max-tokens','768');
 const headers={'Content-Type':'application/json',Authorization:'Bearer '+token};
 return withProcess(binary,args,path.dirname(binary),async check=>{
  const max=Date.now()+480000;
  for(;;){
   check();if(Date.now()>max)throw Error('PE 模型载入超时，请检查可用内存以及 PE 的 GGUF 和视觉投影。');
   const h=await local(port,'/v1/models',headers).catch(()=>null);
   if(h){
    const body=await readBody(h);
    if(h.statusCode===200&&JSON.parse(body).data?.some(x=>x.id==='pixel-pe'))break
   }
   await delay(360)
  }
  report(27,'PE 正在增强提示词');
  const content=[];
  for(const f of job.images)content.push({type:'image_url',image_url:{url:'data:image/png;base64,'+await fs.readFile(f,'base64')}});
  content.push({type:'text',text:job.prompt});
  const params={model:'pixel-pe',messages:[{role:'system',content:job.system},{role:'user',content}],temperature:1,top_p:.95,top_k:20,min_p:0,presence_penalty:job.penalty,seed:job.seed,max_tokens:4096,stream:true,chat_template_kwargs:{enable_thinking:true}};
  const body=JSON.stringify(params);
  const res=await local(port,'/v1/chat/completions',{...headers,'Content-Length':Buffer.byteLength(body)},body);
  if(res.statusCode!==200)throw Error('增强模型请求未完成。请核对视觉投影和参考图数量。'+(await readBody(res)).slice(0,240));
  return streamPrompt(res,report)

 },signal)
}
async function enhance(v,dirs,cwd,report,signal){
 const models=require('./models.cjs'),ref=k=>models.fileOf(models.find(k),dirs),p=fields(v.mode);
 const job={file:ref(p.id),system:await fs.readFile(ref(p.system),'utf8'),seed:v.seed,penalty:p.edit?0:1.5,prompt:v.prompt,
  images:(v.inputs||[]).map((_,i)=>path.join(cwd,i?'ref'+i+'.png':'input.png')),mmproj:p.edit?ref('pev'):''};
 report(23,'正在加载 '+(p.edit?'I2I':'T2I')+' 提示词增强模型');
 let prompt;
 if(/\.gguf$/i.test(job.file))prompt=await llama(job,cwd,report,signal);
 else{
  const {python,code}=await locate(models.comfyDir()),input=path.join(cwd,'rewrite.json'),output=path.join(cwd,'answer.txt');
  await fs.writeFile(input,JSON.stringify({...job,code,output}));
  prompt=await withProcess(python,['-s','-u',path.join(__dirname,'pe_comfy.py'),input],code,async(check,exit)=>{
   report(25,'正在通过本地 ComfyUI 增强提示词');
   if(await exit!==0)check();
   return parse(await fs.readFile(output,'utf8'))
  },signal)
 }
 if(p.edit)for(const m of prompt.matchAll(/<image(\d+)>/gi))if(+m[1]<1||+m[1]>job.images.length)throw peOutput('增强提示词引用了不存在的图片。请重试或关闭增强。');
 return {prompt,file:path.basename(job.file)}
}
module.exports={needs,locate,enhance,parse,llama,streamPrompt};

