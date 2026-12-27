// Actual Worker signaling + SCTP/DTLS + 143 MiB synthetic disk-to-disk,
// with a deliberately dropped first answer to require the second direct path.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,open,rm,stat} from 'node:fs/promises';
import {openAsBlob,createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import WebSocket from 'ws';
import {Session,api} from '../src/transfer.mjs';
const require=createRequire(process.env.VELVET_RTC_TEST_PACKAGE||join(tmpdir(),'velvet-rtc-test','package.json'));
const {RTCPeerConnection}=require('werift');
globalThis.RTCPeerConnection=class extends RTCPeerConnection{constructor(cfg){super({...cfg,iceServers:[],iceAdditionalHostAddresses:['127.0.0.1'],iceUseIpv4:true,iceUseIpv6:false});}};
const base=process.env.VELVET_TEST_URL||'http://127.0.0.1:8787';globalThis.location=new URL(base);
const realFetch=globalThis.fetch;globalThis.fetch=(input,opts={})=>realFetch(new URL(input,base),{...opts,headers:{...opts.headers,Origin:base}});
globalThis.WebSocket=class extends WebSocket {constructor(url,protocols){super(url,protocols,{origin:base});}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=45000){const deadline=Date.now()+ms;while(Date.now()<deadline){if(fn())return;await sleep(25);}throw Error('Timed out: '+label);}
async function hash(path){const h=createHash('sha256');for await(const v of createReadStream(path))h.update(v);return h.digest('hex');}
const size=143*1024*1024,tmp=await mkdtemp(join(tmpdir(),'velvet-direct-143-')),source=join(tmp,'source.bin'),dest=join(tmp,'received.bin');
globalThis.window={showSaveFilePicker:async()=>({createWritable:async()=>{const fd=await open(dest,'w');let offset=0;return {async write(chunk){let done=0;while(done<chunk.length){const r=await fd.write(chunk,done,chunk.length-done,offset+done);if(!r.bytesWritten)throw Error('Disk stalled');done+=r.bytesWritten;}offset+=done;},async close(){await fd.sync();await fd.close();},async abort(){await fd.close().catch(()=>{});}};}})};
let a,b,as,bs;
try{
 const fd=await open(source,'w'),block=Buffer.alloc(1024*1024);for(let i=0;i<block.length;i++)block[i]=i%251;
 for(let i=0;i<143;i++){block.writeUInt32BE(i,0);await fd.writeFile(block);}await fd.close();assert.equal((await stat(source)).size,size);
 const created=await api('create',{mode:'direct'}),blob=await openAsBlob(source);
 a=new Session('sender',created,[{blob,size,kind:'file',name:'143MiB.bin'}],s=>{as=s;if(s.stage==='error')console.error('sender',s.error);});
 const original=a.onSignal.bind(a);a.directRetryDelay=4000;a.onSignal=async v=>{if(v.type==='answer'&&(v.attempt??0)===0)return;return original(v);};
 await a.connect();await until(()=>a.ws.readyState===1,'sender socket');const joined=await api('join',{code:created.code,key:created.invite});
 b=new Session('receiver',joined,[],s=>{bs=s;if(s.stage==='error')console.error('receiver',s.error);});await b.connect();
 await until(()=>as?.stage==='verify'&&bs?.stage==='verify','retry verification');assert.equal(a.attempt,1);assert.equal(b.attempt,1);assert.equal(as.verify,bs.verify);
 a.offer();await until(()=>bs?.stage==='incoming','receiver consent');const start=performance.now();await b.accept('disk');
 let last=0;while(as?.stage!=='complete'||bs?.stage!=='complete'){
  if(as?.stage==='error'||bs?.stage==='error')throw Error(as?.error||bs?.error);
  if(performance.now()-start>300000)throw Error('Large transfer deadline expired');
  if(performance.now()-last>10000){last=performance.now();console.log('Direct progress',Math.floor(100*a.bytes/size)+'%');}
  await sleep(100);
 }
 const originalHash=await hash(source),actual=await hash(dest);assert.equal(originalHash,actual);assert.equal((await stat(dest)).size,size);assert.equal(a.bytes,size);assert.equal(b.bytes,size);
 console.log(JSON.stringify({result:'PASS',mode:'direct',attempt:2,bytes:size,sha256:actual,seconds:Number(((performance.now()-start)/1000).toFixed(2))}));
}finally{a?.dispose();b?.dispose();await rm(tmp,{recursive:true,force:true});}
