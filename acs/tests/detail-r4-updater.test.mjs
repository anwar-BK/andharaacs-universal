import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {engine,normalizeNbi} from '../../detail-r4/files/andhara-r4-engine.mjs';
import {sourceAllowed,parsePayload,verifySignature,IDENTITY,ISSUER,REPO,sha,newer} from '../../detail-r4/protocol.mjs';
const from='detail-r4.1.0',tag='detail-r4.1.1',lock=sha('lock');
const entry=(name,before,data)=>({path:name,before,after:sha(data),content:Buffer.from(data).toString('base64')});
const payload=()=>({schema:1,repository:REPO,from,version:tag,lockSha256:lock,files:[entry('update-version.json',sha(JSON.stringify({version:from})),JSON.stringify({version:tag})),entry('andhara-r4-lan-layer3.mjs',sha('old'),'new')]});
const parse=p=>parsePayload(Buffer.from(JSON.stringify(p)),from,tag,lock);
test('R4 engine accepts only standard local NBI',()=>{
 assert.equal(normalizeNbi('http://localhost:7557/devices'),engine().root);
 for(const u of ['http://192.0.2.2:7557/devices','http://127.0.0.1:7547/devices','http://127.0.0.1:7557','http://user@localhost:7557/devices'])assert.throws(()=>normalizeNbi(u));
});
test('R4 channel rejects Universal tags, downgrade, legacy server source, engine, licence and data files',()=>{
 assert(newer(tag,from));assert.throws(()=>newer('v5.7.0-rc.12.2',from));assert(!newer(from,tag));
 assert.equal(parse(payload()).version,tag);
 for(const p of ['server.js','zak-v53-safety.mjs','public/assets/index-BIwpXSQ6.js','database.sqlite','license.token','updater/protocol.mjs','../andhara-r4-engine.mjs','package-lock.json'])assert(!sourceAllowed(p),p);
 for(const mutate of [p=>p.version='v5.7.0-rc.12.2',p=>p.from='v5.7.0-rc.12.1',p=>p.files[1].path='server.js',p=>p.files[0].content='ZHJvcA==',p=>p.lockSha256='x']){const p=payload();mutate(p);assert.throws(()=>parse(p))}
});
test('R4 signature requires separate workflow identity with no insecure fallback',async()=>{
 assert.match(IDENTITY,/andhara-r4-release\.yml@refs\/heads\/main$/);
 await assert.rejects(verifySignature({verify:async(_,__,o)=>{assert.equal(o.certificateIssuer,ISSUER);assert.equal(o.certificateIdentityURI,IDENTITY);assert.equal(o.tlogThreshold,1);assert.equal(o.ctLogThreshold,1);throw Error('wrong signer')}},Buffer.from('test'),Buffer.from('{}'),'/tmp/cache'),/wrong signer/);
});
test('R4 LAN module retains the preset gate and only writes selected Huawei LAN port',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'r4-lan-'));
 try{
  for(const p of ['andhara-r4-engine.mjs','andhara-r4-lan-layer3.mjs','andhara-r4-mikrotik.mjs'])fs.copyFileSync(new URL('../../detail-r4/files/'+p,import.meta.url),path.join(dir,p));
  // Existing legacy monitor is not distributed. Simulate its reviewedAuth result.
  fs.writeFileSync(path.join(dir,'zak-v542-monitor.mjs'),'export const reviewedAuth=p=>p.length===0;');
  // Synthetic validation fixture uses RFC 5737 documentation addresses only.
  fs.writeFileSync(path.join(dir,'andhara-detail-management.mjs'),"export function targetFromDevice(d,id,now){const u=new URL(d.InternetGatewayDevice.ManagementServer.ConnectionRequestURL._value);if(d._id!==id||u.hostname!=='192.0.2.20'||now-Date.parse(d._lastInform)>600000)throw Object.assign(Error('target denied'),{status:409});return {deviceId:id,managementIp:u.hostname};}");
  const {createLanLayer3}=await import(pathToFileURL(path.join(dir,'andhara-r4-lan-layer3.mjs')));
  const now=Date.now(),id='R4-ONT',field={_value:false,_type:'xsd:boolean',_writable:true,_timestamp:new Date(now-2000).toISOString()};
  const d={_id:id,_lastInform:new Date(now-1000).toISOString(),_deviceId:{_Manufacturer:'Huawei'},InternetGatewayDevice:{ManagementServer:{ConnectionRequestURL:{_value:'http://192.0.2.20:7547/'}},LANDevice:{1:{LANEthernetInterfaceConfig:{1:{X_HW_L3Enable:field}}}}}};
  let allow=false,writes=[];
  const run=createLanLayer3({now:()=>now,request:async(raw,opts={})=>{
   const u=new URL(raw);assert.equal(u.origin,'http://127.0.0.1:7557');
   if(u.pathname==='/devices')return Response.json([d]);
   if(u.pathname==='/tasks')return Response.json([{device:'OTHER',name:'reboot'}]);
   if(u.pathname==='/presets')return Response.json(allow?[]:[{name:'unreviewed'}]);
   if(u.pathname==='/provisions')return Response.json([]);
   if(opts.method==='POST'){const b=JSON.parse(opts.body);writes.push(b);field._value=true;field._timestamp=new Date(now).toISOString();return Response.json({})}
   throw Error('unexpected route');
  }});
  const body={confirmed:true,port:1,expected:false,enabled:true};
  assert.equal((await run('set',id,body)).status,409);assert.equal(writes.length,0);
  allow=true;
  d.InternetGatewayDevice.ManagementServer.ConnectionRequestURL._value='http://198.51.100.20:7547/';
  assert.equal((await run('set',id,body)).status,409);assert.equal(writes.length,0);
  d.InternetGatewayDevice.ManagementServer.ConnectionRequestURL._value='http://192.0.2.20:7547/';
  assert.equal((await run('set',id,body)).status,200);
  assert.deepEqual(writes[0].parameterValues,[['InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.1.X_HW_L3Enable',true,'xsd:boolean']]);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('R4 installer permits service-injected environment and preflights updater before stopping panel',()=>{
 const script=fs.readFileSync(new URL('../tools/upgrade-andharaacs-detail-r4.1.sh',import.meta.url),'utf8');
 assert.doesNotMatch(script,/\[\[[^\n]*\$app\/\.env/);
 assert.match(script,/mode=preflight/);
 const check=script.indexOf('"$port" --preflight');
 const stop=script.indexOf('stopped=1\nsystemctl stop');
 assert.ok(check>=0&&stop>check);
 assert.match(script,/Panel lokal tidak dapat diverifikasi/);
 assert.match(script,/Updater hanya mendukung panel systemd non-root/);
});
