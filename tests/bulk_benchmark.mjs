// Comparison of legacy and negotiated bulk mode using the real Session protocol,
// deterministic bounded simulated transport (30 ms one-way), not phone/Wi-Fi speed.
import assert from 'node:assert/strict';
import {Session} from '../src/transfer.mjs';
import {createHash} from 'node:crypto';
const MiB=1024**2,size=24*MiB,delay=30;
const data=new Uint8Array(size);for(let i=0;i<data.length;i++)data[i]=i%251;
const digest=createHash('sha256').update(data).digest('hex');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(bulk){
 let reads=0,acks=0,frames=0,peak=0,ss,rs;
 const original=new Blob([data]),blob={slice(...args){reads++;return original.slice(...args);}};
 const a=new Session('sender',{code:'ABC234',token:'local',mode:'direct'},[{name:'media.bin',size,kind:'file',blob}],s=>{ss=s;});
 const b=new Session('receiver',{code:'ABC234',token:'local',mode:'direct'},[],s=>{rs=s;});
 const makeChannel=peer=>({readyState:'open',bufferedAmount:0,send(value){
   const n=typeof value==='string'?new TextEncoder().encode(value).length:value.byteLength;
   if(typeof value==='string'){if(JSON.parse(value).type==='ack')acks++;}else frames++;
   this.bufferedAmount+=n;peak=Math.max(peak,this.bufferedAmount);
   setTimeout(()=>{this.bufferedAmount-=n;if(this.bufferedAmount<=this.bufferedAmountLowThreshold)this.onbufferedamountlow?.();if(peer.readyState==='open')peer.onmessage?.({data:value});},delay);
 },close(){this.readyState='closed';}});
 const ca=makeChannel(null),cb=makeChannel(ca);
 // Replace the sender's send method with a channel targeting the receiver.
 Object.assign(ca,makeChannel(cb));a.setupChannel(ca);b.setupChannel(cb);a.stage=b.stage='verify';
 if(!bulk){const control=a.control.bind(a);a.control=v=>control(v.type==='manifest'?{type:v.type,items:v.items}:v);}
 const until=async fn=>{const t=Date.now();while(!fn()){if(a.stage==='error'||b.stage==='error')throw Error(ss?.error||rs?.error||'failed');if(Date.now()-t>120000)throw Error('timeout');await sleep(5);}};
 try{a.offer();await until(()=>b.stage==='incoming');const t=performance.now();await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');const seconds=(performance.now()-t)/1000;
 assert.equal(createHash('sha256').update(new Uint8Array(await b.results[0].blob.arrayBuffer())).digest('hex'),digest);assert.equal(b.bytes,size);
 return {mode:bulk?'negotiated bulk':'legacy',size,reads,acks,frames,peakSendBuffer:peak,seconds:Number(seconds.toFixed(3)),MiBps:Number((size/MiB/seconds).toFixed(2)),sha256:digest};
 }finally{a.dispose();b.dispose();}
}
const legacy=await run(false),bulk=await run(true);
assert.ok(bulk.reads<legacy.reads/10);assert.ok(bulk.acks<=legacy.acks/3);
console.log(JSON.stringify({legacy,bulk,readReduction:1-bulk.reads/legacy.reads,ackReduction:1-bulk.acks/legacy.acks,result:'PASS'},null,2));
