'use strict';
const cuda=require('./cuda.cjs');
const os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process'),resident=require('./resident.cjs'),models=require('./models.cjs');
const root=path.resolve(__dirname,'..'),win=process.platform==='win32',sys=process.env.SystemRoot||'C:\\Windows';
const pct=(used,total)=>Number.isFinite(used)&&total>0?Math.max(0,Math.min(100,Math.round(used*100/total))):null;
const cpuTime=()=>os.cpus().reduce((t,{times:c})=>[t[0]+c.idle,t[1]+c.user+c.nice+c.sys+c.irq+c.idle],[0,0]);
let last=cpuTime(),cpu=0,snapshot=null,checked=0,probing=false,cacheGpu=null,gpuDate=0;
const read=(cmd,args)=>new Promise(resolve=>execFile(cmd,args,{timeout:5000,windowsHide:true,maxBuffer:128000},(err,out)=>resolve(err?'':out.trim())));
const smi=win?[path.join(sys,'System32/nvidia-smi.exe'),path.join(process.env.ProgramW6432||'C:\\Program Files','NVIDIA Corporation/NVSMI/nvidia-smi.exe')].find(p=>fs.existsSync(p)):null;
async function gpu(){
 if(!win||probing||Date.now()-gpuDate<(smi?1800:5500))return;
 probing=true;gpuDate=Date.now();let info=null;
 try{
  if(smi){
   const txt=await read(smi,['--query-gpu=name,utilization.gpu,memory.used,memory.total','--format=csv,noheader,nounits']);
   const rows=txt.split(/\r?\n/).map(l=>l.split(/,\s*/)).filter(x=>x.length===4&&Number(x[3])>0).sort((a,b)=>+b[3]-a[3]);
   if(rows.length){const [name,util,used,total]=rows[0];info={name,load:Number.isFinite(+util)?+util:null,used:Number.isFinite(+used)?+used*1048576:null,total:+total*1048576}}
  }
  if(!info){
   const script="$ErrorActionPreference='Stop';$eng=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine;$ad=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory | Sort-Object DedicatedUsage -Descending | Select-Object -First 1;if(!$ad){exit};$metric=($eng|Where-Object {$_.Name.Contains($ad.Name)} |Group-Object {$_.Name -replace '^pid_[0-9]+_',''} |ForEach-Object {($_.Group|Measure-Object UtilizationPercentage -Sum).Sum} |Measure-Object -Maximum).Maximum;$obj=@{load=$metric;used=[long]$ad.DedicatedUsage};$obj|ConvertTo-Json -Compress";
   const raw=await read(path.join(sys,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',script]);
   if(raw){const v=JSON.parse(raw);info={name:'Windows GPU',used:v.used,total:null,load:v.load==null?null:Math.min(100,Math.round(v.load))}}
  }
 }catch{}finally{cacheGpu=info;probing=false}
}
async function stats(){
 void gpu();
 if(!snapshot||Date.now()-checked>800){
  const now=cpuTime(),dt=now[1]-last[1];if(dt>0)cpu=pct(dt-now[0]+last[0],dt);last=now;
  const total=os.totalmem(),free=os.freemem(),s=await fs.promises.statfs(root).catch(()=>null);
  const disk=s?{total:s.bsize*s.blocks,used:s.bsize*(s.blocks-s.bfree),free:s.bsize*s.bavail,load:pct(s.blocks-s.bfree,s.blocks),drive:path.parse(root).root}:null;
  snapshot={cpu,ram:{total,free,used:total-free,load:pct(total-free,total)},disk};checked=Date.now()
 }
 return {...snapshot,cuda:cuda.status(),gpu:cacheGpu,session:resident.status(),perf:models.pref()}
}
module.exports={stats,pct};

