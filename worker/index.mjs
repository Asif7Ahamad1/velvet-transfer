import {DurableObject} from 'cloudflare:workers';
import {randomCode,randomToken,hashToken,isCode,isToken,validateSignal,allowedOrigin,descriptionAttempt} from './security.mjs';
import {RELAY_PAYLOAD_CAP,RELAY_DAILY_CAP,RELAY_FRAME_CAP,relayBudgetAllowed} from '../src/relay.mjs';
const TEN_MIN=600000, SESSION_MS=12*60*60*1000, STUN=[{urls:'stun:stun.cloudflare.com:3478'}];
const headers={'x-robots-tag':'noindex, nofollow','cache-control':'no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
const fail=(error,status=400)=>json({error},status);
async function body(request,limit=8192){
  const n=Number(request.headers.get('content-length')||0);if(n>limit)throw Error('Request too large');
  const reader=request.body?.getReader();if(!reader)throw Error('Missing body');
  const chunks=[];let length=0;
  try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>limit){await reader.cancel();throw Error('Request too large');}chunks.push(r.value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(length);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}
  const v=JSON.parse(new TextDecoder().decode(bytes));if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid body');return v;
}
async function captcha(env,token){
  if(!env.TURNSTILE_SECRET)return env.REQUIRE_CAPTCHA!=='true';
  if(typeof token!=='string'||token.length>2048||!token)return false;
  try{const result=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token})});const v=await result.json();return v.success===true&&(!env.APP_HOST||v.hostname===env.APP_HOST)&&v.action==='pair';}catch{return false;}
}
const securityHeaders=(response,env,url)=>{const h=new Headers(response.headers);
  if(url.pathname!=='/'&&h.get('content-type')?.includes('text/html'))h.set('x-robots-tag','noindex, nofollow');
  h.set('x-content-type-options','nosniff');h.set('referrer-policy','no-referrer');h.set('x-frame-options','DENY');h.set('permissions-policy','camera=(), microphone=(), geolocation=()');
  h.set('content-security-policy',`default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' wss: https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
  if(env.APP_HOST)h.set('strict-transport-security','max-age=31536000');return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h});};
const directory=env=>env.PAIRS.get(env.PAIRS.idFromName('velvet-directory-v1'));
export default {
  async fetch(request,env){
    const u=new URL(request.url);const p=u.pathname;
    try{
      if(!p.startsWith('/api/'))return securityHeaders(await env.ASSETS.fetch(request),env,u);
      if(env.APP_HOST&&u.hostname!==env.APP_HOST)return fail('Unknown host',403);
      const local=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
      const productionReady=local||Boolean(env.APP_HOST&&env.RATE_SALT?.length>=32&&env.TURNSTILE_SECRET&&env.TURNSTILE_SITE_KEY);
      if(p==='/api/config'&&request.method==='GET')return json({captchaSiteKey:env.TURNSTILE_SITE_KEY||'',captchaRequired:!local||env.REQUIRE_CAPTCHA==='true'||!!env.TURNSTILE_SECRET,turn:env.ENABLE_TURN==='true',storage:'none',relay:true,relayFileCap:RELAY_PAYLOAD_CAP,relayDailyWireCap:RELAY_DAILY_CAP});
      if(!productionReady)return fail('Public security configuration is incomplete',503);
      if(!allowedOrigin(request.headers.get('origin'),u.origin))return fail('Origin denied',403);
      const ip=request.headers.get('CF-Connecting-IP')||'local', key=hashToken((env.RATE_SALT||'local-dev-only')+'|'+ip);
      if(p==='/api/create'||p==='/api/join'){
        if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return fail('Expected JSON POST',405);
        const rate=await directory(env).fetch('https://internal/rate',{method:'POST',body:JSON.stringify({key,kind:p.endsWith('create')?'create':'join'})});if(!rate.ok)return rate;
        const v=await body(request);
        if(!await captcha(env,v.captcha))return fail('Security verification required. Try the CAPTCHA again.',403);
        return directory(env).fetch('https://internal'+p,{method:'POST',body:JSON.stringify({code:v.code,key:v.key,mode:v.mode})});
      }
      if(p==='/api/socket'&&request.headers.get('upgrade')?.toLowerCase()==='websocket'){
        const code=u.searchParams.get('room'),role=u.searchParams.get('role');
        const protocols=(request.headers.get('sec-websocket-protocol')||'').split(',').map(s=>s.trim());
        const token=protocols.find(s=>s.startsWith('auth.'))?.slice(5);
        if(!isCode(code)||!['sender','receiver'].includes(role)||!isToken(token)||!protocols.includes('velvet.v1'))return fail('Invalid session',403);
        const rate=await directory(env).fetch('https://internal/rate',{method:'POST',body:JSON.stringify({key,kind:'socket'})});if(!rate.ok)return rate;
        return directory(env).fetch('https://internal/socket?room='+code+'&role='+role,{headers:{upgrade:'websocket','x-auth-hash':hashToken(token),'sec-websocket-protocol':'velvet.v1'}});
      }
      if(p==='/api/ice'&&request.method==='POST'){
        const v=await body(request);if(!isCode(v.code)||!isToken(v.token)||!['sender','receiver'].includes(v.role))return fail('Invalid session',403);
        const auth=await directory(env).fetch('https://internal/ice',{method:'POST',body:JSON.stringify({code:v.code,role:v.role,tokenHash:hashToken(v.token)})});
        if(!auth.ok)return auth;
        if(env.ENABLE_TURN==='true'&&env.TURN_KEY_ID&&env.TURN_KEY_TOKEN){
          try{const r=await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(env.TURN_KEY_ID)+'/credentials/generate-ice-servers',{method:'POST',headers:{authorization:'Bearer '+env.TURN_KEY_TOKEN,'content-type':'application/json'},body:JSON.stringify({ttl:3600})});if(r.ok){const data=await r.json();if(Array.isArray(data.iceServers))return json({iceServers:data.iceServers,relayEnabled:true});}}catch{}
        }
        return json({iceServers:STUN,relayEnabled:false});
      }
      if(p==='/api/admin'&&request.method==='POST'){
        const v=await body(request);
        const rate=await directory(env).fetch('https://internal/rate',{method:'POST',body:JSON.stringify({key,kind:'admin'})});if(!rate.ok)return rate;
        if(!env.ADMIN_TOKEN||(!local&&env.ADMIN_TOKEN.length<32)||typeof v.token!=='string'||v.token.length>128||hashToken(v.token)!==hashToken(env.ADMIN_TOKEN))return fail('Access denied',403);
        return directory(env).fetch('https://internal/admin');
      }
      return fail('Not found',404);
    }catch{return fail('Invalid request or service unavailable',400);}
  },
  async scheduled(_event,env){await directory(env).fetch('https://internal/cleanup',{method:'POST'});}
};
export class PairDirectory extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, sender TEXT NOT NULL, receiver TEXT, invite TEXT NOT NULL, expires INTEGER NOT NULL, paired INTEGER NOT NULL DEFAULT 0, reported INTEGER NOT NULL DEFAULT 0, ice_s INTEGER NOT NULL DEFAULT 0, ice_r INTEGER NOT NULL DEFAULT 0)');
    const columns=this.sql.exec('PRAGMA table_info(rooms)').toArray().map(c=>c.name);
    if(!columns.includes('relay'))this.sql.exec('ALTER TABLE rooms ADD COLUMN relay INTEGER NOT NULL DEFAULT 0');
    if(!columns.includes('relay_bytes'))this.sql.exec('ALTER TABLE rooms ADD COLUMN relay_bytes INTEGER NOT NULL DEFAULT 0');
    if(!columns.includes('relay_messages'))this.sql.exec('ALTER TABLE rooms ADD COLUMN relay_messages INTEGER NOT NULL DEFAULT 0');
    this.sql.exec('CREATE TABLE IF NOT EXISTS relay_budget (day TEXT PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0, messages INTEGER NOT NULL DEFAULT 0)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rates (k TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS totals (id INTEGER PRIMARY KEY CHECK(id=1), created INTEGER NOT NULL DEFAULT 0, paired INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, abuse INTEGER NOT NULL DEFAULT 0)');
    this.sql.exec('INSERT OR IGNORE INTO totals(id) VALUES(1)');
  }
  room(code){return this.sql.exec('SELECT * FROM rooms WHERE code=? AND expires>?',code,Date.now()).toArray()[0];}
  roleSockets(code,role){return this.ctx.getWebSockets(code).filter(s=>s.deserializeAttachment()?.role===role&&s.readyState===1);}
  send(ws,msg){try{ws.send(JSON.stringify(msg));}catch{}}
  cleanup(){const now=Date.now();this.sql.exec('DELETE FROM rates WHERE until<=?',now);this.sql.exec('DELETE FROM rooms WHERE expires<=?',now);this.sql.exec('DELETE FROM relay_budget WHERE day<?',new Date(now-3*86400000).toISOString().slice(0,10));}
  async fetch(request){
    const u=new URL(request.url),p=u.pathname;
    try{
      if(p==='/cleanup'){this.cleanup();return json({ok:true});}
      if(p==='/rate'){const {key,kind}=await request.json();if(!/^[0-9a-f]{64}$/.test(key)||!['create','join','admin','socket'].includes(kind))return fail('Invalid limit');
        const now=Date.now(),k=kind+':'+key,limit={create:8,join:16,admin:5,socket:32}[kind];
        this.cleanup();
        const record=this.sql.exec('SELECT count,until FROM rates WHERE k=?',k).toArray()[0];
        if(record&&record.count>=limit)return fail('Too many attempts. Wait 10 minutes.',429);
        if(!record&&this.sql.exec('SELECT count(*) n FROM rates').one().n>=10000)return fail('Service busy. Try later.',429);
        this.sql.exec('INSERT INTO rates(k,count,until) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET count=count+1',k,now+TEN_MIN);return json({ok:true});
      }
      if(p==='/api/create'){
        const v=await request.json(), mode=v.mode??'direct';if(!['direct','relay'].includes(mode))return fail('Invalid connection mode');
        this.cleanup();if(this.sql.exec('SELECT count(*) n FROM rooms').one().n>=300)return fail('Service busy. Try later.',503);
        let code=randomCode();while(this.sql.exec('SELECT code FROM rooms WHERE code=?',code).toArray().length)code=randomCode();
        const token=randomToken(),invite=randomToken(),expires=Date.now()+TEN_MIN;
        this.sql.exec('INSERT INTO rooms(code,sender,invite,expires,relay) VALUES(?,?,?,?,?)',code,hashToken(token),hashToken(invite),expires,mode==='relay'?1:0);
        this.sql.exec('UPDATE totals SET created=created+1 WHERE id=1');return json({code,token,invite,expires,mode});
      }
      if(p==='/api/join'){
        const {code,key}=await request.json();const room=isCode(code)&&this.room(code);
        if(!room||room.receiver||room.paired||key!==undefined&&(!isToken(key)||hashToken(key)!==room.invite))return fail('Room unavailable. Check the code or start a new transfer.',404);
        if(!this.roleSockets(code,'sender').length)return fail('Sender is not connected. Try again.',409);
        const token=randomToken();this.sql.exec('UPDATE rooms SET receiver=? WHERE code=?',hashToken(token),code);return json({code,token,expires:room.expires,mode:room.relay?'relay':'direct'});
      }
      if(p==='/ice'){
        const {code,role,tokenHash}=await request.json();const r=this.room(code);if(!r||r[role]!==tokenHash||!['sender','receiver'].includes(role))return fail('Invalid session',403);
        const col=role==='sender'?'ice_s':'ice_r';if(r[col]>=2)return fail('ICE credential request limit reached',429);
        this.sql.exec('UPDATE rooms SET '+col+'='+col+'+1 WHERE code=?',code);return json({ok:true});
      }
      if(p==='/socket'){
        const code=u.searchParams.get('room'),role=u.searchParams.get('role'),r=this.room(code);
        if(!r||!['sender','receiver'].includes(role)||r[role]!==request.headers.get('x-auth-hash')||this.roleSockets(code,role).length||(r.relay&&r.paired))return fail('Invalid or already connected session',403);
        const pair=new WebSocketPair(),client=pair[0],server=pair[1];
        server.serializeAttachment({code,role,count:0,window:Date.now(),total:0,offered:false,descriptionAttempt:-1,relayKey:false});this.ctx.acceptWebSocket(server,[code]);
        this.send(server,{type:'connected',role});
        const other=this.roleSockets(code,role==='sender'?'receiver':'sender');
        if(other.length){this.sql.exec('UPDATE rooms SET paired=1,expires=? WHERE code=?',Date.now()+(r.relay?30*60*1000:SESSION_MS),code);if(!r.paired)this.sql.exec('UPDATE totals SET paired=paired+1 WHERE id=1');this.send(server,{type:'ready',mode:r.relay?'relay':'direct'});for(const s of other)this.send(s,{type:'ready',mode:r.relay?'relay':'direct'});}
        return new Response(null,{status:101,webSocket:client,headers:{'sec-websocket-protocol':'velvet.v1'}});
      }
      if(p==='/admin'){
        this.cleanup();return json({activeRooms:this.sql.exec('SELECT count(*) n FROM rooms').one().n,activeConnections:this.ctx.getWebSockets().filter(s=>s.readyState===1).length,...this.sql.exec('SELECT created,paired,done,failed,bytes,abuse FROM totals WHERE id=1').one(),cloudFileBytes:0,cloudFileQuota:0,stats:'Client-reported outcomes, not verified billing data'});
      }
      return fail('Not found',404);
    }catch{return fail('Request rejected',400);}
  }
  webSocketMessage(ws,message){
    let a=ws.deserializeAttachment(),r=this.room(a.code);
    if(!r||!r.paired){ws.close(1008,'Invalid signaling');return;}
    if(typeof message!=='string'){this.forwardRelay(ws,message,a,r);return;}
    if(message.length>32000){ws.close(1008,'Invalid signaling');return;}
    const now=Date.now();if(now-a.window>60000){a.window=now;a.count=0;}
    a.count++;a.total++;if(a.count>150||a.total>400){ws.close(1008,'Signaling limit');return;}
    try{
      const v=validateSignal(JSON.parse(message));
      if(v.type==='relay-key'){
        if(!r.relay||a.relayKey)throw Error('Unexpected relay key');
        a.relayKey=true;ws.serializeAttachment(a);
        for(const other of this.roleSockets(a.code,a.role==='sender'?'receiver':'sender'))this.send(other,v);return;
      }else if(v.type==='stat'){
        if(a.role!=='receiver'||r.reported)throw Error('Unauthorized report');
        this.sql.exec('UPDATE rooms SET reported=1 WHERE code=?',a.code);
        if(v.outcome==='complete')this.sql.exec('UPDATE totals SET done=done+1,bytes=min(9007199254740991,bytes+?) WHERE id=1',v.bytes);
        else if(v.outcome==='abuse')this.sql.exec('UPDATE totals SET abuse=abuse+1 WHERE id=1');else this.sql.exec('UPDATE totals SET failed=failed+1 WHERE id=1');
      }else{
        if(r.relay)throw Error('Direct signaling not allowed in relay mode');
        if(v.type==='offer'||v.type==='answer'){a.descriptionAttempt=descriptionAttempt(a,v);a.offered=true;}
        if(v.type==='ice'&&v.attempt!==undefined&&v.attempt!==a.descriptionAttempt)throw Error('Unexpected ICE generation');
        for(const other of this.roleSockets(a.code,a.role==='sender'?'receiver':'sender'))this.send(other,v);
      }
      ws.serializeAttachment(a);
    }catch{ws.close(1008,'Rejected signaling');}
  }
  forwardRelay(ws,message,a,r){
    const reject=reason=>{this.send(ws,{type:'relay-error',message:reason});for(const other of this.roleSockets(a.code,a.role==='sender'?'receiver':'sender')){this.send(other,{type:'relay-error',message:reason});try{other.close(1008,'Relay stopped');}catch{}}try{ws.close(1008,'Relay stopped');}catch{}};
    if(!r.relay||!a.relayKey||!(message instanceof ArrayBuffer)||message.byteLength<25||message.byteLength>RELAY_FRAME_CAP){reject('Invalid encrypted relay frame');return;}
    const other=this.roleSockets(a.code,a.role==='sender'?'receiver':'sender')[0];
    if(!other||!other.deserializeAttachment()?.relayKey){reject('Relay peer unavailable');return;}
    const day=new Date().toISOString().slice(0,10);
    // All accounting is synchronous on the single Durable Object. Payload bytes are NEVER persisted.
    this.sql.exec('INSERT OR IGNORE INTO relay_budget(day) VALUES(?)',day);
    const d=this.sql.exec('SELECT bytes,messages FROM relay_budget WHERE day=?',day).one();
    if(!relayBudgetAllowed({roomBytes:r.relay_bytes,roomMessages:r.relay_messages,dayBytes:d.bytes,dayMessages:d.messages,nextBytes:message.byteLength})){reject('Free relay quota reached. Try direct mode or wait for the next UTC day.');return;}
    this.sql.exec('UPDATE rooms SET relay_bytes=relay_bytes+?,relay_messages=relay_messages+1 WHERE code=?',message.byteLength,a.code);
    this.sql.exec('UPDATE relay_budget SET bytes=bytes+?,messages=messages+1 WHERE day=?',message.byteLength,day);
    try{other.send(message);}catch{reject('Relay connection lost');}
  }
  webSocketClose(ws){const a=ws.deserializeAttachment();if(a)for(const other of this.roleSockets(a.code,a.role==='sender'?'receiver':'sender'))this.send(other,{type:'peer-left'});try{ws.close(1000,'Closed');}catch{}}
  webSocketError(ws){try{ws.close(1011,'Connection error');}catch{}}
}
