import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRelayIdentity,makeRelayCipher,RELAY_PAYLOAD_CAP,RELAY_WIRE_CAP,RELAY_DAILY_CAP,relayBudgetAllowed} from '../src/relay.mjs';
test('relay encrypts text and binary, authenticates both directions and rejects replay',async()=>{
 const a=await makeRelayIdentity(),b=await makeRelayIdentity();
 const sa=await makeRelayCipher(a,b.publicKey,'sender','ABC234'),rb=await makeRelayCipher(b,a.publicKey,'receiver','ABC234');
 assert.equal(sa.verify,rb.verify);
 const plain='private words';const wire=await sa.seal(plain);assert.ok(!new TextDecoder().decode(wire).includes(plain));assert.equal(await rb.open(wire),plain);await assert.rejects(rb.open(wire),/sequence/);
 const reverse=await rb.seal(new Uint8Array([1,2,3]).buffer);assert.deepEqual(new Uint8Array(await sa.open(reverse)),new Uint8Array([1,2,3]));
 const packet=await sa.seal('tamper test');new Uint8Array(packet)[packet.byteLength-1]^=1;await assert.rejects(rb.open(packet));
});
test('invalid peer public key rejected',async()=>{const a=await makeRelayIdentity();await assert.rejects(makeRelayCipher(a,'AAAA','sender','ABC234'));});
test('relay quotas cap each room and all daily traffic including messages',()=>{
 assert.equal(RELAY_PAYLOAD_CAP,8*1024*1024);
 assert.ok(relayBudgetAllowed({roomBytes:0,roomMessages:0,dayBytes:0,dayMessages:0,nextBytes:32768}));
 assert.ok(!relayBudgetAllowed({roomBytes:RELAY_WIRE_CAP,roomMessages:0,dayBytes:0,dayMessages:0,nextBytes:1}));
 assert.ok(!relayBudgetAllowed({roomBytes:0,roomMessages:0,dayBytes:RELAY_DAILY_CAP,dayMessages:0,nextBytes:1}));
});
