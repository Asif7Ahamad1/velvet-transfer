import {MAX_CHUNK,MAX_CONTROL,MAX_TEXT_BYTES,validateManifest,makeFrame,readFrame,makeDigest,fingerprint,verificationCode,safeName} from './protocol.mjs';
import {iceSignal,hasLocalCandidate} from './ice.mjs';
import {makeRelayIdentity,makeRelayCipher,EncryptedRelayChannel,RELAY_PAYLOAD_CAP,RELAY_ITEMS} from './relay.mjs';
const WINDOW=8*MAX_CHUNK, HIGH=512*1024, LOW=128*1024, TIMEOUT=90000, MAX_SESSION_ITEMS=1024;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function api(path,value){const response=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await response.json().catch(()=>({error:'Service unavailable'}));if(!response.ok)throw Error(data.error||'Service unavailable');return data;}
export class Session{
  constructor(role,session,items,onUpdate){
    this.role=role;this.connectionMode=session.mode==='relay'?'relay':'direct';this.localCandidates=0;this.code=session.code;this.token=session.token;this.items=items;this.update=onUpdate;this.active=true;this.stage='pairing';this.pendingIce=[];this.chain=Promise.resolve();this.signalChain=Promise.resolve();this.pending=0;this.bytes=0;this.total=0;this.results=[];this.paused=false;this.waiters=new Map();this.verified=0;this.sent=0;this.ack=0;this.started=0;this.sessionPayload=0;this.sessionItems=0;this.batch={done:false};this.statReported=false;
  }
  emit(stage,extra={}){this.stage=stage;this.update({stage,bytes:this.bytes,total:this.total,paused:this.paused,connectionMode:this.connectionMode,results:[...this.results],canReuse:this.canReuse(),sessionPayload:this.sessionPayload,sessionItems:this.sessionItems,...extra});}
  async connect(){
    let ice=null;
    if(this.connectionMode==='direct'){
      ice=await api('ice',{code:this.code,token:this.token,role:this.role});
      if(!this.active)return;
      this.pc=new RTCPeerConnection({iceServers:ice.iceServers});
      this.pc.onicecandidate=e=>{
        const candidate=iceSignal(e.candidate);
        if(candidate&&this.active){this.localCandidates++;this.signal(candidate);}
        else if(e.candidate===null&&this.active&&this.pc.iceGatheringState==='complete'&&!hasLocalCandidate(this.localCandidates,this.pc.localDescription?.sdp)&&this.channel?.readyState!=='open'){
          this.emit('connecting',{notice:'No direct network candidates yet. Compatibility relay is available for smaller transfers.'});
        }
      };
      this.pc.onconnectionstatechange=()=>{const state=this.pc.connectionState;if(state==='failed')this.fail('Direct connection blocked. Try Compatibility relay for transfers up to 8 MB.');else if(state==='disconnected'&&this.active){this.emit(this.stage,{notice:'Connection interrupted — waiting briefly…'});setTimeout(()=>{if(this.active&&this.pc.connectionState==='disconnected')this.fail('Connection lost. Please retry the transfer.');},15000);}};
      if(this.role==='sender')this.setupChannel(this.pc.createDataChannel('velvet',{ordered:true}));else this.pc.ondatachannel=e=>{if(e.channel.label!=='velvet'||this.channel){e.channel.close();return;}this.setupChannel(e.channel);};
    }else{
      this.relayIdentity=await makeRelayIdentity();
      if(!this.active)return;
    }
    const scheme=location.protocol==='https:'?'wss:':'ws:';
    this.ws=new WebSocket(scheme+'//'+location.host+'/api/socket?room='+this.code+'&role='+this.role,['velvet.v1','auth.'+this.token]);
    this.ws.binaryType='arraybuffer';
    this.ws.onmessage=e=>{if(typeof e.data!=='string'){if(this.connectionMode==='relay'&&this.channel instanceof EncryptedRelayChannel)this.channel.receive(e.data);else this.fail('Unexpected relay data');return;}this.signalChain=this.signalChain.then(()=>this.onSignal(JSON.parse(e.data))).catch(err=>this.fail(err.message));};
    this.ws.onerror=()=>{if(this.connectionMode==='relay'||!this.channel||this.channel.readyState!=='open')this.fail('Signaling connection failed.');};
    this.ws.onclose=()=>{if(this.active&&(this.connectionMode==='relay'||this.channel?.readyState!=='open'))this.fail('Pairing session closed. Create a new code.');};
    this.timer=setTimeout(()=>{if(this.active&&this.channel?.readyState!=='open')this.fail('Pairing expired or peer connection unavailable. Try again.');},10*60*1000);
    this.emit('pairing',{notice:this.connectionMode==='relay'?'Compatibility relay: encrypted packets transit the Worker; nothing stored. Maximum 8 MB.':ice?.relayEnabled?'Encrypted TURN relay available if required.':'Direct connection. Both devices must be online.'});
  }
  signal(v){if(this.ws?.readyState===1)this.ws.send(JSON.stringify(v));}
  async onSignal(v){
    if(!this.active)return;
    if(v.type==='connected')return;
    if(v.type==='relay-error'){this.fail(v.message||'Relay stopped.',false);return;}
    if(v.type==='peer-left'){if(this.connectionMode==='relay'||this.channel?.readyState!=='open')this.fail('Peer left before connection.');return;}
    if(v.type==='ready'){
      if(v.mode&&v.mode!==this.connectionMode)throw Error('Connection mode mismatch');
      if(this.connectionMode==='relay'){
        this.emit('connecting',{notice:'Negotiating an end-to-end encrypted relay connection…'});
        this.connectTimer=setTimeout(()=>{if(this.active&&this.channel?.readyState!=='open')this.fail('Relay key exchange timed out. Try again.');},60000);
        this.signal({type:'relay-key',publicKey:this.relayIdentity.publicKey});return;
      }
      if(!this.connectTimer)this.connectTimer=setTimeout(()=>{if(this.active&&this.channel?.readyState!=='open')this.fail('Unable to establish a direct connection ('+this.localCandidates+' local candidates). Try Compatibility relay for up to 8 MB.');},60000);
      if(this.role==='sender'&&!this.pc.localDescription){this.emit('connecting');const offer=await this.pc.createOffer();await this.pc.setLocalDescription(offer);this.signal({type:'offer',sdp:this.pc.localDescription.sdp});}
      else if(this.role==='receiver')this.emit('connecting');
    }else if(v.type==='relay-key'&&this.connectionMode==='relay'){
      if(this.channel)throw Error('Duplicate relay key');
      const cipher=await makeRelayCipher(this.relayIdentity,v.publicKey,this.role,this.code);
      if(!this.active)return;
      this.relayVerification=cipher.verify;this.relayIdentity=null;
      this.setupChannel(new EncryptedRelayChannel(this.ws,cipher,m=>this.fail(m,false)));
      this.channel.onopen();
    }else if(v.type==='offer'&&this.role==='receiver'&&this.connectionMode==='direct'){
      await this.pc.setRemoteDescription({type:'offer',sdp:v.sdp});await this.flushIce();const answer=await this.pc.createAnswer();await this.pc.setLocalDescription(answer);this.signal({type:'answer',sdp:this.pc.localDescription.sdp});
    }else if(v.type==='answer'&&this.role==='sender'){await this.pc.setRemoteDescription({type:'answer',sdp:v.sdp});await this.flushIce();}
    else if(v.type==='ice'&&this.connectionMode==='direct'){const {type,...candidate}=v;if(this.pc.remoteDescription)await this.pc.addIceCandidate(candidate);else{if(this.pendingIce.length>=120)throw Error('Too many ICE candidates');this.pendingIce.push(candidate);}}
  }
  async flushIce(){for(const ice of this.pendingIce)await this.pc.addIceCandidate(ice);this.pendingIce=[];}
  setupChannel(channel){
    this.channel=channel;channel.binaryType='arraybuffer';channel.bufferedAmountLowThreshold=LOW;
    channel.onopen=()=>{if(!this.active)return;clearTimeout(this.timer);clearTimeout(this.connectTimer);try{const code=this.connectionMode==='relay'?this.relayVerification:verificationCode(fingerprint(this.pc.localDescription.sdp),fingerprint(this.pc.remoteDescription.sdp));this.emit('verify',{verify:code});}catch(e){this.fail(e.message);}};
    channel.onmessage=e=>{if(!this.active)return;const length=typeof e.data==='string'?e.data.length:e.data.byteLength;if(!Number.isFinite(length)||length>MAX_CONTROL||this.pending+length>1024*1024)return this.fail('Peer exceeded receive buffer limit.');this.pending+=length;this.chain=this.chain.then(()=>this.onData(e.data)).catch(err=>this.fail(err.message)).finally(()=>{this.pending-=length;});};
    channel.onclose=()=>{if(this.active&&!['cancelled','error'].includes(this.stage))this.fail('Peer disconnected before the transfer completed.');};
    channel.onerror=()=>{if(this.active)this.fail('Data channel failed.');};
  }
  control(value){if(!this.active||this.channel?.readyState!=='open')throw Error('Connection is not open');this.channel.send(JSON.stringify(value));}
  async waitFor(predicate,deadline=TIMEOUT){
    let last=Date.now();while(this.active&&!predicate()){
      if(this.paused)last=Date.now();if(Date.now()-last>deadline)throw Error('Peer stopped responding. Try again.');
      await sleep(15);
    }if(!this.active)throw Error('Transfer stopped.');
  }
  canReuse(){return this.active&&this.stage==='complete'&&this.channel?.readyState==='open';}
  checkBatch(manifest){
    if(this.connectionMode==='relay'&&(this.sessionPayload+manifest.total>RELAY_PAYLOAD_CAP||this.sessionItems+manifest.items.length>RELAY_ITEMS))throw Error('Compatibility relay session limit: 8 MiB and 32 items total. Start a new transfer or use Direct.');
    if(this.sessionItems+manifest.items.length>MAX_SESSION_ITEMS)throw Error('Session item limit reached. Start a new transfer.');
  }
  resetBatch(manifest){
    this.checkBatch(manifest);this.manifest=manifest;this.total=manifest.total;this.bytes=0;this.started=0;this.paused=false;this.lastProgress=0;
    this.current=null;this.sinks=[];this.nextIndex=0;this.ack=0;this.sent=0;this.fileVerified=false;this.batch={done:false};
    this.sessionPayload+=manifest.total;this.sessionItems+=manifest.items.length;
  }
  reportStat(outcome,bytes=0){if(this.role!=='receiver'||this.statReported)return;this.statReported=true;this.signal({type:'stat',outcome,bytes});}
  offer(items=this.items){
    if(this.role!=='sender'||!(this.stage==='verify'||this.canReuse()))throw Error('Connection is not verified');
    const manifest=validateManifest({type:'manifest',items:items.map(({name,size,kind})=>({name,size,kind}))});
    this.resetBatch(manifest);this.items=items;this.control({type:'manifest',items:manifest.items});this.emit('offered',{manifest:manifest.items});
  }
  async accept(mode){
    if(this.role!=='receiver'||this.stage!=='incoming'||this.accepting)throw Error('Nothing to accept or save selection in progress');
    const retained=this.results.reduce((n,r)=>n+(r.inMemory?r.size:0),0);
    const newMemory=this.manifest.items.reduce((n,i)=>n+(mode==='memory'||i.kind==='text'?i.size:0),0);
    if(retained+newMemory>FALLBACK_CAP)throw Error('This connection can only keep up to 64 MB in memory. Save to disk or start a new connection after saving previous files.');
    this.accepting=true;try{this.sinks=await createSinks(this.manifest.items,mode);}finally{this.accepting=false;}
    if(!this.active){await Promise.allSettled(this.sinks.map(s=>s.abort()));return;}
    this.started=Date.now();this.nextIndex=0;this.control({type:'accept'});this.emit('transfer',{started:this.started});
  }
  async sendAll(){
    this.started=Date.now();this.emit('transfer',{started:this.started});
    for(let i=0;i<this.items.length;i++){
      const item=this.items[i];this.ack=0;this.sent=0;this.index=i;this.fileVerified=false;
      const hash=makeDigest();this.control({type:'start',index:i});
      for(let offset=0;offset<item.size;){
        await this.waitFor(()=>!this.paused&&this.sent-this.ack<WINDOW&&this.channel.bufferedAmount<HIGH);
        const data=new Uint8Array(await item.blob.slice(offset,offset+MAX_CHUNK).arrayBuffer());
        if(!this.active)throw Error('Transfer stopped');
        hash.update(data);this.channel.send(makeFrame(i,offset,data));offset+=data.length;this.sent=offset;
      }
      await this.waitFor(()=>this.ack===item.size);this.control({type:'end',index:i,hash:hash.hex()});
      await this.waitFor(()=>this.fileVerified);
    }
    const batch=this.batch;this.control({type:'finish'});this.emit('checking');await this.waitFor(()=>batch.done);
  }
  async onData(data){
    if(!this.active)return;
    if(typeof data!=='string'){
      if(this.role!=='receiver'||this.stage!=='transfer'||!this.current)throw Error('File not accepted');
      const f=readFrame(data),c=this.current;
      if(f.index!==c.index||f.offset!==c.offset||c.offset+f.data.length>c.item.size)throw Error('Out-of-order or oversized file data');
      c.hash.update(f.data);await c.sink.write(f.data);c.offset+=f.data.length;this.bytes+=f.data.length;
      this.control({type:'ack',index:c.index,offset:c.offset});this.progress();return;
    }
    if(new TextEncoder().encode(data).length>MAX_CONTROL)throw Error('Oversized control message');const v=JSON.parse(data);
    if(v.type==='bye'&&this.stage==='complete'){this.stop();this.emit('complete',{notice:'Connection ended.'});return;}
    if(v.type==='cancel'){this.fail('Peer cancelled the transfer.',false);return;}
    if(v.type==='pause'){if(this.stage!=='transfer')throw Error('Unexpected pause');this.paused=true;this.emit(this.stage,{started:this.started});return;}
    if(v.type==='resume'){if(this.stage!=='transfer')throw Error('Unexpected resume');this.paused=false;this.emit(this.stage,{started:this.started});return;}
    if(this.role==='sender'){
      if(v.type==='accept'&&this.stage==='offered'){this.sendAll().catch(e=>{if(this.active)this.fail(e.message);});return;}
      if(v.type==='reject'&&this.stage==='offered'){this.fail('Receiver declined the transfer.',false);return;}
      if(v.type==='ack'&&this.stage==='transfer'&&v.index===this.index&&Number.isSafeInteger(v.offset)&&v.offset>=this.ack&&v.offset<=this.sent){this.bytes+=v.offset-this.ack;this.ack=v.offset;this.progress();return;}
      if(v.type==='verified'&&this.stage==='transfer'&&v.index===this.index&&this.ack===this.items[this.index].size){this.fileVerified=true;return;}
      if(v.type==='complete'&&this.stage==='checking'){this.batch.done=true;this.emit('complete',{started:this.started});return;}
      throw Error('Unexpected response from receiver');
    }
    if(v.type==='manifest'&&(this.stage==='verify'||this.canReuse())){const manifest=validateManifest(v);this.resetBatch(manifest);this.emit('incoming',{manifest:manifest.items,total:this.total});return;}
    if(v.type==='start'&&this.stage==='transfer'&&!this.current&&v.index===this.nextIndex&&v.index<this.manifest.items.length){this.current={index:v.index,item:this.manifest.items[v.index],sink:this.sinks[v.index],offset:0,hash:makeDigest()};return;}
    if(v.type==='end'&&this.stage==='transfer'&&this.current&&v.index===this.current.index){
      const c=this.current;if(c.offset!==c.item.size||typeof v.hash!=='string'||c.hash.hex()!==v.hash)throw Error('Final file integrity verification failed');
      const result=await c.sink.finish();this.results.push({...result,name:c.item.name,size:c.item.size,kind:c.item.kind});this.current=null;this.nextIndex++;this.control({type:'verified',index:v.index});this.emit('transfer',{started:this.started});return;
    }
    if(v.type==='finish'&&this.stage==='transfer'&&!this.current&&this.nextIndex===this.manifest.items.length){
      this.control({type:'complete'});if(this.channel.drain)await this.channel.drain();this.reportStat('complete',this.bytes);this.emit('complete',{started:this.started});return;
    }
    throw Error('Unexpected transfer message');
  }
  progress(){if(!this.lastProgress||Date.now()-this.lastProgress>=100){this.lastProgress=Date.now();this.emit('transfer',{started:this.started});}}
  togglePause(){if(this.stage!=='transfer')return;this.paused=!this.paused;this.control({type:this.paused?'pause':'resume'});this.emit(this.stage,{started:this.started});}
  reject(report=false){if(report)this.reportStat('abuse');try{this.control({type:'reject'});}catch{}this.cancel();}
  async end(){if(!this.canReuse())return;try{this.control({type:'bye'});if(this.channel.drain)await this.channel.drain();}finally{this.stop();this.emit('complete',{notice:'Connection ended.'});}}
  cancel(){if(!this.active)return;try{this.control({type:'cancel'});}catch{}this.stop();this.emit('cancelled');}
  fail(message,notify=true){if(!this.active)return;if(notify)try{this.control({type:'cancel'});}catch{}this.reportStat('failed');this.stop();this.emit('error',{error:message});}
  stop(){this.active=false;clearTimeout(this.timer);clearTimeout(this.connectTimer);try{this.ws?.close();this.channel?.close();this.pc?.close();}catch{}if(this.stage!=='complete')for(const sink of this.sinks||[])sink.abort().catch(()=>{});}
  dispose(){this.stop();}
}
const FALLBACK_CAP=64*1024*1024;
export const supportsDisk=()=>typeof window.showSaveFilePicker==='function'&&typeof window.showDirectoryPicker==='function';
export const supportsOPFS=()=>!!navigator.storage?.getDirectory;
async function availableName(dir,name){name=safeName(name);for(let n=0;n<10000;n++){const candidate=n?name+' ('+n+')':name;try{await dir.getFileHandle(candidate);}catch(e){if(e.name==='NotFoundError')return candidate;throw e;}}throw Error('Too many duplicate file names');}
function memorySink(item){const chunks=[];let result=null;return {async write(v){chunks.push(v.slice());},async finish(){const blob=new Blob(chunks,{type:item.kind==='text'?'text/plain;charset=utf-8':'application/octet-stream'});chunks.length=0;result=item.kind==='text'?{text:await blob.text(),inMemory:true}:{blob,inMemory:true};return result;},async abort(){chunks.length=0;}};}
async function writableSink(handle,localDir,actualName,mode){const writable=await handle.createWritable();let closed=false;return {async write(data){await writable.write(data);},async finish(){await writable.close();closed=true;return mode==='disk'?{saved:true,actualName}:{blob:await handle.getFile(),cleanup:()=>localDir.removeEntry(actualName)};},async abort(){if(!closed)try{await writable.abort();}catch{}if(mode==='opfs'&&!closed)try{await localDir.removeEntry(actualName);}catch{}}};}
async function createSinks(items,mode){
  const files=items.filter(i=>i.kind==='file'), fileTotal=files.reduce((a,b)=>a+b.size,0),sinks=[];
  let dir=null,single=null;
  if(mode==='disk'&&files.length){if(files.length===1)single=await window.showSaveFilePicker({suggestedName:files[0].name});else dir=await window.showDirectoryPicker({mode:'readwrite'});}
  if(mode==='opfs'&&files.length){
    const est=await navigator.storage.estimate();if(est.quota!=null&&est.usage!=null&&fileTotal>est.quota-est.usage)throw Error('Not enough browser storage. Choose a folder or smaller files.');
    const root=await navigator.storage.getDirectory();dir=await root.getDirectoryHandle('velvet-temporary',{create:true});
  }
  if(mode==='memory'&&fileTotal>FALLBACK_CAP)throw Error('This browser can only receive up to 64 MB in memory. Use local disk or browser storage.');
  try{for(const item of items){
    if(item.kind==='text'||mode==='memory'){sinks.push(memorySink(item));continue;}
    if(single){sinks.push(await writableSink(single,null,item.name,'disk'));continue;}
    const name=await availableName(dir,mode==='opfs'?crypto.randomUUID()+'-'+item.name:item.name),handle=await dir.getFileHandle(name,{create:true});
    sinks.push(await writableSink(handle,dir,name,mode));
  }return sinks;}catch(err){await Promise.allSettled(sinks.map(s=>s.abort()));throw err;}
}
export {FALLBACK_CAP};
