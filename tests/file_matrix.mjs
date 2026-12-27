import assert from 'node:assert/strict';
import {openAsBlob,createReadStream,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
const fixtureDir=process.env.VELVET_FIXTURE_DIR||join(tmpdir(),'velvet-qa');
import WebSocket from 'ws';
import {Session,api} from '../src/transfer.mjs';
const base=process.env.VELVET_TEST_URL||'http://127.0.0.1:8787';
globalThis.location=new URL(base);const realFetch=globalThis.fetch;
globalThis.fetch=(input,opts={})=>realFetch(new URL(input,base),{...opts,headers:{...opts.headers,Origin:base}});
globalThis.WebSocket=class extends WebSocket {constructor(url,protocols){super(url,protocols,{origin:base});}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label){const deadline=Date.now()+120000;while(Date.now()<deadline){if(fn())return;await sleep(25);}throw Error('Timed out: '+label);}
const fileHash=async path=>{const h=createHash('sha256');for await(const b of createReadStream(path))h.update(b);return h.digest('hex');};
async function relayFile(path){
 let sender,receiver,ss,rs;
 try{
  const blob=await openAsBlob(path),size=statSync(path).size,created=await api('create',{mode:'relay'});
  sender=new Session('sender',created,[{blob,size,kind:'file',name:basename(path)}],s=>{ss=s;if(s.stage==='error')console.error('sender:',s.error)});
  await sender.connect();await waitFor(()=>sender.ws.readyState===1,'sender socket');
  const joined=await api('join',{code:created.code,key:created.invite});
  receiver=new Session('receiver',joined,[],s=>{rs=s;if(s.stage==='error')console.error('receiver:',s.error)});
  await receiver.connect();await waitFor(()=>ss?.stage==='verify'&&rs?.stage==='verify','ECDH key exchange');assert.equal(ss.verify,rs.verify);
  sender.offer();await waitFor(()=>rs?.stage==='incoming','receiver consent');
  const start=performance.now();await receiver.accept('memory');await waitFor(()=>ss?.stage==='complete'&&rs?.stage==='complete','transfer complete');
  const elapsed=(performance.now()-start)/1000,expected=await fileHash(path),actual=createHash('sha256').update(new Uint8Array(await receiver.results[0].blob.arrayBuffer())).digest('hex');
  assert.equal(actual,expected);assert.equal(sender.bytes,size);assert.equal(receiver.bytes,size);
  console.log(JSON.stringify({type:'real local encrypted relay',file:basename(path),bytes:size,elapsedSeconds:Number(elapsed.toFixed(2)),miBps:Number((size/1024**2/elapsed).toFixed(2)),sha256:actual,result:'PASS'}));
 }finally{sender?.dispose();receiver?.dispose();await sleep(150)}
}
for(const name of ['image-test.png','document-test.pdf','archive-test.zip'])await relayFile(join(fixtureDir,name));
console.log('PASS: three distinct valid file types, byte counts and independent SHA-256 validated.');
