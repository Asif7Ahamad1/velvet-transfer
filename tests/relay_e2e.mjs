// Real localhost Miniflare SQLite DO + WebSocket relay; browser-compatible Session and WebCrypto.
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {Session,api} from '../src/transfer.mjs';
const base=process.env.VELVET_TEST_URL||'http://127.0.0.1:8787';
globalThis.location=new URL(base);
const realFetch=globalThis.fetch;
globalThis.fetch=(input,opts={})=>realFetch(new URL(input,base),{...opts,headers:{...opts.headers,Origin:base}});
globalThis.WebSocket=class extends WebSocket {constructor(url,protocols){super(url,protocols,{origin:base});}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label){const deadline=Date.now()+30000;while(Date.now()<deadline){if(fn())return;await sleep(25);}throw Error('Timed out: '+label);}
const sample=Uint8Array.from({length:1024*1024+17},(_,i)=>i%251), message='Encrypted compatibility transfer 🔐';
const textBlob=new Blob([message]);let sender,receiver;
try{
 const created=await api('create',{mode:'relay'});assert.equal(created.mode,'relay');
 let ss,rs;
 sender=new Session('sender',created,[{blob:new Blob([sample]),size:sample.length,kind:'file',name:'synthetic.bin'},{blob:textBlob,size:textBlob.size,kind:'text',name:'Synthetic text'}],s=>{ss=s;if(s.stage==='error')console.error('sender:',s.error);});
 await sender.connect();await waitFor(()=>sender.ws.readyState===1,'sender socket');
 const joined=await api('join',{code:created.code,key:created.invite});assert.equal(joined.mode,'relay');
 receiver=new Session('receiver',joined,[],s=>{rs=s;if(s.stage==='error')console.error('receiver:',s.error);});
 await receiver.connect();await waitFor(()=>ss?.stage==='verify'&&rs?.stage==='verify','encrypted key exchange');
 assert.equal(ss.verify,rs.verify);sender.offer();await waitFor(()=>rs?.stage==='incoming','receiver consent');
 assert.equal(sender.bytes,0);assert.equal(receiver.bytes,0);await receiver.accept('memory');
 await waitFor(()=>ss?.stage==='complete'&&rs?.stage==='complete','encrypted transfer complete');
 assert.equal(sender.bytes,sample.length+textBlob.size);assert.deepEqual(new Uint8Array(await receiver.results[0].blob.arrayBuffer()),sample);assert.equal(receiver.results[1].text,message);
 console.log('PASS: real Worker/DO WebSocket, ECDH/AES-GCM, explicit consent, 1 MiB binary verified byte-for-byte plus UTF-8 text');
}finally{sender?.dispose();receiver?.dispose();}
