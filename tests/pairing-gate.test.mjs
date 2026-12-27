import test from 'node:test';
import assert from 'node:assert/strict';
import { pairingReady } from '../src/pairing-gate.mjs';
test('public pairing is disabled until Turnstile has returned a token',()=>{
 assert.equal(pairingReady({captchaRequired:true},'',false,true),false);
 assert.equal(pairingReady({captchaRequired:true},'verified-token',false,true),true);
});
test('expired CAPTCHA, absent configuration, busy or invalid input cannot start pairing',()=>{
 assert.equal(pairingReady({captchaRequired:true},null,false,true),false);
 assert.equal(pairingReady(null,'verified-token',false,true),false);
 assert.equal(pairingReady({captchaRequired:true},'verified-token',true,true),false);
 assert.equal(pairingReady({captchaRequired:false},'',false,false),false);
});
test('local configuration without CAPTCHA permits pairing when input is ready',()=>{
 assert.equal(pairingReady({captchaRequired:false},'',false,true),true);
});
