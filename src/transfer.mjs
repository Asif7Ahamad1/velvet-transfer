import {MAX_CHUNK,MAX_CONTROL,MAX_TEXT_BYTES,MAX_ITEMS,partitionSelection,validateManifest,makeFrame,readFrame,makeDigest,fingerprint,verificationCode,safeName} from './protocol.mjs';
import {iceSignal,candidateCategory,candidateInDescription} from './ice.mjs';
import {makeRelayIdentity,makeRelayCipher,EncryptedRelayChannel,RELAY_PAYLOAD_CAP,RELAY_ITEMS} from './relay.mjs';
const WINDOW=8*MAX_CHUNK,DIRECT_WINDOW=16*MAX_CHUNK,HIGH=512*1024,LOW=128*1024,TIMEOUT=90000,MAX_SESSION_ITEMS=1024;
export const BULK_WINDOW=2*1024*1024;
const BULK_RECEIVE_CAP=3*1024*1024,READ_AHEAD=512*1024,ACK_INTERVAL=128*1024;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const transferError=e=>e?.name==='QuotaExceededError'?'Temporary storage or device disk is full. Save completed files, free space, and reconnect for the remaining items. No cloud storage is used.':e?.message||'Transfer failed';
export async function api(path,value){const response=await fetch('/api/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});const data=await response.json().catch(()=>({error:'Service unavailable'}));if(!response.ok)throw Error(data.error||'Service unavailable');return data;}
export class Session{
  constructor(role,session,items,onUpdate){
    this.role=role;this.connectionMode=session.mode==='relay'?'relay':'direct';this.localCandidates=0;this.code=session.code;this.token=session.token;this.items=items;this.update=onUpdate;this.active=true;this.stage='pairing';this.pendingIce=[];this.chain=Promise.resolve();this.signalChain=Promise.resolve();this.pending=0;this.bytes=0;this.total=0;this.results=[];this.paused=false;this.waiters=new Map();this.verified=0;this.sent=0;this.ack=0;this.started=0;this.sessionPayload=0;this.sessionItems=0;this.batch={done:false};this.statReported=false;this.attempt=0;this.directRetryDelay=22000;this.iceTypes={};this.remoteIceTypes={};this.localIce=[];this.descriptionSent=false;this.remainingItems=[];this.queueTotal=0;this.completedGroupBytes=0;this.confirmedSaved=new Set();this.bulkSend=false;this.bulkReceive=false;this.bulkOffered=false;
  }
  emit(stage,extra={}){this.stage=stage;this.update({stage,bytes:this.bytes,total:this.total,paused:this.paused,connectionMode:this.connectionMode,results:[...this.results],canReuse:this.canReuse(),sessionPayload:this.sessionPayload,sessionItems:this.sessionItems,awaitingSave:!!this.awaitingSave,peerSaving:!!this.peerSaving,selectionTotal:this.queueTotal,selectionBytes:this.completedGroupBytes+this.bytes,queuedCount:this.remainingItems.length,queuedBytes:this.remainingItems.reduce((n,i)=>n+i.size,0),canSendNext:this.canReuse()&&this.remainingItems.length>0&&this.sessionItems<MAX_SESSION_ITEMS,confirmedSavedCount:this.confirmedSaved.size,retryAvailable:this.role==='sender'&&!!this.manifest&&(this.items.length-this.confirmedSaved.size+this.remainingItems.length>0),bulkActive:!!(this.bulkSend||this.bulkReceive),lastByteAt:this.lastByteAt||this.started,...extra});}
  async connect(){
    let ice=null;
    if(this.connectionMode==='direct'){
      ice=await api('ice',{code:this.code,token:this.token,role:this.role});
      if(!this.active)return;
      this.directIceServers=ice.iceServers;
      this.setupDirectPeer();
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
  directDiagnostic(){
    const pc=this.pc;
    return {attempt:this.attempt+1,local:{...this.iceTypes},remote:{...this.remoteIceTypes},ice:pc?.iceConnectionState||'unknown',gathering:pc?.iceGatheringState||'unknown',signaling:pc?.signalingState||'unknown',stunErrors:this.stunErrors||0};
  }
  setupDirectPeer(){
    const old=this.pc,oldChannel=this.channel;this.channel=null;this.pc=null;
    if(old){old.onicecandidate=null;old.onconnectionstatechange=null;old.ondatachannel=null;try{old.close();}catch{}}
    if(oldChannel){oldChannel.onclose=null;oldChannel.onerror=null;try{oldChannel.close();}catch{}}
    this.localCandidates=0;this.iceTypes={};this.remoteIceTypes={};this.stunErrors=0;this.pendingIce=[];this.localIce=[];this.descriptionSent=false;this.outgoingDescription='';
    const pc=this.pc=new RTCPeerConnection({iceServers:this.directIceServers||[]});
    pc.onicecandidate=e=>{
      if(!this.active||this.pc!==pc)return;
      const candidate=iceSignal(e.candidate);
      if(candidate){this.localCandidates++;const k=candidateCategory(candidate);this.iceTypes[k]=(this.iceTypes[k]||0)+1;this.publishCandidate(candidate);}
    };
    pc.onicecandidateerror=()=>{if(this.active&&this.pc===pc)this.stunErrors++;};
    pc.onconnectionstatechange=()=>{
      if(!this.active||this.pc!==pc)return;
      const state=pc.connectionState;
      if(state==='failed'){
        if(this.stage==='connecting'){if(this.role==='sender'&&this.attempt===0)this.queueDirectRetry();return;}
        this.fail('Direct connection lost. Start a new connection.');
      }else if(state==='disconnected'&&this.stage!=='connecting'){
        this.emit(this.stage,{notice:'Connection interrupted — waiting briefly…'});
        setTimeout(()=>{if(this.active&&this.pc===pc&&pc.connectionState==='disconnected')this.fail('Direct connection lost. Start a new connection.');},15000);
      }
    };
    if(this.role==='sender')this.setupChannel(pc.createDataChannel('velvet',{ordered:true}));else pc.ondatachannel=e=>{if(!this.active||this.pc!==pc||e.channel.label!=='velvet'||this.channel){e.channel.close();return;}this.setupChannel(e.channel);};
  }
  publishCandidate(candidate){
    const v={...candidate,type:'ice',attempt:this.attempt};
    if(!this.descriptionSent){if(this.localIce.length<120)this.localIce.push(v);return;}
    if(!candidateInDescription(v.candidate,this.outgoingDescription))this.signal(v);
  }
  publishDescription(type,sdp){
    this.outgoingDescription=sdp;this.signal({type,sdp,attempt:this.attempt});this.descriptionSent=true;
    for(const v of this.localIce)if(!candidateInDescription(v.candidate,sdp))this.signal(v);
    this.localIce=[];
  }
  async setAndPublishDescription(type,description){
    const pc=this.pc;await pc.setLocalDescription(description);
    if(this.attempt===1){
      // The retry gives browsers a bounded chance to finish gathering
      // before publishing full SDP, then trickles any later candidates.
      const until=Date.now()+4500;
      while(this.active&&this.pc===pc&&pc.iceGatheringState!=='complete'&&Date.now()<until)await sleep(50);
    }
    if(this.active&&this.pc===pc)this.publishDescription(type,pc.localDescription.sdp);
  }
  scheduleDirectDeadline(){
    clearTimeout(this.connectTimer);
    const ms=this.role==='sender'&&this.attempt===0?this.directRetryDelay:60000;
    this.connectTimer=setTimeout(()=>{
      if(!this.active||this.channel?.readyState==='open'||this.stage!=='connecting')return;
      if(this.role==='sender'&&this.attempt===0)this.queueDirectRetry();
      else this.fail('No direct network path after '+(this.attempt+1)+' attempt(s). Both devices must allow peer-to-peer WebRTC.');
    },ms);
  }
  queueDirectRetry(){
    if(this.retryQueued)return;this.retryQueued=true;
    this.signalChain=this.signalChain.then(()=>this.retryDirect()).catch(err=>this.fail(err.message)).finally(()=>{this.retryQueued=false;});
  }
  async retryDirect(){
    if(!this.active||this.role!=='sender'||this.attempt!==0||this.stage!=='connecting'||this.channel?.readyState==='open')return;
    this.attempt=1;this.setupDirectPeer();this.emit('connecting',{notice:'Trying a fresh direct peer connection. No file data goes through the server.'});
    await this.setAndPublishDescription('offer',await this.pc.createOffer());this.scheduleDirectDeadline();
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
      this.emit('connecting',{notice:'Negotiating a direct peer-to-peer connection…'});
      if(this.role==='sender'&&!this.pc.localDescription)await this.setAndPublishDescription('offer',await this.pc.createOffer());
      this.scheduleDirectDeadline();
    }else if(v.type==='relay-key'&&this.connectionMode==='relay'){
      if(this.channel)throw Error('Duplicate relay key');
      const cipher=await makeRelayCipher(this.relayIdentity,v.publicKey,this.role,this.code);
      if(!this.active)return;
      this.relayVerification=cipher.verify;this.relayIdentity=null;
      this.setupChannel(new EncryptedRelayChannel(this.ws,cipher,m=>this.fail(m,false)));
      this.channel.onopen();
    }else if(v.type==='offer'&&this.role==='receiver'&&this.connectionMode==='direct'){
      const attempt=v.attempt??0;
      if(this.stage!=='connecting'||attempt<this.attempt)return;
      if(attempt===1&&this.attempt===0){this.attempt=1;this.setupDirectPeer();this.emit('connecting',{notice:'Trying a fresh direct peer connection…'});}
      if(attempt!==this.attempt||this.pc.remoteDescription)throw Error('Invalid direct offer');
      this.recordRemoteDescription(v.sdp);
      await this.pc.setRemoteDescription({type:'offer',sdp:v.sdp});await this.flushIce();
      await this.setAndPublishDescription('answer',await this.pc.createAnswer());this.scheduleDirectDeadline();
    }else if(v.type==='answer'&&this.role==='sender'&&this.connectionMode==='direct'){
      if((v.attempt??0)!==this.attempt||this.stage!=='connecting')return;
      this.recordRemoteDescription(v.sdp);
      await this.pc.setRemoteDescription({type:'answer',sdp:v.sdp});await this.flushIce();
    }else if(v.type==='ice'&&this.connectionMode==='direct'){
      if((v.attempt??0)!==this.attempt)return;
      const {type,attempt,...candidate}=v;const k=candidateCategory(candidate);this.remoteIceTypes[k]=(this.remoteIceTypes[k]||0)+1;
      if(this.pc.remoteDescription)await this.pc.addIceCandidate(candidate);else{if(this.pendingIce.length>=120)throw Error('Too many ICE candidates');this.pendingIce.push(candidate);}
    }
  }
  recordRemoteDescription(sdp){for(const line of sdp.split(/\r?\n/)){if(!line.startsWith('a=candidate:'))continue;const k=candidateCategory(line.slice(2));this.remoteIceTypes[k]=(this.remoteIceTypes[k]||0)+1;}}
  async flushIce(){for(const ice of this.pendingIce)await this.pc.addIceCandidate(ice);this.pendingIce=[];}
  setupChannel(channel){
    this.channel=channel;channel.binaryType='arraybuffer';channel.bufferedAmountLowThreshold=LOW;channel.onbufferedamountlow=()=>this.wakeTransfer();
    channel.onopen=()=>{if(!this.active||this.channel!==channel)return;clearTimeout(this.timer);clearTimeout(this.connectTimer);try{const code=this.connectionMode==='relay'?this.relayVerification:verificationCode(fingerprint(this.pc.localDescription.sdp),fingerprint(this.pc.remoteDescription.sdp));this.emit('verify',{verify:code});}catch(e){this.fail(e.message);}};
    channel.onmessage=e=>{if(!this.active||this.channel!==channel)return;const length=typeof e.data==='string'?e.data.length:e.data.byteLength;if(!Number.isFinite(length)||length>MAX_CONTROL||this.pending+length>(this.bulkReceive?BULK_RECEIVE_CAP:1024*1024))return this.fail('Peer exceeded receive buffer limit.');this.pending+=length;this.chain=this.chain.then(()=>this.onData(e.data)).catch(err=>this.fail(transferError(err))).finally(()=>{this.pending-=length;});};
    channel.onclose=()=>{if(!this.active||this.channel!==channel)return;if(this.connectionMode==='direct'&&this.stage==='connecting'){if(this.role==='sender'&&this.attempt===0)this.queueDirectRetry();return;}if(!['cancelled','error'].includes(this.stage))this.fail('Peer disconnected before the transfer completed.');};
    channel.onerror=()=>{if(!this.active||this.channel!==channel)return;if(this.connectionMode==='direct'&&this.stage==='connecting'){if(this.role==='sender'&&this.attempt===0)this.queueDirectRetry();return;}this.fail('Data channel failed.');};
  }
  control(value){if(!this.active||this.channel?.readyState!=='open')throw Error('Connection is not open');this.channel.send(JSON.stringify(value));}
  wakeTransfer(){this.transferWake?.();}
  async waitFor(predicate,deadline=TIMEOUT){
    let last=Date.now(),ack=this.ack;
    while(this.active&&!predicate()){
      if(this.paused||this.peerSaving||this.ack!==ack){last=Date.now();ack=this.ack;}
      if(Date.now()-last>deadline)throw Error('Peer stopped responding. Try again.');
      // ACKs and low-buffer events wake immediately; the timer is a fallback for browsers
      // that miss a bufferedamountlow event (and for the encrypted relay).
      await new Promise(resolve=>{const timer=setTimeout(done,50);const self=this;function done(){clearTimeout(timer);if(self.transferWake===done)self.transferWake=null;resolve();}this.transferWake=done;});
    }if(!this.active)throw Error('Transfer stopped.');
  }
  canReuse(){return this.active&&this.stage==='complete'&&this.channel?.readyState==='open';}
  checkBatch(manifest){
    if(this.connectionMode==='relay'&&(this.sessionPayload+manifest.total>RELAY_PAYLOAD_CAP||this.sessionItems+manifest.items.length>RELAY_ITEMS))throw Error('Compatibility relay session limit: 8 MiB and 32 items total. Start a new transfer or use Direct.');
    if(this.sessionItems+manifest.items.length>MAX_SESSION_ITEMS)throw Error('Session item limit reached. Start a new transfer.');
  }
  resetBatch(manifest){
    this.checkBatch(manifest);this.manifest=manifest;this.total=manifest.total;this.bytes=0;this.started=0;this.paused=false;this.lastProgress=0;this.lastByteAt=0;this.lastProgressBytes=0;
    this.current=null;this.sinks=[];this.nextIndex=0;this.awaitingSave=null;this.peerSaving=false;this.saveMode=null;this.ack=0;this.sent=0;this.fileVerified=false;this.awaitingVerificationIndex=null;this.confirmedSaved=new Set();this.bulkOffered=false;this.bulkSend=false;this.bulkReceive=false;this.batch={done:false};
    this.sessionPayload+=manifest.total;this.sessionItems+=manifest.items.length;
  }
  reportStat(outcome,bytes=0){if(this.role!=='receiver'||this.statReported)return;this.statReported=true;this.signal({type:'stat',outcome,bytes});}
  offer(items=this.items,continuation=false){
    if(this.role!=='sender'||!(this.stage==='verify'||this.canReuse()))throw Error('Connection is not verified');
    if(this.sessionItems>=MAX_SESSION_ITEMS)throw Error('Session item limit reached. Pair again for remaining files.');
    // Only direct sessions can queue multiple bounded groups; relay ceilings are immutable.
    const {batch,rest}=this.connectionMode==='direct'?partitionSelection(items,Math.min(MAX_ITEMS,MAX_SESSION_ITEMS-this.sessionItems)):{batch:items,rest:[]};
    const manifest=validateManifest({type:'manifest',items:batch.map(({name,size,kind})=>({name,size,kind}))});
    this.checkBatch(manifest);if(continuation)this.completedGroupBytes+=this.total;else{this.completedGroupBytes=0;this.queueTotal=manifest.total+rest.reduce((n,i)=>n+i.size,0);}
    this.resetBatch(manifest);this.items=batch;this.remainingItems=rest;this.bulkOffered=this.connectionMode==='direct';
    this.control({type:'manifest',items:manifest.items,...(this.bulkOffered?{bulk:1}:{})});this.emit('offered',{manifest:manifest.items});
  }
  offerNext(){if(!this.remainingItems.length)throw Error('No queued files');this.offer(this.remainingItems,true);}
  retryItems(){return [...this.items.filter((_,i)=>!this.confirmedSaved.has(i)),...this.remainingItems];}
  async accept(mode){
    if(this.role!=='receiver'||this.stage!=='incoming'||this.accepting)throw Error('Nothing to accept or save selection in progress');
    const retained=this.results.reduce((n,r)=>n+(r.inMemory?r.size:0),0);
    const newMemory=this.manifest.items.reduce((n,i)=>n+(mode==='memory'||i.kind==='text'?i.size:0),0);
    if(retained+newMemory>FALLBACK_CAP)throw Error('This connection can only keep up to 64 MB in memory. Save to disk or start a new connection after saving previous files.');
    this.accepting=true;try{this.sinks=await createSinks(this.manifest.items,mode);this.saveMode=mode;}finally{this.accepting=false;}
    if(!this.active){await Promise.allSettled(this.sinks.map(s=>s.abort()));return;}
    this.started=Date.now();this.nextIndex=0;this.bulkReceive=this.bulkOffered&&this.connectionMode==='direct';this.control({type:'accept',...(this.bulkReceive?{bulk:1}:{})});this.emit('transfer',{started:this.started});
  }
  async sendAll(){
    this.started=Date.now();this.emit('transfer',{started:this.started});
    for(let i=0;i<this.items.length;i++){
      const item=this.items[i];this.ack=0;this.sent=0;this.index=i;this.fileVerified=false;
      const hash=makeDigest();this.control({type:'start',index:i});
      let offset=0;
      const window=this.bulkSend?BULK_WINDOW:this.connectionMode==='direct'?DIRECT_WINDOW:WINDOW,high=this.bulkSend?BULK_WINDOW:HIGH;
      const ready=len=>!this.paused&&this.sent-this.ack+len<=window&&this.channel.bufferedAmount<high;
      while(offset<item.size){
        await this.waitFor(()=>ready(Math.min(MAX_CHUNK,item.size-offset)));
        const blockSize=Math.min(this.bulkSend?READ_AHEAD:MAX_CHUNK,item.size-offset);
        const block=new Uint8Array(await item.blob.slice(offset,offset+blockSize).arrayBuffer());
        if(block.byteLength!==blockSize)throw Error('Source file changed or could not be read');
        for(let j=0;j<block.length;){
          const data=block.subarray(j,Math.min(j+MAX_CHUNK,block.length));
          await this.waitFor(()=>ready(data.length));
          if(!this.active)throw Error('Transfer stopped');
          hash.update(data);this.channel.send(makeFrame(i,offset,data));offset+=data.length;j+=data.length;this.sent=offset;
        }
      }
      await this.waitFor(()=>this.ack===item.size);this.awaitingVerificationIndex=i;this.control({type:'end',index:i,hash:hash.hex()});
      await this.waitFor(()=>this.fileVerified&&!this.peerSaving);this.awaitingVerificationIndex=null;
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
      if(!this.bulkReceive||c.offset===c.item.size||c.offset-c.lastAck>=ACK_INTERVAL){this.control({type:'ack',index:c.index,offset:c.offset});c.lastAck=c.offset;}this.progress();return;
    }
    if(new TextEncoder().encode(data).length>MAX_CONTROL)throw Error('Oversized control message');const v=JSON.parse(data);
    if(v.type==='bye'&&this.stage==='complete'){this.stop();this.emit('complete',{notice:'Connection ended.'});return;}
    if(v.type==='cancel'){this.fail('Peer cancelled the transfer.',false);return;}
    if(v.type==='pause'){if(this.stage!=='transfer')throw Error('Unexpected pause');this.paused=true;if(this.role==='sender'&&v.reason==='saving')this.peerSaving=true;this.wakeTransfer();this.emit(this.stage,{started:this.started});return;}
    if(v.type==='resume'){if(this.stage!=='transfer')throw Error('Unexpected resume');this.paused=false;this.peerSaving=false;this.wakeTransfer();this.emit(this.stage,{started:this.started});return;}
    if(this.role==='sender'){
      if(v.type==='accept'&&this.stage==='offered'){this.bulkSend=this.bulkOffered&&this.connectionMode==='direct'&&v.bulk===1;this.sendAll().catch(e=>{if(this.active)this.fail(e.message);});return;}
      if(v.type==='reject'&&this.stage==='offered'){this.fail('Receiver declined the transfer.',false);return;}
      if(v.type==='ack'&&this.stage==='transfer'&&v.index===this.index&&Number.isSafeInteger(v.offset)&&v.offset>=this.ack&&v.offset<=this.sent){this.bytes+=v.offset-this.ack;this.ack=v.offset;this.wakeTransfer();this.progress();return;}
      if(v.type==='verified'&&this.stage==='transfer'&&v.index===this.index&&v.index===this.awaitingVerificationIndex&&this.ack===this.items[this.index].size){this.fileVerified=true;if(v.saved===true&&this.items[this.index].kind==='file')this.confirmedSaved.add(v.index);this.wakeTransfer();return;}
      if(v.type==='complete'&&this.stage==='checking'){this.batch.done=true;this.wakeTransfer();this.emit('complete',{started:this.started});return;}
      throw Error('Unexpected response from receiver');
    }
    if(v.type==='manifest'&&(this.stage==='verify'||this.canReuse())){const manifest=validateManifest(v);this.resetBatch(manifest);this.bulkOffered=this.connectionMode==='direct'&&v.bulk===1;this.emit('incoming',{manifest:manifest.items,total:this.total});return;}
    if(v.type==='start'&&this.stage==='transfer'&&!this.current&&!this.awaitingSave&&v.index===this.nextIndex&&v.index<this.manifest.items.length){
      const sink=this.sinks[v.index];await sink.open?.();if(!this.active){await sink.abort();return;}
      this.current={index:v.index,item:this.manifest.items[v.index],sink,offset:0,lastAck:0,hash:makeDigest()};return;
    }
    if(v.type==='end'&&this.stage==='transfer'&&this.current&&v.index===this.current.index){
      const c=this.current;if(c.offset!==c.item.size||typeof v.hash!=='string'||c.hash.hex()!==v.hash)throw Error('Final file integrity verification failed');
      const result=await c.sink.finish();this.results.push({...result,name:c.item.name,size:c.item.size,kind:c.item.kind});this.current=null;this.nextIndex++;
      if(this.saveMode==='rolling'&&c.item.kind==='file'){
        // Keep only one verified staged file. Stop the sender before its next file,
        // and retain this copy until the recipient explicitly confirms the download.
        this.awaitingSave={index:v.index,resultIndex:this.results.length-1};this.paused=true;
        this.control({type:'pause',reason:'saving'});this.emit('transfer',{started:this.started});return;
      }
      this.control({type:'verified',index:v.index,saved:result.saved===true});this.emit('transfer',{started:this.started});return;
    }
    if(v.type==='finish'&&this.stage==='transfer'&&!this.current&&!this.awaitingSave&&this.nextIndex===this.manifest.items.length){
      this.control({type:'complete'});if(this.channel.drain)await this.channel.drain();this.reportStat('complete',this.bytes);this.emit('complete',{started:this.started});return;
    }
    throw Error('Unexpected transfer message');
  }
  async confirmSaved(){
    if(!this.active||!this.awaitingSave||this.confirmingSave)throw Error('No staged file awaiting confirmation');
    this.confirmingSave=true;
    try{
      const {index,resultIndex}=this.awaitingSave,r=this.results[resultIndex];
      await r.cleanup();
      this.results[resultIndex]={name:r.name,size:r.size,kind:r.kind,saved:true,confirmedDownload:true};
      this.awaitingSave=null;this.paused=false;
      if(this.active){this.control({type:'resume'});this.control({type:'verified',index,saved:true});this.emit('transfer',{started:this.started});}
    }finally{this.confirmingSave=false;}
  }
  progress(){if(this.bytes!==this.lastProgressBytes){this.lastProgressBytes=this.bytes;this.lastByteAt=Date.now();}if(!this.lastProgress||Date.now()-this.lastProgress>=100){this.lastProgress=Date.now();this.emit('transfer',{started:this.started});}}
  togglePause(){if(this.stage!=='transfer'||this.awaitingSave||this.peerSaving)return;this.paused=!this.paused;this.control({type:this.paused?'pause':'resume'});this.wakeTransfer();this.emit(this.stage,{started:this.started});}
  reject(report=false){if(report)this.reportStat('abuse');try{this.control({type:'reject'});}catch{}this.cancel();}
  async end(){if(!this.canReuse())return;try{this.control({type:'bye'});if(this.channel.drain)await this.channel.drain();}finally{this.stop();this.emit('complete',{notice:'Connection ended.'});}}
  cancel(){if(!this.active)return;try{this.control({type:'cancel'});}catch{}this.stop();this.emit('cancelled');}
  fail(message,notify=true){if(!this.active)return;if(notify)try{this.control({type:'cancel'});}catch{}this.reportStat('failed');const diagnostic=this.connectionMode==='direct'?this.directDiagnostic():undefined;this.stop();this.emit('error',{error:message,diagnostic});}
  stop(){this.active=false;this.wakeTransfer();clearTimeout(this.timer);clearTimeout(this.connectTimer);try{this.ws?.close();this.channel?.close();this.pc?.close();}catch{}if(this.stage!=='complete')for(const sink of this.sinks||[])sink.abort().catch(()=>{});}
  dispose(){this.stop();}
}
const FALLBACK_CAP=64*1024*1024;
export const supportsDisk=(count=0)=>typeof window.showDirectoryPicker==='function'||(count<=1&&typeof window.showSaveFilePicker==='function');
export const supportsOPFS=()=>!!navigator.storage?.getDirectory&&typeof globalThis.FileSystemFileHandle?.prototype?.createWritable==='function';
async function availableName(dir,name){name=safeName(name);for(let n=0;n<10000;n++){const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';const candidate=n?stem+' ('+n+')'+ext:name;try{await dir.getFileHandle(candidate);}catch(e){if(e.name==='NotFoundError')return candidate;throw e;}}throw Error('Too many duplicate file names');}
function memorySink(item){const chunks=[];let result=null;return {async write(v){chunks.push(v.slice());},async finish(){const blob=new Blob(chunks,{type:item.kind==='text'?'text/plain;charset=utf-8':'application/octet-stream'});chunks.length=0;result=item.kind==='text'?{text:await blob.text(),inMemory:true}:{blob,inMemory:true};return result;},async abort(){chunks.length=0;}};}
const WRITE_BATCH=256*1024;
async function writableSink(handle,localDir,actualName,mode){
  let writable,closed=false,aborted=false,used=0,buffer=new Uint8Array(WRITE_BATCH);
  try{writable=await handle.createWritable();}catch(e){if(mode==='opfs')await localDir.removeEntry(actualName).catch(()=>{});throw e;}
  async function flush(){if(used){await writable.write(buffer.subarray(0,used));used=0;}}
  return {async write(data){if(aborted)throw Error('Transfer stopped');buffer.set(data,used);used+=data.length;if(used>=WRITE_BATCH-MAX_CHUNK+1)await flush();},
    async finish(){if(aborted)throw Error('Transfer stopped');await flush();await writable.close();closed=true;buffer=null;
      return mode==='disk'?{saved:true,actualName,location:localDir?.name||'Selected destination'}:{blob:await handle.getFile(),cleanup:()=>localDir.removeEntry(actualName)};},
    async abort(){aborted=true;if(!closed)try{await writable.abort();}catch{}if(mode==='opfs'&&!closed)try{await localDir.removeEntry(actualName);}catch{}buffer=null;}};
}
export async function browserCapacity(){
  try{const est=await navigator.storage.estimate();return Number.isFinite(est.quota)&&Number.isFinite(est.usage)?Math.max(0,est.quota-est.usage):null;}catch{return null;}
}
async function requireCapacity(bytes,rolling){
  const free=await browserCapacity();
  if(free!==null&&bytes>free)throw Error(rolling?'The largest file exceeds available browser storage. Free space or choose a device folder on a supported browser.':'Not enough temporary browser storage for the full batch. Choose one-file-at-a-time Downloads or a device folder.');
}
async function createSinks(items,mode){
  if(!['disk','opfs','rolling','memory'].includes(mode))throw Error('Invalid save destination');
  const files=items.filter(i=>i.kind==='file'),fileTotal=files.reduce((a,b)=>a+b.size,0),sinks=[];
  let dir=null,single=null;
  if(mode==='disk'&&files.length){
    if(files.length===1&&typeof window.showSaveFilePicker==='function')single=await window.showSaveFilePicker({suggestedName:files[0].name,startIn:'downloads'});
    else if(typeof window.showDirectoryPicker==='function')dir=await window.showDirectoryPicker({mode:'readwrite',startIn:'downloads'});
    else throw Error('This browser cannot select a folder for multiple files. Choose Downloads instead.');
  }
  if((mode==='opfs'||mode==='rolling')&&files.length){
    await requireCapacity(mode==='rolling'?Math.max(...files.map(f=>f.size)):fileTotal,mode==='rolling');
    const root=await navigator.storage.getDirectory();dir=await root.getDirectoryHandle('velvet-temporary',{create:true});
  }
  if(mode==='memory'&&fileTotal>FALLBACK_CAP)throw Error('This browser can only receive up to 64 MB in memory. Use local disk or browser storage.');
  for(const item of items){
    if(item.kind==='text'||mode==='memory'){sinks.push(memorySink(item));continue;}
    // Allocate only the current file. Never open hundreds of writers at once.
    let sink=null,aborted=false;
    sinks.push({async open(){
      if(aborted)throw Error('Transfer stopped');
      const temp=mode==='opfs'||mode==='rolling';
      if(temp)await requireCapacity(item.size,mode==='rolling');
      const name=single?item.name:await availableName(dir,temp?crypto.randomUUID()+'-'+item.name:item.name);
      if(aborted)throw Error('Transfer stopped');
      const handle=single||await dir.getFileHandle(name,{create:true});
      sink=await writableSink(handle,dir,name,temp?'opfs':'disk');
      if(aborted){await sink.abort();throw Error('Transfer stopped');}
    },write:data=>sink.write(data),finish:()=>sink.finish(),async abort(){aborted=true;await sink?.abort();}});
  }
  return sinks;
}
export {FALLBACK_CAP};
