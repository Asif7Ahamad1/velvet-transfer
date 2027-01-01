import test from 'node:test';
import assert from 'node:assert/strict';
import * as transfer from '../src/transfer.mjs';
const {Session}=transfer,BULK_WINDOW=2*1024**2;
import * as protocol from '../src/protocol.mjs';
const {MAX_CHUNK,makeFrame,readFrame,validateManifest}=protocol;
const MiB=1024**2,sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=15000){const t=Date.now();while(!fn()&&Date.now()-t<ms)await sleep(5);assert.ok(fn(),'timed out');}
function pair(items,mode='direct'){
 const a=new Session('sender',{code:'ABC234',token:'x',mode},items,()=>{}),b=new Session('receiver',{code:'ABC234',token:'y',mode},[],()=>{});
 const stats={frames:0,acks:0,maxInFlight:0};
 const ch=(peer,self)=>({readyState:'open',bufferedAmount:0,send(v){if(typeof v!=='string'){stats.frames++;stats.maxInFlight=Math.max(stats.maxInFlight,self.sent-self.ack+v.byteLength-48);}else if(JSON.parse(v).type==='ack')stats.acks++;
 peer.chain=peer.chain.then(()=>peer.onData(v)).catch(e=>peer.fail(e.message));},close(){this.readyState='closed';}});
 a.channel=ch(b,a);b.channel=ch(a,b);a.stage=b.stage='verify';return {a,b,stats};
}
function item(name,size){let reads=0;const blob=new Blob([new Uint8Array(size).fill(123)]);return {name,size,kind:'file',blob:{slice(...args){reads++;return blob.slice(...args);}},get reads(){return reads;}};}
test('new direct peers coalesce source reads and cumulative acknowledgements without losing data',async()=>{
 const file=item('big.bin',5*MiB+13),{a,b,stats}=pair([file]);
 try{a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(a.bytes,file.size);assert.equal(b.results[0].blob.size,file.size);assert.equal(new Uint8Array(await b.results[0].blob.arrayBuffer()).every(x=>x===123),true);assert.ok(file.reads<=12,'bounded read-ahead instead of one read per packet');assert.ok(stats.acks<stats.frames/2,'cumulative ACKs reduce traffic');assert.ok(stats.maxInFlight<=BULK_WINDOW+MAX_CHUNK);}finally{a.dispose();b.dispose();}
});
test('legacy direct receiver and encrypted relay retain packet ACKs and safe window',async()=>{
 for(const mode of ['direct','relay']){
 const file=item('old.bin',MiB),{a,b,stats}=pair([file],mode);try{if(mode==='direct'){const control=a.control.bind(a);a.control=v=>control(v.type==='manifest'?{type:v.type,items:v.items}:v);}
 a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(stats.acks,stats.frames);assert.equal(a.bytes,file.size);assert.ok(stats.maxInFlight<=512*1024+MAX_CHUNK);}finally{a.dispose();b.dispose();}
 }
});
test('20 GiB of selected media is partitioned into bounded manifests without truncating offsets',()=>{
 const selection=Array.from({length:4096},(_,i)=>({name:'photo-'+i+'.jpg',size:5*MiB,kind:'file'}));
 let remaining=selection,bytes=0,count=0;
 while(remaining.length){const {batch,rest}=protocol.partitionSelection(remaining,256);assert.ok(batch.length<=256);bytes+=validateManifest({type:'manifest',items:batch}).total;count+=batch.length;remaining=rest;}
 assert.equal(bytes,20*1024**3);assert.equal(count,4096);
 const offset=20*1024**3-32*1024;assert.equal(readFrame(makeFrame(0,offset,new Uint8Array(32*1024))).offset,offset);
});
test('interrupted batch retains unconfirmed current file and skips only disk-saved files',async()=>{
 const items=[item('first.mp4',1024),item('second.mp4',1024),item('third.mp4',1024)],{a,b}=pair(items);
 globalThis.window={showDirectoryPicker:async()=>({name:'folder',async getFileHandle(n,{create=false}={}){if(!create)throw new DOMException('missing','NotFoundError');return {async createWritable(){return {async write(){},async close(){},async abort(){}};}};}})};
 try{const original=b.control.bind(b);b.control=v=>{original(v);if(v.type==='verified'&&v.index===0){a.chain=a.chain.then(()=>a.fail('Synthetic interruption',false));}};a.offer();await until(()=>b.stage==='incoming');await b.accept('disk');await until(()=>a.stage==='error');assert.deepEqual(a.retryItems().map(i=>i.name),['second.mp4','third.mp4']);}finally{a.dispose();b.dispose();delete globalThis.window;}
});
test('large direct selection offers one bounded group at a time with separate receiver consent',async()=>{
 const items=Array.from({length:257},(_,i)=>item('tiny-'+i+'.jpg',1)),{a,b}=pair(items);
 try{a.offer();await until(()=>b.stage==='incoming');assert.equal(b.manifest.items.length,256);assert.equal(a.remainingItems.length,1);await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(b.results.length,256);assert.equal(a.queueTotal,257);a.offerNext();assert.equal(a.completedGroupBytes,256);await until(()=>b.stage==='incoming');assert.equal(b.manifest.items.length,1);assert.equal(b.results.length,256);assert.equal(a.remainingItems.length,0);await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(b.results.length,257);}finally{a.dispose();b.dispose();}
});
test('long Unicode names are split by encoded manifest size, not just count',()=>{
 const files=Array.from({length:256},(_,i)=>({name:'文'.repeat(160)+i+'.jpg',size:1,kind:'file'}));
 const first=protocol.partitionSelection(files,256);assert.ok(first.batch.length<256);assert.equal(first.batch.length+first.rest.length,files.length);assert.doesNotThrow(()=>validateManifest({type:'manifest',items:first.batch}));
});
test('direct queue limit rejects more than 4096 selected files, leaves relay limits unchanged',()=>{
 const files=Array.from({length:4097},()=>({name:'a',size:1,kind:'file'}));assert.throws(()=>protocol.partitionSelection(files),/Invalid selection/);
 const {a,b}=pair(files.slice(0,33),'relay');try{assert.throws(()=>a.offer(),/relay.*limit/i);assert.equal(a.stage,'verify');}finally{a.dispose();b.dispose();}
});
