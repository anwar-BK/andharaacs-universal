import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fingerprint,createPresetReview} from '../preset-review.mjs';
test('preset approval pins exact snapshot and NBI origin; secrets remain outside browser response and state',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'andhara-review-'));const cfg={root:'http://127.0.0.1:7557'};
 const presets=[{_id:'on-inform',configurations:[{name:'normal',type:'provision'}]}],provisions=[{_id:'normal',script:'TOP-SECRET-PLACEHOLDER'}];
 const request=async url=>new Response(JSON.stringify(url.endsWith('/presets')?presets:provisions));
 try{
 const review=createPresetReview(directory,cfg,{request});
 const snap=await review.inspect();assert.equal(snap.approved,false);assert.ok(!JSON.stringify(snap).includes('TOP-SECRET'));
 await assert.rejects(review.approve(snap.digest,false,1));
 await review.approve(snap.digest,true,1);assert.equal(review.approved(presets,provisions),true);
 const file=join(directory,'device-management-review.json');assert.equal(statSync(file).mode&0o777,0o600);assert.ok(!readFileSync(file,'utf8').includes('TOP-SECRET'));
 assert.equal(createPresetReview(directory,{root:'https://another.invalid'},{request}).approved(presets,provisions),false);
 provisions[0].script='changed';assert.equal(review.approved(presets,provisions),false);await assert.rejects(review.approve(snap.digest,true,1));
 const latest=await review.inspect();await review.approve(latest.digest,true,1);review.revoke();assert.equal(review.approved(presets,provisions),false);
 }finally{rmSync(directory,{force:true,recursive:true});}
});
import {selectDetailPaths,isDetailPath} from '../zak-v53-safety.mjs';
test('refresh TR-181 WiFi only uses allowlisted standard read paths, not management or WAN writes',()=>{
 const ps=selectDetailPaths({Device:{WiFi:{}}},'Device',['wifi','system','credentials']);
 assert.ok(ps.includes('Device.WiFi.AccessPoint.*.SSIDReference'));assert.ok(ps.includes('Device.WiFi.SSID.*.SSID'));assert.ok(ps.every(isDetailPath));assert.ok(ps.every(x=>!x.includes('ManagementServer')));
 assert.deepEqual(selectDetailPaths({Device:{}},'Device',['wan']),[]);
});
