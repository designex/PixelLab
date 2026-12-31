const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
module.exports=async function retire(){
 const root=path.dirname(__dirname),bin=path.join(root,'runtime/matte/python.exe');
 if(!fs.existsSync(bin)||!['app/graphs/kr.dgl','app/paint.cjs','app/paintlib/support.zip','app/graphs/z.dgl','app/graphs/m.dgl','app/graphs/mb.dgl','runtime/paint/cu128/ready','runtime/paint/lib19/ready','runtime/paint/cuda280.whl'].some(p=>fs.existsSync(path.join(root,p))))return;
 const proc=spawn(bin,['-I','-B',path.join(__dirname,'retire.py')],{windowsHide:true,cwd:root,stdio:'ignore'});
 proc.on('error',e=>console.warn(e.message));proc.unref()
}
