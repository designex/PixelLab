'use strict';
// One parameter schema for the browser, the loopback service and the DGL builder.
const Krea=(()=>{
 const defaults=()=>({rng:'cpu',flow:'native',shift:1.15,balance:false,amount:25,gain:1,second:false,steps:5,denoise:0.12,method:'Euler',schedule:'beta'});
 const range=(n,l,h)=>Number.isFinite(n)&&n>=l&&n<=h;
 function issue(k){
  if(!k||typeof k!=='object'||!['native','aura'].includes(k.flow)||typeof k.balance!=='boolean'||typeof k.second!=='boolean')return '请重置 Krea 采样设置';
  if(!['cpu','cuda'].includes(k.rng))return '请重新选择初始噪声';
  if(k.flow==='native'?!range(k.shift,0,3):!range(k.shift,0.1,10))return k.flow==='native'?'Krea Shift 范围 0～3':'AuraFlow Shift 范围 0.1～10';
  if(k.balance&&(!range(k.amount,0,100)||!range(k.gain,0.1,5)))return '重平衡强度 0～100%，总倍率 0.1～5';
  if(k.second){
   if(!Number.isInteger(k.steps)||!range(k.steps,1,20))return '二次采样步数须为 1～20 的整数';
   if(!range(k.denoise,.05,1))return '二次采样降噪范围 0.05～1';
   if(!['Euler','Heun'].includes(k.method)||!['simple','beta'].includes(k.schedule))return '请选择有效的二次采样方案'
  }
  return ''
 }
 function validate(v){
  const k=v.krea??defaults();
  if(v.krea!=null&&(v.key!=='kt'||v.mode!=='gen'))throw Error('Krea 高级设置仅适用于 Turbo 文生图');
  const error=issue(k);if(error)throw Error(error);
  if(k.flow==='aura'&&v.scheduler==='discrete')throw Error('AuraFlow 请使用 Simple 或 Beta 调度器');
  return k
 }
 // Beta(.6,.6) CDF on [0,.5]. Use symmetry to avoid a singularity at 1.
 function betaPart(x){
  let t=1,sum=1/.6;
  for(let i=1;i<=48;i++){t*=x*(i-.6)/i;sum+=t/(i+.6)}
  return x**.6*sum
 }
 const betaNorm=2*betaPart(.5);
 function quantile(p){
  if(p===0||p===1||p===.5)return p;
  if(p>.5)return 1-quantile(1-p);
  let lo=0,hi=.5;
  for(let i=0;i<40;i++){const x=(lo+hi)/2;if(betaPart(x)<betaNorm*p)lo=x;else hi=x}
  return (lo+hi)/2
 }
 const rint=x=>x%1===.5?2*Math.round(x/2):Math.round(x);
 // Krea's native shift is logarithmic. AuraFlow's shift is a linear ratio.
 // Reproduce the ComfyUI Simple and Beta table lookups, including the terminal 0.
 function sigmas(k,schedule,steps,denoise=1){
  const n=Math.max(steps,Math.floor(steps/denoise)),aura=k.flow==='aura';
  const N=aura?1000:10000,A=aura?k.shift:Math.exp(k.shift),values=[];
  for(let i=0;i<n;i++){
   const j=schedule==='beta'?1+rint(quantile(1-i*(1/n))*(N-1)):N-Math.floor(i*(N/n));
   const t=j/N,x=A*t/(1+(A-1)*t);
   if(x!==values.at(-1))values.push(x)
  }
  if(values.length<steps)throw Error('降噪幅度过小，请提高降噪幅度');
  return values.slice(-steps).concat(0)
 }
 function table(k,sched,steps,denoise=1){
  return 'tensor::vector(['+sigmas(k,sched,steps,denoise).map(n=>n.toFixed(10)).join(',')+'])'
 }
 // Qwen3-VL 4B returns 12 consecutive 2560-channel blocks per token.
 // Reweight only the positive prompt. The unmodified path never copies features.
 function rebalance(k){
  const parts=[],weights=[1,2.5,5,1.1,4,1],edges=[0,7,8,9,10,11,12];
  for(let i=0;i<weights.length;i++){
   const gain=k.gain*(1+(weights[i]-1)*k.amount/100);
   parts.push('tensor::mul(raw_cond.crossattn['+edges[i]*2560+':'+edges[i+1]*2560+'], '+gain.toFixed(8)+')')
  }
  return 'condition = {crossattn = tensor::concat(['+parts.join(', ')+'], axis = 0)}'
 }
 function build(source,v){
  const k=validate(v),scheduler=v.scheduler||'simple';
  function swap(line,replacement){
   if(!source.includes(line))throw Error('Krea 采样模板不兼容，请检查软件版本');
   source=source.replace(line,replacement)
  }
  if(k.rng==='cpu')swap('rng_type = "cuda"','rng_type = "cpu"');
  if(k.balance){
   const expr='encode_prompt(text, prompt, width = width, height = height)';
   swap('condition = '+expr,'raw_cond = '+expr+'\n    '+rebalance(k))
  }
  const old='make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)';
  swap(old,scheduler==='discrete'?old.slice(0,-1)+', flow_shift = '+Math.max(.000001,k.shift).toFixed(8)+')':table(k,scheduler,v.steps));
  if(k.second){
   // Same DiT, latent, conditioning and resolution. Only one VAE decode.
   const first='latent = sample(start, sigmas, predict = predict, method = method, rng = rng)';
   const pieces=['first_'+first,
    'refine_sigmas = '+table(k,k.schedule,k.steps,k.denoise),
    'refine_rng = make_rng(rng_type, seed = '+((v.seed+1)>>>0)+')',
    'refine_start = add_noise(predict, first_latent, tensor::randn_like(first_latent, rng = refine_rng), sigma = refine_sigmas[0])',
    'latent = sample(refine_start, refine_sigmas, predict = predict, method = "'+(k.method==='Euler'?'euler':'heun')+'", rng = refine_rng)'];
   swap(first,pieces.join('\n    '))
  }
  return source
 }
 function describe(k,seed){
  return {'初始噪声':k.rng==='cpu'?'MT19937':'Philox','时间偏移':(k.flow==='aura'?'AuraFlow':'Krea 原生')+' · '+k.shift,'条件重平衡':k.balance?k.amount+'% · ×'+k.gain:'关闭','二次采样':k.second?k.method+' + '+(k.schedule==='beta'?'Beta':'Simple')+' · '+k.steps+' 步 · 降噪 '+k.denoise+' · 种子 '+((seed+1)>>>0):'关闭'}
 }
 return {defaults,issue,validate,sigmas,build,rebalance,describe}
})();
if(typeof module!=='undefined')module.exports=Krea;
