'use strict';
// The same allowlist drives both pickers and the resident DGL worker.
const Sampling=(()=>{
 const methods={'Euler':'euler','Heun':'heun','ER SDE':'er_sde','RES Multistep':'res_multistep','RES 2S':'res_2s'};
 const schedules={manual:'ManualSigmas · 8 步',simple:'Simple',beta:'Beta',discrete:'Discrete',flux:'动态偏移 · Flow'};
 const profile=(source,sampler,scheduler,steps,cfg,note)=>({source,sampler,scheduler,steps,cfg,note});
 const official=(...a)=>profile('官方工作流',...a),community=(...a)=>profile('社区参考',...a),local=(...a)=>profile('引擎示例',...a);
 const profiles={
  kt:[official('Euler','simple',8,1,'Krea 2 Turbo 的 8 步模板，推荐 CFG 1。'),
   community('Euler','beta',8,1,'Krea 2 社区 2M 画幅对照。'),
   community('Heun','simple',8,1,'每步计算更多，适合对照结构和细节。'),
   community('ER SDE','beta',8,1,'适合与 Euler 同种子对照。'),
   local('Euler','discrete',8,1,'本地引擎原始示例。')],
  qt:[official('Euler','manual',8,1,'Qwen Turbo 专用 8 步噪声序列，推荐 CFG 1。'),
   community('RES Multistep','manual',8,1,'保留原始序列，适合 1M 试稿。高分辨率纹理可能变重。'),
   community('Euler','simple',8,1,'早期社区编辑方案，和官方噪声序列不同。')],
  q:[official('Euler','simple',25,1,'Qwen 2.1 标准版的 ComfyUI 模板。'),
   community('Euler','beta',40,1,'社区较多步数的对照方案。'),
   community('ER SDE','beta',40,3,'社区细节对照，过度锐化时可下调 CFG。'),
   community('RES 2S','beta',13,2,'社区双阶段采样，每步计算量较大。'),
   local('Euler','flux',20,6,'沿用本地引擎的动态时间偏移。')],
 };
 const labels=k=>[...new Set(profiles[k].map(p=>p.sampler))];
 const grids=k=>[...new Set(profiles[k].map(p=>p.scheduler))];
 const validate=v=>{
  if(!Object.hasOwn(profiles,v.key))throw Error('此模型缺少采样配置');
  const d=profiles[v.key][0],sampler=v.sampler??d.sampler,scheduler=v.scheduler??d.scheduler;
  if(!labels(v.key).includes(sampler)||!grids(v.key).includes(scheduler))throw Error('请重新选择该模型支持的采样器和调度器');
  if(v.key==='qt'&&scheduler==='manual'&&v.steps!==8)throw Error('固定序列仅有 8 步，请使用 Simple 自定义步数');

  return {method:methods[sampler],scheduler}
 };
 return {limits:{q:10,qt:10},profiles,methods,schedules,validate,labels,grids}
})();
if(typeof module!=='undefined')module.exports=Sampling;

