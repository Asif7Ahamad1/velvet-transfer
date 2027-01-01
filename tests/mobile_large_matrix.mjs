// Local protocol stress test: real filesystem, simulated bounded peer transport,
// simulated OPFS quota, no physical phone, WebRTC network or cloud traffic.
import assert from 'node:assert/strict';
import {Session} from '../src/transfer.mjs';
import {mkdtemp,open,unlink,rm,stat} from 'node:fs/promises';
import {openAsBlob} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const MiB=1024**2, size=Number(process.env.VELVET_FILE_MIB||512)*MiB,count=4,quota=size+16*MiB;
const tmp=await mkdtemp(join(tmpdir(),'velvet-mobile-'));
const pattern=Uint8Array.from({length:32*1024},(_,i)=>i%251);
const files=new Map();let peak=0,used=0,writes=0,maxPending=0;
const dir={async getFileHandle(name,{create=false}={}){
 if(!files.has(name)){if(!create)throw new DOMException('missing','NotFoundError');files.set(name,0);}
 const path=join(tmp,name);
 return {async createWritable(){const fd=await open(path,'wx');let offset=0;return {async write(data){let pos=0;while(pos<data.length){const {bytesWritten}=await fd.write(data,pos,data.length-pos,offset+pos);assert.ok(bytesWritten);pos+=bytesWritten;}offset+=data.length;used+=data.length;files.set(name,offset);peak=Math.max(peak,used);writes++;assert.ok(used<=quota,'exceeded quota');},async close(){await fd.sync();await fd.close();},async abort(){await fd.close().catch(()=>{});}};},async getFile(){return openAsBlob(path);}};
},async removeEntry(name){await unlink(join(tmp,name)).catch(e=>{if(e.code!=='ENOENT')throw e;});used-=files.get(name)||0;files.delete(name);}};
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{storage:{estimate:async()=>({quota,usage:used}),getDirectory:async()=>({getDirectoryHandle:async()=>dir})}}});
const expected=createHash('sha256');for(let i=0;i<size;i+=pattern.length)expected.update(pattern.subarray(0,Math.min(pattern.length,size-i)));const digest=expected.digest('hex');
const items=Array.from({length:count},(_,i)=>({name:'media-'+i+'.bin',size,kind:'file',blob:{slice(start,end){return {arrayBuffer:async()=>{const out=new Uint8Array(Math.min(end,size)-start);for(let i=0;i<out.length;i+=pattern.length)out.set(pattern.subarray(0,Math.min(pattern.length,out.length-i)),i);return out.buffer;}};}}}));
let a,b;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try{
 a=new Session('sender',{code:'ABC234',token:'x'},items,()=>{});b=new Session('receiver',{code:'ABC234',token:'y'},[],()=>{});
 const ch=peer=>({readyState:'open',bufferedAmount:0,send(value){const n=typeof value==='string'?value.length:value.byteLength;peer.pending+=n;maxPending=Math.max(maxPending,peer.pending);assert.ok(peer.pending<=3*MiB,'receive queue over 3 MiB');peer.chain=peer.chain.then(()=>peer.onData(value)).catch(e=>peer.fail(e.message)).finally(()=>{peer.pending-=n;});},close(){this.readyState='closed';}});
 a.channel=ch(b);b.channel=ch(a);a.stage=b.stage='verify';
 const until=async fn=>{const start=Date.now();while(!fn()){if(a.stage==='error'||b.stage==='error')throw Error('Session error');if(Date.now()-start>300000)throw Error('Timed out');await sleep(10);}};
 a.offer();await until(()=>b.stage==='incoming');const t=performance.now();await b.accept('rolling');
 for(let i=0;i<count;i++){await until(()=>b.awaitingSave&&b.results.length===i+1);const r=b.results[i],h=createHash('sha256');for await(const chunk of r.blob.stream())h.update(chunk);assert.equal(h.digest('hex'),digest);assert.equal(r.blob.size,size);console.log('Verified file '+(i+1)+'/'+count+' '+size+' bytes');await b.confirmSaved();assert.equal(used,0);}
 await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(b.bytes,size*count);
 console.log(JSON.stringify({test:'simulated peer transport, real disk, per-file quota',bytes:b.bytes,quota,peakStagingBytes:peak,maxPendingBytes:maxPending,diskWrites:writes,elapsedSeconds:(performance.now()-t)/1000,sha256:digest,result:'PASS'}));
}finally{a?.dispose();b?.dispose();await rm(tmp,{recursive:true,force:true});}
