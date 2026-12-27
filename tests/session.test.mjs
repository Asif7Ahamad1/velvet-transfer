import test from 'node:test';
import assert from 'node:assert/strict';
import {Session} from '../src/transfer.mjs';
import {makeFrame,MAX_CHUNK} from '../src/protocol.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=10000){const n=Date.now();while(!fn()&&Date.now()-n<ms)await pause(5);assert.ok(fn(),'timed out');}
function pair(items){
 let a=new Session('sender',{code:'ABC234',token:'x'},items,()=>{}),b=new Session('receiver',{code:'ABC234',token:'y'},[],()=>{});
 const ch=(peer)=>({readyState:'open',bufferedAmount:0,send(v){const copy=typeof v==='string'?v:v.slice(0);peer.chain=peer.chain.then(()=>peer.onData(copy)).catch(e=>peer.fail(e.message));},close(){this.readyState='closed';}});
 a.channel=ch(b);b.channel=ch(a);a.stage=b.stage='verify';return [a,b];
}
test('real transfer protocol waits for consent, verifies multiple files and text through bounded test transport',async()=>{
 const data=Uint8Array.from({length:3*1024*1024+7},(_,i)=>i%233),str='hello from Velvet 🔐',text=new Blob([str]);
 const [a,b]=pair([{blob:new Blob([data]),size:data.length,name:'sample.bin',kind:'file'},{blob:new Blob([]),size:0,name:'empty',kind:'file'},{blob:text,size:text.size,name:'text',kind:'text'}]);
 a.offer();await until(()=>b.stage==='incoming');assert.equal(a.stage,'offered');assert.equal(a.bytes,0);assert.equal(b.bytes,0);
 await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');assert.equal(a.bytes,data.length+text.size);assert.deepEqual(new Uint8Array(await b.results[0].blob.arrayBuffer()),data);assert.equal(b.results[1].blob.size,0);assert.equal(b.results[2].text,str);a.dispose();b.dispose();
});
test('receiver rejects data before explicit approval',async()=>{const [a,b]=pair([]);await assert.rejects(b.onData(makeFrame(0,0,new Uint8Array([1]))),/not accepted/);a.dispose();b.dispose();});
test('receiver rejects a frame with wrong sequence',async()=>{const [a,b]=pair([{blob:new Blob(['abc']),name:'a',size:3,kind:'file'}]);a.offer();await until(()=>b.stage==='incoming');b.control=()=>{};await b.accept('memory');await b.onData(JSON.stringify({type:'start',index:0}));await assert.rejects(b.onData(makeFrame(0,1,new Uint8Array([1]))),/Out-of-order/);a.dispose();b.dispose();});
test('memory fallback refuses a large manifest before bytes arrive',async()=>{const [a,b]=pair([{blob:new Blob(['x']),name:'large',size:65*1024*1024,kind:'file'}]);a.offer();await until(()=>b.stage==='incoming');await assert.rejects(b.accept('memory'),/64 MB/);assert.equal(b.stage,'incoming');a.dispose();b.dispose();});
test('incorrect final file hash is rejected',async()=>{const [a,b]=pair([{blob:new Blob(['abc']),name:'a',size:3,kind:'file'}]);a.offer();await until(()=>b.stage==='incoming');b.control=()=>{};await b.accept('memory');await b.onData(JSON.stringify({type:'start',index:0}));await b.onData(makeFrame(0,0,new TextEncoder().encode('abc')));await assert.rejects(b.onData(JSON.stringify({type:'end',index:0,hash:'0'.repeat(64)})),/Final file integrity/);a.dispose();b.dispose();});
const item=(name,content)=>{const blob=new Blob([content]);return {name,blob,size:blob.size,kind:'file'};};
test('same verified connection accepts later batches separately and retains preceding verified files',async()=>{
 const [a,b]=pair([item('first.txt','first')]);
 try{
  a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');
  assert.equal(a.canReuse(),true);assert.equal(b.canReuse(),true);
  a.offer([item('second.txt','second'),item('third.txt','third')]);await until(()=>b.stage==='incoming');
  assert.equal(a.bytes,0);assert.equal(b.bytes,0);assert.equal(b.results.length,1);
  await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');
  assert.equal(a.bytes,11);assert.equal(b.results.length,3);assert.deepEqual(await Promise.all(b.results.map(r=>r.blob.text())),['first','second','third']);
  b.fail('Disconnected');assert.equal(b.stage,'error');assert.equal(b.results.length,3);assert.equal(b.canReuse(),false);
 }finally{a.dispose();b.dispose();}
});
test('relay cumulative payload cap applies to multiple batches',async()=>{
 const [a,b]=pair([item('first.txt','hello')]);a.connectionMode=b.connectionMode='relay';
 try{a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.stage==='complete'&&b.stage==='complete');
  assert.throws(()=>a.offer([{name:'over.bin',blob:new Blob(['x']),size:8*1024*1024,kind:'file'}]),/relay.*limit/i);
  assert.equal(a.canReuse(),true);assert.equal(a.stage,'complete');assert.equal(b.results.length,1);
 }finally{a.dispose();b.dispose();}
});

test('end connection preserves completed results on both peers',async()=>{
 const [a,b]=pair([item('hello.txt','hello')]);
 try{a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.canReuse()&&b.canReuse());await a.end();await until(()=>!b.active);assert.equal(a.stage,'complete');assert.equal(b.stage,'complete');assert.equal(b.results.length,1);assert.equal(await b.results[0].blob.text(),'hello');assert.equal(b.canReuse(),false);}finally{a.dispose();b.dispose();}
});
test('receiver enforces cumulative memory cap after an earlier batch',async()=>{
 const [a,b]=pair([item('previous','hello')]);
 try{a.offer();await until(()=>b.stage==='incoming');await b.accept('memory');await until(()=>a.canReuse()&&b.canReuse());
 a.offer([{name:'too-big',size:64*1024*1024,blob:new Blob(['x']),kind:'file'}]);await until(()=>b.stage==='incoming');
 await assert.rejects(b.accept('memory'),/64 MB/);assert.equal(b.results.length,1);assert.equal(b.stage,'incoming');assert.equal(a.bytes,0);
 }finally{a.dispose();b.dispose();}
});
