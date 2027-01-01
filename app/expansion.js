'use strict';
// One policy for the renderer and the local service. These are PixelLab safeguards,
// derived from Qwen's recommended presets, not architectural model limits.
const Expansion=(()=>{
 const grid=32,Mi=1024*1024;
 const presets={'1:1':[2048,2048],'4:3':[2400,1792],'3:4':[1792,2400],'3:2':[2528,1696],'2:3':[1696,2528],'16:9':[2752,1536],'9:16':[1536,2752]};
 const ceiling=Math.max(...Object.values(presets).map(([w,h])=>w*h)),edge=Math.max(...Object.values(presets).flat());
 const aligned=x=>Math.max(128,Math.ceil(x/grid)*grid);
 const threshold=2*Mi;
 function budget(w,h){
  const W=aligned(w),H=aligned(h),area=W*H;
  const blocked=![w,h].every(n=>Number.isSafeInteger(n)&&n>0)||Math.max(w,h,W,H)>edge||Math.max(w*h,area)>ceiling;
  return {W,H,area,blocked,warn:blocked||Math.max(w*h,area)>threshold}
 }
 function layout(p){
  return {left:p.x,right:p.dx-p.x,top:p.y,bottom:p.dy-p.y,w:p.refW,h:p.refH}
 }
 function valid(b,w,h){
  if(!b)return false;
  const {left:l,right:r,top:t,bottom:u,w:a,h:c}=b;
  return [l,r,t,u,a,c].every(x=>Number.isSafeInteger(x)&&x>=0)&&a>0&&c>0&&l+r+t+u>0&&a+l+r===w&&c+t+u===h
 }
 function reduce(p){
  const b=layout(p);
  if(!valid(b,p.w,p.h))return null;
  const scale=k=>{
   const [refW,refH,...pads]=[b.w,b.h,b.left,b.right,b.top,b.bottom].map(n=>n?Math.max(1,Math.round(n*k)):0);
   const w=refW+pads[0]+pads[1],h=refH+pads[2]+pads[3];
   return {w,h,refW,refH,pads}
  };
  // Search after rounding. Every requested side must survive, even a 1 px strip.
  let lo=0,hi=1;
  for(let i=0;i<30;i++){
   const k=(lo+hi)/2,{w,h}=scale(k);
   if(budget(w,h).warn)hi=k;else lo=k
  }
  return scale(lo)
 }
 // Qwen edit shares the preset envelope, but has no outpaint margins.
 function fitEdit({w,h}){
  if(!budget(w,h).blocked)return {w,h};
  return editTarget({w,h})
 }
 function editTarget({w,h}){
  const longest=Math.max(w,h);
  // Search integer long edges after padding to the inference grid.
  for(let n=Math.floor(Math.min(edge,Math.sqrt(ceiling/(w*h))*longest)/grid)*grid;n>0;n-=grid){
   const W=Math.max(1,Math.round(w*n/longest)),H=Math.max(1,Math.round(h*n/longest));
   if(!budget(W,H).blocked)return {w:W,h:H}
  }
  throw Error('无法计算图片编辑尺寸')
 }
 return {editTarget,fitEdit,grid,Mi,presets,threshold,edge,ceiling,budget,layout,valid,reduce}
})();
if(typeof module!=='undefined')module.exports=Expansion;
