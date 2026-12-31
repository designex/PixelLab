'use strict';
const device={
 begin(){this.job={id:crypto.randomUUID(),ctrl:new AbortController()}},
 check(){this.job?.ctrl.signal.throwIfAborted()},
 stop(){
  const j=this.job;if(!j||j.stopping)return;
  j.ctrl.abort();
  j.stopping=this.call('interrupt',{job:j.id}).catch(()=>this.call('interrupt',{job:j.id})).catch(()=>null)
 },
 async call(action,data={}){
  const task=(action==='infer'||action==='collect')&&this.job;
  const headers={'X-PixelLab':'local'};
  if(task)headers['X-PixelLab-Job']=task.id;
  const result=await fetch('api/'+action,{method:'POST',headers,signal:task?task.ctrl.signal:undefined,body:data instanceof Blob?data:JSON.stringify(data)});
  if(result.ok&&action==='collect'&&result.headers.get('Content-Type')==='image/png'){this.lastRun=JSON.parse(decodeURIComponent(result.headers.get('X-PixelLab-Run')||'%7B%7D'));return result.blob()}
  const json=await result.json();if(!result.ok||json.error)throw Object.assign(Error(json.error||'本地服务未响应'),{missing:json.missing});return json
 },
 catalog:()=>fetch('catalog.json').then(res=>res.json()),
 packet(meta,blob){return new Blob([JSON.stringify(meta),new Uint8Array([10]),...(Array.isArray(blob)?blob:blob?[blob]:[])])},
 save(meta,blob){return this.call('save',this.packet(meta,blob))},
 async infer(params,img){
  this.check();
  const {id}=await this.call('infer',this.packet({...params,inputs:Array.isArray(img)?img.map(f=>f.size):undefined},img));
  if(!id)throw Error('未能启动本地推理任务');
  this.enhanced='';
  for(;;){
   await new Promise(resolve=>setTimeout(resolve,480));
   this.check();
   const data=await this.call('collect',{id});
   if(data instanceof Blob)return data;
   if(data.enhanced)this.enhanced=data.enhanced;
   if(!data.pending)throw Error('本地引擎未返回结果')
  }
 }
};
setInterval(()=>device.call('ping').catch(()=>{}),22000);

