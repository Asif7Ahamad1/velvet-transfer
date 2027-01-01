import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
export const MAX_CHUNK=32*1024, MAX_TEXT_BYTES=256*1024, MAX_ITEMS=256, MAX_SELECTION_ITEMS=4096, HEADER=48, MAX_CONTROL=96*1024;
export function safeName(input){
  let name=String(input).split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f<>:"|?*]/g,'').replace(/[. ]+$/g,'').trim().slice(0,180);
  if(!name||name==='.'||name==='..')name='file';
  if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))name='file-'+name;
  return name;
}
export function validateManifest(value){
  if(!value||value.type!=='manifest'||!Array.isArray(value.items)||!value.items.length||value.items.length>MAX_ITEMS)throw Error('Invalid file list');
  let total=0;
  const items=value.items.map(v=>{
    if(!v||typeof v.name!=='string'||v.name.length>512||!Number.isSafeInteger(v.size)||v.size<0||!['file','text'].includes(v.kind)||v.kind==='text'&&v.size>MAX_TEXT_BYTES)throw Error('Invalid item');
    total+=v.size;if(!Number.isSafeInteger(total))throw Error('Transfer size cannot be represented');
    return {name:safeName(v.name),size:v.size,kind:v.kind};
  });
  if(new TextEncoder().encode(JSON.stringify({type:'manifest',items})).length>48*1024)throw Error('File list too large; split the transfer into smaller groups.');
  return {items,total};
}
// Split a local selection into bounded wire manifests, retaining original File/Blob objects.
export function partitionSelection(items,limit=MAX_ITEMS){
  if(!Array.isArray(items)||!items.length||items.length>MAX_SELECTION_ITEMS||!Number.isInteger(limit)||limit<1||limit>MAX_ITEMS)throw Error('Invalid selection');
  const batch=[],encoder=new TextEncoder();let length=encoder.encode(JSON.stringify({type:'manifest',items:[]})).length;
  for(const item of items){
    if(batch.length===limit)break;
    const [entry]=validateManifest({type:'manifest',items:[{name:item.name,size:item.size,kind:item.kind}]}).items;
    const extra=encoder.encode(JSON.stringify(entry)).length+(batch.length?1:0);
    if(length+extra>48*1024)break;
    length+=extra;batch.push(item);
  }
  if(!batch.length)throw Error('A file name is too large for the transfer list');
  validateManifest({type:'manifest',items:batch.map(({name,size,kind})=>({name,size,kind}))});
  return {batch,rest:items.slice(batch.length)};
}
export function makeFrame(index,offset,data){
  if(!Number.isInteger(index)||index<0||index>=MAX_ITEMS||!Number.isSafeInteger(offset)||offset<0||!(data instanceof Uint8Array)||!data.length||data.length>MAX_CHUNK)throw Error('Invalid frame');
  const frame=new Uint8Array(HEADER+data.length), view=new DataView(frame.buffer);
  view.setUint32(0,index);view.setBigUint64(4,BigInt(offset));view.setUint32(12,data.length);
  frame.set(sha256(data),16);frame.set(data,HEADER);return frame.buffer;
}
export function readFrame(buf){
  if(!(buf instanceof ArrayBuffer)||buf.byteLength<=HEADER||buf.byteLength>HEADER+MAX_CHUNK)throw Error('Invalid frame length');
  const v=new DataView(buf), index=v.getUint32(0), off=v.getBigUint64(4), len=v.getUint32(12), data=new Uint8Array(buf,HEADER);
  if(index>=MAX_ITEMS||off>BigInt(Number.MAX_SAFE_INTEGER)||len!==data.length)throw Error('Invalid frame header');
  const check=sha256(data), expected=new Uint8Array(buf,16,32);
  let diff=0;for(let i=0;i<32;i++)diff|=check[i]^expected[i];if(diff)throw Error('Chunk integrity verification failed');
  return {index,offset:Number(off),data};
}
export function makeDigest(){const h=sha256.create();return {update:data=>h.update(data),hex:()=>bytesToHex(h.digest())};}
export function verificationCode(a,b){if(typeof a!=='string'||typeof b!=='string'||!a||!b)throw Error('No DTLS fingerprint');return bytesToHex(sha256(new TextEncoder().encode([a,b].sort().join('|')))).slice(0,12).toUpperCase().match(/.{4}/g).join('-');}
export function fingerprint(sdp){const m=sdp?.match(/^a=fingerprint:sha-256 ([0-9A-F:]+)\s*$/im);if(!m)throw Error('Missing SHA-256 peer fingerprint');return m[1].toUpperCase();}
export const formatBytes=n=>{if(n===0)return '0 B';let i=Math.min(4,Math.floor(Math.log(n)/Math.log(1024)));return (n/1024**i).toFixed(i?1:0)+' '+['B','KB','MB','GB','TB'][i];};
