import {verificationCode, MAX_CONTROL} from './protocol.mjs';
export const RELAY_PAYLOAD_CAP=8*1024*1024, RELAY_WIRE_CAP=10*1024*1024, RELAY_DAILY_CAP=64*1024*1024, RELAY_ROOM_MESSAGES=1200, RELAY_DAY_MESSAGES=8192, RELAY_ITEMS=32, RELAY_FRAME_CAP=100*1024;
export function relayBudgetAllowed({roomBytes,roomMessages,dayBytes,dayMessages,nextBytes}){
 return Number.isSafeInteger(nextBytes)&&nextBytes>0&&nextBytes<=RELAY_FRAME_CAP&&roomBytes+nextBytes<=RELAY_WIRE_CAP&&roomMessages+1<=RELAY_ROOM_MESSAGES&&dayBytes+nextBytes<=RELAY_DAILY_CAP&&dayMessages+1<=RELAY_DAY_MESSAGES;
}
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function b64(bytes){return btoa(String.fromCharCode(...bytes));}
function decodeKey(s){if(typeof s!=='string'||!/^[A-Za-z0-9+/]{87}=$/.test(s))throw Error('Invalid peer key');const x=Uint8Array.from(atob(s),c=>c.charCodeAt(0));if(x.length!==65||x[0]!==4)throw Error('Invalid peer key');return x;}
const nonce=seq=>{const a=new Uint8Array(12);new DataView(a.buffer).setBigUint64(4,seq);return a;};
export async function makeRelayIdentity(){
 const keys=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
 const raw=new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey));
 return {privateKey:keys.privateKey,publicKey:b64(raw)};
}
export async function makeRelayCipher(identity,remoteKey,role,code){
 if(!['sender','receiver'].includes(role)||remoteKey===identity.publicKey)throw Error('Invalid relay peer');
 const peer=await crypto.subtle.importKey('raw',decodeKey(remoteKey),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},identity.privateKey,256);
 const material=await crypto.subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
 new Uint8Array(shared).fill(0);
 const ordered=role==='sender'?[identity.publicKey,remoteKey]:[remoteKey,identity.publicKey];
 const transcript=encoder.encode('velvet-encrypted-relay-v1|'+code+'|'+ordered.join('|'));
 const salt=await crypto.subtle.digest('SHA-256',transcript);
 const derive=r=>crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:encoder.encode('velvet-relay|'+r)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const other=role==='sender'?'receiver':'sender',outKey=await derive(role),inKey=await derive(other);
 let outSeq=0n,inSeq=0n;
 return {verify:verificationCode(ordered[0],ordered[1]),async seal(value){
   const isText=typeof value==='string';const data=isText?encoder.encode(value):new Uint8Array(value);
   if(data.length>MAX_CONTROL)throw Error('Relay frame too large');
   const plain=new Uint8Array(1+data.length);plain[0]=isText?0:1;plain.set(data,1);
   const seq=outSeq++,head=new Uint8Array(8);new DataView(head.buffer).setBigUint64(0,seq);
   const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce(seq),additionalData:transcript},outKey,plain));
   const packet=new Uint8Array(8+cipher.length);packet.set(head);packet.set(cipher,8);return packet.buffer;
 },async open(packet){
   if(!(packet instanceof ArrayBuffer)||packet.byteLength<25||packet.byteLength>RELAY_FRAME_CAP)throw Error('Invalid relay frame');
   const seq=new DataView(packet).getBigUint64(0);if(seq!==inSeq)throw Error('Invalid relay sequence');
   const plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce(seq),additionalData:transcript},inKey,new Uint8Array(packet,8)));
   if(plain[0]!==0&&plain[0]!==1)throw Error('Invalid encrypted frame kind');inSeq++;
   const data=plain.slice(1);return plain[0]===0?decoder.decode(data):data.buffer;
 }};
}
export class EncryptedRelayChannel{
 constructor(socket,cipher,onError){this.socket=socket;this.cipher=cipher;this.onError=onError;this.readyState='open';this.queue=Promise.resolve();this.inbound=Promise.resolve();this.queued=0;this.inPending=0;}
 get bufferedAmount(){return this.queued+(this.socket.bufferedAmount||0);}
 send(data){
  if(this.readyState!=='open'||this.socket.readyState!==1)throw Error('Relay connection unavailable');
  const size=typeof data==='string'?encoder.encode(data).length:data.byteLength;
  if(!Number.isFinite(size)||size>MAX_CONTROL||this.queued+size>1024*1024)throw Error('Relay send buffer exceeded');
  this.queued+=size;
  this.queue=this.queue.then(async()=>{if(this.readyState!=='open')return;const frame=await this.cipher.seal(data);if(this.readyState==='open')this.socket.send(frame);}).catch(e=>this.onError(e.message)).finally(()=>{this.queued-=size;});
 }
 receive(data){
  if(this.readyState!=='open')return;
  const size=data.byteLength;if(!Number.isFinite(size)||size>RELAY_FRAME_CAP||this.inPending+size>1024*1024)return this.onError('Relay receive buffer exceeded');
  this.inPending+=size;
  this.inbound=this.inbound.then(async()=>{if(this.readyState!=='open')return;const value=await this.cipher.open(data);this.onmessage?.({data:value});}).catch(()=>this.onError('Encrypted relay integrity check failed')).finally(()=>{this.inPending-=size;});
 }
 async drain(){await this.queue;}
 close(){this.readyState='closed';}
}
