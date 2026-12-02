import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep, basename } from 'node:path';
const devHost=process.env.HGHUB_DEV_HOST;
if(!devHost) throw new Error('HGHUB_DEV_HOST required');
const root=resolve('.');
const manifest=JSON.parse(await readFile(join(root,'dist/manifest.json'),'utf8'));
const byId=new Map(manifest.plugins.map(p=>[p.id,p.url]));
const dir=await mkdtemp(join(tmpdir(),'dsh-index-'));
const child=spawn(devHost,[dir],{stdio:['pipe','pipe','pipe'],windowsHide:true});
let buf='';const pending=new Map();let seq=0;
child.stdout.on('data',c=>{buf+=c.toString();for(;;){const i=buf.indexOf('\n');if(i<0)break;const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);if(m.ready)continue;const p=pending.get(m.id);if(p){pending.delete(m.id);m.ok?p.res(m.value):p.rej(m.error);}}});
child.stderr.on('data',c=>process.stderr.write(c));
await new Promise((res,rej)=>{const t=setTimeout(()=>rej(new Error('dev_host timeout')),30000);const on=c=>{if(c.toString().includes('ready')){clearTimeout(t);child.stdout.off('data',on);res();}};child.stdout.on('data',on);});
const call=(action,params={})=>new Promise((res,rej)=>{const id=++seq;pending.set(id,{res,rej});child.stdin.write(JSON.stringify({id,action,params})+'\n');});
try{
  for(const entry of manifest.plugins){
    const code=await readFile(join(root,'dist',entry.url),'utf8');
    await call('import',{code,installOnly:true});
  }
  const list=await call('list');
  const entries=list.map(info=>{
    const file=byId.get(info.meta.id);
    if(!file) throw new Error('missing dist file for '+info.meta.id);
    const rel='Android/data/com.hghub.player/files/hghub-hongguo/'+file;
    const location='content://com.android.externalstorage.documents/document/primary%3A'+encodeURIComponent(rel);
    return {meta:info.meta,enabled:true,source:location,origin:{kind:'file',location},usable:true,settings:{},endpoint:null};
  });
  await writeFile(join(root,'.out/device-index.json'),JSON.stringify(entries,null,2));
  console.log('generated',entries.length,'entries');
  console.log(entries.map(e=>e.meta.id+' '+e.meta.version).join('\n'));
} finally {
  child.kill();
  await new Promise(r=>{if(child.exitCode!=null)r();else child.once('exit',r);});
  const abs=resolve(dir);
  if(!abs.startsWith(resolve(tmpdir())+sep)||!basename(abs).startsWith('dsh-index-')) throw new Error('refusing cleanup');
  await rm(abs,{recursive:true,force:true});
}
