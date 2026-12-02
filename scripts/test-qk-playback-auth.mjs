import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
const devHost=process.env.HGHUB_DEV_HOST;if(!devHost)throw new Error('set HGHUB_DEV_HOST');
const dir=await mkdtemp(join(tmpdir(),'hghub-qk-play-'));
const child=spawn(devHost,[dir,'--relaxed'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
let buf='';const pending=new Map();let seq=0;
child.stdout.setEncoding('utf8');child.stderr.on('data',c=>process.stderr.write(c));
const ready=new Promise((res,rej)=>{child.stdout.on('data',c=>{buf+=c;for(;;){const i=buf.indexOf('\n');if(i<0)break;const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);if(m.ready){res();continue;}const p=pending.get(m.id);if(p){pending.delete(m.id);m.ok?p.res(m.value):p.rej(m.error);}}});});
function call(action,params={}){const id=++seq;return new Promise((r,rej)=>{pending.set(id,{res:r,rej});child.stdin.write(JSON.stringify({id,action,params})+'\n');});}
try{await ready;
 await call('import',{code:await readFile('E:/ObsidianProjects/ziyun/hghub-hongguo/dist/qingkong.js','utf8'),installOnly:false});
 const list=await call('call',{id:'zhenguojian.qingkong',method:'catalog.list',args:{categoryId:'1'},requestId:'qk-list'});
 const media=list.items?.[0];
 console.log('MEDIA',JSON.stringify({id:media?.id,title:media?.title}));
 const detail=await call('call',{id:'zhenguojian.qingkong',method:'media.getDetail',args:{id:media.id},requestId:'qk-detail'});
 const ep=detail.playlists?.[0]?.episodes?.[0];
 console.log('EPISODE',JSON.stringify({id:ep?.id,eps:detail.playlists?.[0]?.episodes?.length}));
 const result=await call('call',{id:'zhenguojian.qingkong',method:'media.resolvePlayback',args:{mediaId:media.id,episodeId:ep.id,reason:'play',codecs:['h264']},requestId:'qk-play'});
 console.log('PLAYBACK',JSON.stringify(result).slice(0,900));
}catch(e){console.error('ERR',e.message);}finally{child.kill();await new Promise(r=>{if(child.exitCode!=null)r();else child.once('exit',r);});const a=resolve(dir);if(!a.startsWith(resolve(tmpdir())+sep)||!basename(a).startsWith('hghub-qk-play-'))throw new Error('unsafe');await rm(a,{recursive:true,force:true});}
