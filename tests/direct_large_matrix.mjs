// Real local WebRTC SCTP/DTLS via an isolated Node test implementation, not browser/phone network.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {openAsBlob,createReadStream,statSync} from 'node:fs';
import {open,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {basename,join} from 'node:path';
import {tmpdir} from 'node:os';
const fixtureDir=process.env.VELVET_FIXTURE_DIR||join(tmpdir(),'velvet-qa');
import {Session} from '../src/transfer.mjs';
const require=createRequire(process.env.VELVET_RTC_TEST_PACKAGE||join(tmpdir(),'velvet-rtc-test','package.json'));
const {RTCPeerConnection}=require('werift');
const cfg={iceServers:[],iceAdditionalHostAddresses:['127.0.0.1'],iceUseIpv4:true,iceUseIpv6:false};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label,seconds=180){const deadline=Date.now()+1000*seconds;while(Date.now()<deadline){if(fn())return;await sleep(25);}throw Error('Timed out: '+label);}
const hash=async path=>{const h=createHash('sha256');for await(const buf of createReadStream(path))h.update(buf);return h.digest('hex');};
let destination;
globalThis.window={showSaveFilePicker:async()=>({createWritable:async()=>{const fd=await open(destination,'w');let offset=0;return {async write(data){let written=0;while(written<data.length){const r=await fd.write(data,written,data.length-written,offset+written);if(!r.bytesWritten)throw Error('Disk write stalled');written+=r.bytesWritten;}offset+=written;},close:async()=>{await fd.sync();await fd.close();},abort:async()=>{await fd.close().catch(()=>{});await unlink(destination).catch(()=>{});}};}})};
function attach(session,raw){
 const wrapper={get readyState(){return raw.readyState;},get bufferedAmount(){return raw.bufferedAmount;},send(value){raw.send(typeof value==='string'?value:Buffer.from(value));},close(){raw.close();}};
 session.setupChannel(wrapper);
 raw.onMessage.subscribe(data=>{const value=typeof data==='string'?data:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);wrapper.onmessage?.({data:value});});
 raw.stateChanged.subscribe(state=>{if(state==='open')wrapper.onopen?.();else if(state==='closed')wrapper.onclose?.();});
 if(raw.readyState==='open')wrapper.onopen?.();
}
async function directFile(path){
 const size=statSync(path).size,blob=await openAsBlob(path);
 const a=new RTCPeerConnection(cfg),b=new RTCPeerConnection(cfg);let sender,receiver,ss,rs;
 destination=join(fixtureDir,'received-'+basename(path));
 try{
 sender=new Session('sender',{code:'LARGE1',token:'local',mode:'direct'},[{blob,size,name:basename(path),kind:'file'}],s=>{ss=s;if(s.stage==='error')console.error('sender:',s.error)});
 receiver=new Session('receiver',{code:'LARGE1',token:'local',mode:'direct'},[],s=>{rs=s;if(s.stage==='error')console.error('receiver:',s.error)});
 sender.pc=a;receiver.pc=b;const channel=a.createDataChannel('velvet',{ordered:true});attach(sender,channel);b.onDataChannel.subscribe(ch=>attach(receiver,ch));
 const offer=await a.createOffer();await a.setLocalDescription(offer);await b.setRemoteDescription(a.localDescription);const answer=await b.createAnswer();await b.setLocalDescription(answer);await a.setRemoteDescription(b.localDescription);
 await waitFor(()=>ss?.stage==='verify'&&rs?.stage==='verify','real DTLS connection',30);assert.equal(ss.verify,rs.verify);sender.offer();
 await waitFor(()=>rs?.stage==='incoming','receiver consent',10);
 const start=performance.now();await receiver.accept('disk');
 let last=0;while(ss?.stage!=='complete'||rs?.stage!=='complete'){
  if(ss?.stage==='error'||rs?.stage==='error')throw Error(ss?.error||rs?.error||'Transfer failed');
  if(performance.now()-start>240000)throw Error('Transfer timeout');
  if(performance.now()-last>8000){console.log('Progress',basename(path),Math.round(sender.bytes/size*100)+'%',JSON.stringify({buffered:sender.channel?.bufferedAmount,unacked:sender.sent-sender.ack,receiverPending:receiver.pending,rssMiB:Math.round(process.memoryUsage().rss/1024**2)}));last=performance.now();}
  await sleep(100);
 }
 const elapsed=(performance.now()-start)/1000,original=await hash(path),received=await hash(destination);
 assert.equal(original,received);assert.equal(statSync(destination).size,size);assert.equal(sender.bytes,size);assert.equal(receiver.bytes,size);
 console.log(JSON.stringify({type:'actual local WebRTC DataChannel to disk',file:basename(path),bytes:size,elapsedSeconds:Number(elapsed.toFixed(2)),miBps:Number((size/1024**2/elapsed).toFixed(2)),sha256:received,result:'PASS'}));
 }finally{sender?.dispose();receiver?.dispose();await Promise.allSettled([a.close(),b.close()]);await unlink(destination).catch(()=>{});}
}
for(const n of process.argv.slice(2).length?process.argv.slice(2):['large-archive.zip','large-table.csv'])await directFile(join(fixtureDir,n));
console.log('PASS: direct large-file matrix on real local SCTP/DTLS WebRTC connections.');
