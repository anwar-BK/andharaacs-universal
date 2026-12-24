import test from 'node:test';
import assert from 'node:assert/strict';
import {portalRoute,portalKeyFingerprint,portalKeyMatches,portalQuery,portalMatch,settingVisible} from '../access-policy.mjs';
import {readFileSync} from 'node:fs';
test('portal JWT scope excludes settings, device list, account, and arbitrary paths',()=>{
 for(const p of ['/api/portal/get-device-data','/API/PORTAL/detect-vendor'])assert.equal(portalRoute(p),true);
 for(const p of ['/api/settings','/api/getdetaildevice/X','/api/portal-other','/api/auth/user','/api/portal%2fget-device-data'])assert.equal(portalRoute(p),false);
 const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');
 assert.match(server,/if\(!portalRoute\(req\.originalUrl\)\)/);
});
test('portal tokens contain fingerprint and key rotation invalidates old tokens',()=>{
 const key='example-test-only-key';const fp=portalKeyFingerprint(key);
 assert.equal(fp.length,64);assert.notEqual(fp,key);assert.equal(portalKeyMatches(fp,key),true);
 assert.equal(portalKeyMatches(fp,'rotated'),false);assert.equal(portalKeyMatches(undefined,key),false);
 assert.equal(portalKeyFingerprint({$ne:null}),null);
});
test('portal query uses exact string code and device, refuses JSON injection and duplicate result',()=>{
 const code='test-"code',id='00259E-TEST-ONT';const q=portalQuery(code,id);
 assert.deepEqual(q,{_id:id,_tags:'portal:'+code});
 for(const bad of [null,{ $ne:null },'', 'a\nx'])assert.equal(portalQuery(bad,id),null);
 assert.equal(portalQuery(code,{$ne:null}),null);assert.equal(portalQuery(code,'../other'),null);
 const valid={_id:id,_tags:['portal:'+code]};
 assert.equal(portalMatch([valid],q),valid);
 assert.equal(portalMatch([{...valid,_id:'other'}],q),null);
 assert.equal(portalMatch([{...valid,_tags:[]}],q),null);
 assert.equal(portalMatch([valid,valid],q),null);
});
test('unknown operator settings and secrets are admin-only; ordinary monitoring settings remain accessible',()=>{
 for(const k of ['portalApiKey','telegramBotToken','genieAcsUrl','password','arbitrary','__proto__']){assert.equal(settingVisible(k,false),false);assert.equal(settingVisible(k,true),true);}
 for(const k of ['appName','autoRefreshIntervals','rxPowerThresholds'])assert.equal(settingVisible(k,false),true);
});
