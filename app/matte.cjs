'use strict';
const {spawn}=require('node:child_process'),path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const models=require('./models.cjs'),pe=require('./enhance.cjs');
const script=path.join(__dirname,'matte.py'),local=path.resolve(__dirname,'../runtime/matte/python.exe');
function infer(python,gpu,file,key,cwd,report,signal){
 signal.throwIfAborted();
 const side=key==='bhr'?2048:1024;
 return new Promise((resolve,reject)=>{
  const p=spawn(python,['-I','-X','utf8','-B','-u',script,file,key,String(side),gpu?'gpu':'cpu'],{
   cwd,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe'],env:{...process.env,OMP_NUM_THREADS:'4'}
  });
  const stop=()=>p.kill('SIGKILL');
  signal.addEventListener('abort',stop,{once:true});
  let error='',pending='',backend='',empty=false;
  p.stdout.setEncoding('utf8');p.stderr.setEncoding('utf8');
  p.stderr.on('data',s=>error=(error+s).slice(-1200));
  p.stdout.on('data',chunk=>{
   const lines=(pending+chunk).split(/\r?\n/);pending=lines.pop().slice(-256);
   for(const line of lines){
    const [n,stage]=line.split('|');
    if(n==='backend')backend=stage;
    else if(n==='hint'&&stage==='empty')empty=true;
    else if(+n>=25&&+n<=95&&stage)report(+n,stage)
   }
  });
  p.on('error',e=>{error=e.message});
  p.on('close',code=>{
   signal.removeEventListener('abort',stop);
   if(signal.aborted)return reject(signal.reason);
   if(code===0&&backend)return resolve({backend:'BiRefNet v2 · '+backend,inferenceSide:side,empty});
   const missing=error.match(/ModuleNotFoundError: No module named ['"]([^'"]+)['"]/);
   if(missing)return reject(Error((gpu?'外部':'内置')+'抠图环境缺少依赖「'+missing[1]+'」。请完整解压新版的 runtime\\matte 目录，无需重新下载抠图权重。'));
   if(/out of memory|bad alloc|not enough memory|cannot allocate/i.test(error))error='可用内存或显存不足。请关闭其他推理任务，或尝试极速抠图。';
   else if(/(?:dll|winerror 126)/i.test(error)||(code>>>0)===0xc0000135)error='请完整解压程序并安装 Microsoft Visual C++ 2015–2022 x64 运行库。';
   reject(Error('抠图失败，请确认模型版本和运行环境。\n'+(error.trim().slice(-320)||'进程退出码 '+code)))
  })
 })
}
async function run(v,dirs,cwd,report,signal){
 const file=models.fileOf(models.find(v.key),dirs);
 const threshold=(v.key==='bhr'?4:v.key==='blite'?1.5:2.6)*1024**3+v.w*v.h*14;
 if(os.freemem()<threshold)throw Error('抠图需要预留约 '+(threshold/1024**3).toFixed(1)+' GiB 可用内存，请先释放内存。');
 if(v.gpu&&models.comfyDir()){
  try{
   const {python}=await pe.locate(models.comfyDir(),true);
   return await infer(python,true,file,v.key,cwd,report,signal)
  }catch(e){
   signal.throwIfAborted();
   report(26,'外部环境不可用，转至内置 CPU');
   await fs.rm(path.join(cwd,'output.png'),{force:true})
  }
 }
 return infer(local,false,file,v.key,cwd,report,signal)
}
module.exports={run};

