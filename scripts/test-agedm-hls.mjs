import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
const devHost=process.env.HGHUB_DEV_HOST;if(!devHost)throw new Error('set HGHUB_DEV_HOST');
const dir=await mkdtemp(join(tmpdir(),'hghub-age-hls-'));
const child=spawn(devHost,[dir,'--relaxed'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
let buf='';const pending=new Map();let seq=0;
child.stdout.setEncoding('utf8');child.stderr.on('data',c=>process.stderr.write(c));
const ready=new Promise((res,rej)=>{child.stdout.on('data',c=>{buf+=c;for(;;){const i=buf.indexOf('\n');if(i<0)break;const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);if(m.ready){res();continue;}const p=pending.get(m.id);if(p){pending.delete(m.id);m.ok?p.res(m.value):p.rej(m.error);}}});});
function call(action,params={}){const id=++seq;return new Promise((r,rej)=>{pending.set(id,{res:r,rej});child.stdin.write(JSON.stringify({id,action,params})+'\n');});}
try{await ready;
 await call('import',{code:await readFile('E:/ObsidianProjects/ziyun/hghub-hongguo/dist/agedm.js','utf8'),installOnly:false});
 const result=await call('call',{id:'zhenguojian.agedm',method:'media.resolvePlayback',args:{mediaId:'agedm:20260305',episodeId:'agedm:20260305:xigua:1',reason:'play',codecs:['h264']},requestId:'hls'});
 console.log(JSON.stringify({format:result.streams?.[0]?.format,url:result.streams?.[0]?.url,serverId:result.streams?.[0]?.serverId,note:result.note},null,2));
}catch(e){console.error('ERR',e.message);}finally{child.kill();await new Promise(r=>{if(child.exitCode!=null)r();else child.once('exit',r);});const a=resolve(dir);if(!a.startsWith(resolve(tmpdir())+sep)||!basename(a).startsWith('hghub-age-hls-'))throw new Error('unsafe');await rm(a,{recursive:true,force:true});}
