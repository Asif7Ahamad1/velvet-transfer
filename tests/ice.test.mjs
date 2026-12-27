import test from 'node:test';
import assert from 'node:assert/strict';
import {iceSignal,hasLocalCandidate} from '../src/ice.mjs';
import {validateSignal} from '../worker/security.mjs';
const cand='candidate:1 1 udp 2122260223 192.0.2.1 12345 typ host';
test('end-of-candidates markers do not terminate the signaling socket',()=>{assert.equal(iceSignal(null),null);assert.equal(iceSignal({candidate:'',sdpMid:'0',sdpMLineIndex:0}),null);});
test('valid candidate with a media ID or line index is signaled without unknown fields',()=>{for(const v of [{candidate:cand,sdpMid:'0',sdpMLineIndex:null},{candidate:cand,sdpMid:null,sdpMLineIndex:0}]){const m=iceSignal(v);assert.equal(m.candidate,cand);assert.doesNotThrow(()=>validateSignal(m));}});
test('ICE event count can establish candidates even if the SDP snapshot does not include them yet',()=>{assert.equal(hasLocalCandidate(1,'v=0'),true);assert.equal(hasLocalCandidate(0,'v=0\r\na=candidate:1 1 udp x'),true);assert.equal(hasLocalCandidate(0,'v=0'),false);});
test('malformed candidate without media ID and index is not allowed',()=>{assert.throws(()=>validateSignal({type:'ice',candidate:cand,sdpMid:null,sdpMLineIndex:null}));});
test('direct retry generation is bounded; stale or invalid generations cannot be accepted',()=>{
 const offer={type:'offer',sdp:'v=0\r\n',attempt:1};
 assert.doesNotThrow(()=>validateSignal(offer));
 for(const attempt of [-1,2,'1',null]) assert.throws(()=>validateSignal({...offer,attempt}));
 assert.doesNotThrow(()=>validateSignal({type:'ice',candidate:cand,sdpMid:'0',sdpMLineIndex:0,attempt:1}));
});
