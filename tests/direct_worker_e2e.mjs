import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import WebSocket from 'ws';
import {Session,api} from '../src/transfer.mjs';
const require=createRequire(process.env.VELVET_RTC_TEST_PACKAGE||join(tmpdir(),'velvet-rtc-test','package.json'));
const {RTCPeerConnection}=require('werift');
// Local-only test peers, loopback UDP, no external STUN/TURN or production traffic.
globalThis.RTCPeerConnection=class extends RTCPeerConnection{constructor(cfg){super({...cfg,iceServers:[],iceAdditionalHostAddresses:['127.0.0.1'],iceUseIpv4:true,iceUseIpv6:false});}};
const base=process.env.VELVET_TEST_URL||'http://127.0.0.1:8787';globalThis.location=new URL(base);
const realFetch=globalThis.fetch;globalThis.fetch=(input,opts={})=>realFetch(new URL(input,base),{...opts,headers:{...opts.headers,Origin:base}});
globalThis.WebSocket=class extends WebSocket {constructor(url,protocols){super(url,protocols,{origin:base});}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,label){const deadline=Date.now()+40000;while(Date.now()<deadline){if(fn())return;await sleep(25);}throw Error('Timed out: '+label);}
const data=Uint8Array.from({length:2*1024*1024+33},(_,i)=>i%251),blob=new Blob([data]);let sender,receiver,ss,rs;
try{
 const created=await api('create',{mode:'direct'});assert.equal(created.mode,'direct');
 sender=new Session('sender',created,[{blob,size:data.length,kind:'file',name:'synthetic-direct.bin'}],s=>{ss=s;if(s.stage==='error')console.error('sender:',s.error)});
 await sender.connect();await waitFor(()=>sender.ws.readyState===1,'sender socket');
 const joined=await api('join',{code:created.code,key:created.invite});receiver=new Session('receiver',joined,[],s=>{rs=s;if(s.stage==='error')console.error('receiver:',s.error)});
 await receiver.connect();await waitFor(()=>ss?.stage==='verify'&&rs?.stage==='verify','direct ICE/DTLS');assert.equal(ss.verify,rs.verify);sender.offer();await waitFor(()=>rs?.stage==='incoming','receiver consent');await receiver.accept('memory');await waitFor(()=>ss?.stage==='complete'&&rs?.stage==='complete','direct transfer complete');
 const out=new Uint8Array(await receiver.results[0].blob.arrayBuffer());assert.deepEqual(out,data);console.log('PASS: actual local Worker signaling + real direct WebRTC SCTP/DTLS + 2 MiB file, SHA256:',createHash('sha256').update(out).digest('hex'));
}finally{sender?.dispose();receiver?.dispose();}
