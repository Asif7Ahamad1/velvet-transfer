import {sha256} from '@noble/hashes/sha2.js';
import {bytesToHex} from '@noble/hashes/utils.js';
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randomToken=()=>bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
export function randomCode(){const raw=crypto.getRandomValues(new Uint8Array(6));return Array.from(raw,b=>alphabet[b&31]).join('');}
export const hashToken=s=>bytesToHex(sha256(new TextEncoder().encode(s)));
export const allowedOrigin=(origin,expected)=>typeof origin==='string'&&origin===expected;
export const isCode=s=>typeof s==='string'&&/^[A-HJ-NP-Z2-9]{6}$/.test(s);
export const isToken=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
export function validateSignal(v){
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid signaling');
  const allowed={offer:['type','sdp','attempt'],answer:['type','sdp','attempt'],ice:['type','candidate','sdpMid','sdpMLineIndex','usernameFragment','attempt'],stat:['type','outcome','bytes'],'relay-key':['type','publicKey']};
  if(!Object.hasOwn(allowed,v.type)||Object.keys(v).some(k=>!allowed[v.type].includes(k)))throw Error('Invalid signaling payload');
  if(Object.hasOwn(v,'attempt')&&(!Number.isInteger(v.attempt)||v.attempt<0||v.attempt>1))throw Error('Invalid direct attempt');
  if(v.type==='offer'||v.type==='answer'){if(typeof v.sdp!=='string'||v.sdp.length>30_000||!v.sdp.startsWith('v=0'))throw Error('Invalid SDP');}
  if(v.type==='ice'){
    if(typeof v.candidate!=='string'||v.candidate.length>2048||!v.candidate.startsWith('candidate:')||(v.sdpMid==null&&v.sdpMLineIndex==null)||(v.sdpMid!=null&&(typeof v.sdpMid!=='string'||v.sdpMid.length>64))||(v.sdpMLineIndex!=null&&(!Number.isInteger(v.sdpMLineIndex)||v.sdpMLineIndex<0||v.sdpMLineIndex>16))||v.usernameFragment!=null&&(typeof v.usernameFragment!=='string'||v.usernameFragment.length>256))throw Error('Invalid ICE candidate');
  }
  if(v.type==='relay-key'&&(typeof v.publicKey!=='string'||!/^[A-Za-z0-9+/]{87}=$/.test(v.publicKey)))throw Error('Invalid relay key');
  if(v.type==='stat'&&(!['complete','failed','abuse'].includes(v.outcome)||!Number.isSafeInteger(v.bytes)||v.bytes<0))throw Error('Invalid stats');
  return v;
}

// Each authenticated peer may send exactly one description per attempt.
// The only retry is attempt 1; no unbounded renegotiation.
export function descriptionAttempt(attachment,signal){
 const last=attachment.descriptionAttempt??(attachment.offered?0:-1);
 const attempt=signal.attempt??0;
 const expected=attachment.role==='sender'?'offer':attachment.role==='receiver'?'answer':null;
 if(signal.type!==expected||attempt!==last+1||attempt>1)throw Error('Unexpected description');
 return attempt;
}
