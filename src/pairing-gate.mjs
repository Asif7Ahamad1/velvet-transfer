import {RELAY_PAYLOAD_CAP,RELAY_ITEMS} from './relay.mjs';
// The challenge token is only available after the widget's verified callback.
export function pairingReady(config, captchaToken, busy, validInput){
  return Boolean(config && validInput && !busy && (!config.captchaRequired || (typeof captchaToken==='string' && captchaToken.length>0)));
}

// Explicit choices remain explicit; automatic mode avoids WebRTC for small
// batches without weakening browser security or raising the free quota.
export function resolveConnectionMode(preference,total,itemCount){
  if(preference==='relay'||preference==='direct')return preference;
  return itemCount>0&&itemCount<=RELAY_ITEMS&&total<=RELAY_PAYLOAD_CAP?'relay':'direct';
}
