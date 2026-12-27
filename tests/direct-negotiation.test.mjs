import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../src/transfer.mjs';
import {candidateCategory} from '../src/ice.mjs';
import {descriptionAttempt} from '../worker/security.mjs';
test('diagnostics only classify candidate type and protocol, never expose addresses',()=>{
 const category=candidateCategory({candidate:'candidate:1 1 udp 2122260223 secret-local-name.local 45999 typ host'});
 assert.equal(category,'host/udp');assert.equal(category.includes('secret'),false);
 assert.equal(candidateCategory({candidate:'candidate:1 1 tcp 42 203.0.113.2 123 typ srflx'}),'srflx/tcp');
});
test('description ordering permits exactly one authenticated retry per role',()=>{
 assert.equal(descriptionAttempt({role:'sender',descriptionAttempt:-1},{type:'offer',attempt:0}),0);
 assert.equal(descriptionAttempt({role:'sender',descriptionAttempt:0},{type:'offer',attempt:1}),1);
 assert.throws(()=>descriptionAttempt({role:'sender',descriptionAttempt:1},{type:'offer',attempt:1}));
 assert.throws(()=>descriptionAttempt({role:'receiver',descriptionAttempt:-1},{type:'offer',attempt:0}));
 assert.throws(()=>descriptionAttempt({role:'sender',descriptionAttempt:-1},{type:'offer',attempt:1}));
});
test('direct candidates are queued until their local description is sent',()=>{
 const s=new Session('sender',{code:'ABC234',token:'x'},[],()=>{}), signals=[];
 s.signal=v=>signals.push(v);s.attempt=0;s.localIce=[];s.descriptionSent=false;
 s.publishCandidate({candidate:'candidate:1 1 udp 1 host.local 123 typ host',sdpMid:'0'});
 assert.equal(signals.length,0);s.publishDescription('offer','v=0\r\n');
 assert.equal(signals[0].type,'offer');assert.equal(signals[1].type,'ice');assert.equal(signals[1].attempt,0);
 s.dispose();
});
test('full local SDP avoids sending duplicate candidate lines',()=>{
 const s=new Session('sender',{code:'ABC234',token:'x'},[],()=>{}),signals=[];
 s.signal=v=>signals.push(v);s.attempt=1;s.localIce=[];s.descriptionSent=false;
 const c='candidate:1 1 udp 1 host.local 123 typ host';
 s.publishCandidate({candidate:c,sdpMid:'0'});s.publishDescription('offer','v=0\r\na='+c+'\r\n');
 assert.equal(signals.length,1);assert.equal(signals[0].attempt,1);s.dispose();
});
