import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';

const devHost = process.env.HGHUB_DEV_HOST;
const fixture = process.env.HGHUB_CENC_FIXTURE;
const expected = process.env.HGHUB_CENC_EXPECTED;
const key = (process.env.HGHUB_CENC_KEY || '').trim();
if (!devHost || !fixture || !expected || !/^[0-9a-fA-F]{32}$/.test(key)) throw new Error('Set HGHUB_DEV_HOST, HGHUB_CENC_FIXTURE, HGHUB_CENC_EXPECTED and HGHUB_CENC_KEY');
const encrypted = await readFile(fixture);
const expectedBytes = await readFile(expected);
const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'video/mp4');
  response.setHeader('Accept-Ranges', 'bytes');
  response.end(encrypted);
});
await new Promise(resolveReady => server.listen(0, '127.0.0.1', resolveReady));
const base = 'http://127.0.0.1:' + server.address().port;

class Rpc {
  constructor(child) { this.child=child; this.pending=new Map(); this.sequence=0; this.buffer=''; this.ready=new Promise((res,rej)=>{this.readyResolve=res;this.readyReject=rej;}); child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8'); child.stdout.on('data',c=>this.onData(c)); child.stderr.on('data',c=>process.stderr.write(c)); child.on('error',this.readyReject); child.on('exit',code=>{for(const item of this.pending.values())item.reject(new Error('dev_host exited '+code));}); }
  onData(chunk){this.buffer+=chunk;for(;;){const i=this.buffer.indexOf('\n');if(i<0)return;const line=this.buffer.slice(0,i).trim();this.buffer=this.buffer.slice(i+1);if(!line)continue;const m=JSON.parse(line);if(m.ready){this.readyResolve();continue;}const item=this.pending.get(m.id);if(!item)continue;this.pending.delete(m.id);if(m.ok)item.resolve(m.value);else item.reject(new Error(JSON.stringify(m.error)));}}
  call(action,params={}){const id=++this.sequence;return new Promise((res,rej)=>{this.pending.set(id,{resolve:res,reject:rej});this.child.stdin.write(JSON.stringify({id,action,params})+'\n');});}
}
const dataDir=await mkdtemp(join(tmpdir(),'hghub-cenc-host-'));
const child=spawn(devHost,[dataDir,'--relaxed'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
const rpc=new Rpc(child);
try {
  await rpc.ready;
  await rpc.call('host.media.configure',{codecs:['h264','hevc'],formats:['progressive']});
  const code = `export const meta={id:'fixture.cenc',name:'CENC fixture',version:'1.0.0',protocol:1,allowInsecureHttp:true,requires:[{type:'feature',name:'cenc'}]};export default ()=>({media:{getDetail(){return {id:'one',title:'CENC fixture',playlists:[{id:'main',episodes:[{id:'ep',index:1}]}]};},resolvePlayback(){return {streams:[{url:'${base}/encrypted.mp4',format:'progressive',decryption:{scheme:'cenc',key:'${key}'}}]};}}});`;
  await rpc.call('import',{code,installOnly:false});
  const prepared=await rpc.call('media.prepare',{id:'fixture.cenc',args:{mediaId:'one',episodeId:'ep',reason:'play',codecs:['h264','hevc']},requestId:'cenc-prepare'});
  const partial=await fetch(prepared.url,{headers:{Range:'bytes=0-1023'}});
  assert.equal(partial.status,206);
  assert.equal((await partial.arrayBuffer()).byteLength,1024);
  const full=await fetch(prepared.url);
  assert.equal(full.status,200);
  const actual=Buffer.from(await full.arrayBuffer());
  assert.equal(actual.length,expectedBytes.length);
  assert.equal(createHash('sha256').update(actual).digest('hex'),createHash('sha256').update(expectedBytes).digest('hex'));
  console.log('CENC host proxy integration passed');
} finally {
  child.kill();
  await new Promise(res=>{if(child.exitCode!=null)res();else child.once('exit',res);});
  await new Promise(res=>server.close(res));
  const absolute=resolve(dataDir);
  if(!absolute.startsWith(resolve(tmpdir())+sep)||!basename(absolute).startsWith('hghub-cenc-host-'))throw new Error('Refusing cleanup outside generated fixture directory');
  await rm(absolute,{recursive:true,force:true});
}
