import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveConnectionMode} from '../src/pairing-gate.mjs';
import {RELAY_PAYLOAD_CAP,RELAY_ITEMS} from '../src/relay.mjs';
test('automatic mode routes eligible small files through encrypted compatibility relay',()=>{
 assert.equal(resolveConnectionMode('auto',600*1024,1),'relay');
 assert.equal(resolveConnectionMode('auto',RELAY_PAYLOAD_CAP,RELAY_ITEMS),'relay');
 assert.equal(resolveConnectionMode('auto',RELAY_PAYLOAD_CAP+1,1),'direct');
 assert.equal(resolveConnectionMode('auto',1,RELAY_ITEMS+1),'direct');
 assert.equal(resolveConnectionMode('direct',1,1),'direct');
 assert.equal(resolveConnectionMode('relay',RELAY_PAYLOAD_CAP+1,1),'relay');
});
