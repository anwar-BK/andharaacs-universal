import test from 'node:test';
import assert from 'node:assert/strict';
import { createOntPing, managementIp,permitted,parseRanges,parseProbe,installOntPing } from '../ont-ping.mjs';
import {patchPingBundle} from '../ping-ui-bridge.mjs';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const time=Date.parse('2026-12-24T08:00:00Z');
const device=(id,ip,inform=time)=>({_id:id,_lastInform:new Date(inform).toISOString(),InternetGatewayDevice:{ManagementServer:{ConnectionRequestURL:{_value:'http://'+ip+':7547/abc'}}}});
const tick=()=>new Promise(r=>setImmediate(r));
test('management target must be literal IPv4 and consistent',()=>{
  assert.deepEqual(managementIp(device('a','10.0.0.8')),{ip:'10.0.0.8'});
  assert.deepEqual(managementIp(device('a','example.com')),{status:'no-ip'});
  const d=device('a','10.0.0.8');d.Device=device('a','10.0.0.9').InternetGatewayDevice;
  assert.deepEqual(managementIp(d),{status:'ambiguous'});
});
test('scope rejects unsafe/local addresses, accepts explicitly configured routed PPPoE',()=>{
  const ranges=parseRanges('10.0.20.0/24,50.50.50.0/24,127.0.0.0/8,169.254.0.0/16,224.0.0.0/4');
  for(const ip of ['127.0.0.1','169.254.169.254','224.0.0.1','10.0.20.0','10.0.20.255','10.0.20.2','8.8.8.8'])assert.equal(permitted(ip,ranges,['10.0.20.2']),false,ip);
  assert.equal(permitted('50.50.50.251',ranges),true);
  assert.equal(permitted('10.0.20.18',ranges),true);
});
test('all registered ONT IPv4 networks allowed; special and local destinations excluded',()=>{
 for(const entry of ['all','0.0.0.0/0']){
  const ranges=parseRanges(entry);
  for(const ip of ['10.0.20.18','192.168.93.183','50.50.50.251','20.20.10.23'])assert.equal(permitted(ip,ranges),true,ip);
  for(const ip of ['127.0.0.1','169.254.169.254','224.0.0.1','100.100.100.200','168.63.129.16','10.20.30.2'])assert.equal(permitted(ip,ranges,['10.20.30.2']),false,ip);
 }
});
test('ping parser retains real measurement, never invents zero',()=>{
  assert.deepEqual(parseProbe(null,'64 bytes: time=1.23 ms'),{status:'ok',ms:1.23,lessThan:false});
  assert.deepEqual(parseProbe(null,'64 bytes: time<1 ms'),{status:'ok',ms:1,lessThan:true});
  assert.equal(parseProbe({code:1},'100% packet loss').status,'timeout');
  assert.equal(parseProbe({code:'ENOENT'}).status,'unavailable');
  assert.equal(parseProbe({code:2},'ping: socket: Operation not permitted').status,'permission');
  assert.equal(parseProbe({code:1},'Destination Host Unreachable').status,'unreachable');
  assert.equal(parseProbe(null,'nonsense').status,'unavailable');
});
test('inventory deduplicated; stale, conflicting, out-of-scope and local targets never probed',async()=>{
  const hits=[],calls={read:0};
  const service=createOntPing({getNbi:()=> 'http://127.0.0.1:7557',managementCidrs:()=>['10.0.20.0/24'],getLocal:()=>['10.0.20.2'],now:()=>time,read:async()=>{calls.read++;return [device('a','10.0.20.18'),device('dup1','10.0.20.19'),device('dup2','10.0.20.19'),device('old','10.0.20.20',time-700000),device('pub','8.8.8.8'),device('local','10.0.20.2')];},probe:async ip=>{hits.push(ip);return {status:'ok',ms:1.7};}});
  const ids=['a','dup1','dup2','old','pub','local','absent'];
  const [r]=await Promise.all([service.batch(ids),service.batch(ids)]);
  assert.deepEqual(r.map(x=>x.status),['pending','ambiguous','ambiguous','stale-inform','excluded','excluded','unknown']);
  await tick();
  assert.equal(calls.read,1);assert.deepEqual(hits,['10.0.20.18']);
  assert.equal((await service.batch(['a']))[0].ms,1.7);
});
test('bounded concurrent probes, cached repeat and IP reassignment',async()=>{
  let clock=time,ip='10.0.20.1',inFlight=0,max=0,calls=0;
  const waiters=[];
  const svc=createOntPing({getNbi:()=> 'http://127.0.0.1:7557',managementCidrs:()=>['10.0.20.0/24'],getLocal:()=>[],now:()=>clock,read:async()=>[device('a',ip,clock),...Array.from({length:11},(_,i)=>device('b'+i,'10.0.20.'+(10+i),clock))],probe:()=>new Promise(resolve=>{calls++;inFlight++;max=Math.max(max,inFlight);waiters.push(()=>{inFlight--;resolve({status:'ok',ms:3});});})});
  const ids=['a',...Array.from({length:11},(_,i)=>'b'+i)];
  await svc.batch(ids);await tick();assert.equal(max,4);
  await svc.batch(ids);assert.equal(calls,4);
  while(waiters.length){while(waiters.length)waiters.shift()();await tick();}
  assert.equal(calls,12);assert.equal(max,4);
  assert.equal((await svc.batch(['a']))[0].status,'ok');
  clock+=16000;ip='10.0.20.3';assert.equal((await svc.batch(['a'],'a'))[0].status,'pending');
  await tick();while(waiters.length)waiters.shift()();await tick();
  assert.equal((await svc.batch(['a'],'a'))[0].ip,'10.0.20.3');
});
test('API requires DB-verified admin and does not accept raw IP argument',async()=>{
  let handler,calls=0;
  installOntPing({post:(p,a,h)=>{assert.equal(p,'/api/andhara-ping/batch');handler=h;}},()=>{},{
    getNbi:()=> 'http://127.0.0.1:7557',adminCheck:async id=>id===1,getLocal:()=>[],read:async()=>{calls++;return [];}
  });
  async function request(user,body){let status=200;const res={set(){return this;},status(v){status=v;return this;},json(data){return {status,data};}};return handler({user,body},res);}
  assert.equal((await request({userId:2},{ids:['a']})).status,403);
  assert.equal((await request({userId:1},{ids:[],ip:'10.0.20.1'})).status,400);
  assert.equal((await request({userId:1},{ids:['a'],detail:'b'})).status,400);
  assert.equal(calls,0);
  assert.equal((await request({userId:1},{ids:['a']})).status,200);
  assert.equal(calls,1);
});
test('compiled desktop, mobile and detail insertions are syntactically valid and fail closed',()=>{
  const source=fs.readFileSync(new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url),'utf8');
  const patched=patchPingBundle(source);
  assert.equal((patched.match(/s\.jsx\("andhara-ping"/g)||[]).length,3);
  assert.throws(()=>patchPingBundle(patched));
  assert.throws(()=>patchPingBundle('wrong version'));
  assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:patched,maxBuffer:4*1024*1024}).status,0);
});

test('TR-069 management target never uses Internet-only WAN IP',async()=>{
  const {selectTarget,tr069Ips,discoverManagementCidrs}=await import('../ont-ping.mjs');
  const wg=(ip,service='INTERNET',enabled=true,type='IP_Routed')=>({X_HW_SERVICELIST:{_value:service},Enable:{_value:enabled},ConnectionType:{_value:type},ExternalIPAddress:{_value:ip}});
  const withWan=(id,cr,ips)=>{const d=device(id,cr);d.InternetGatewayDevice.WANDevice={1:{WANConnectionDevice:{1:{WANIPConnection:Object.fromEntries(ips.map((x,i)=>[i+1,x]))}}}};return d;};
  const ranges=parseRanges('192.168.93.0/24');
  const a=withWan('a','192.168.93.18',[wg('10.0.20.18'),wg('192.168.93.18','TR069')]);
  assert.deepEqual(tr069Ips(a),['192.168.93.18']);
  assert.deepEqual(selectTarget(a,ranges),{ip:'192.168.93.18',source:'tr069'});
  const b=withWan('b','192.168.93.19',[wg('10.0.20.19'),wg('192.168.93.19','INTERNET,TR-069')]);
  assert.deepEqual(selectTarget(b,ranges),{ip:'192.168.93.19',source:'tr069'});
  assert.deepEqual(selectTarget(withWan('c','192.168.93.20',[wg('10.0.20.20')]),ranges),{ip:'192.168.93.20',source:'management'});
  assert.deepEqual(selectTarget(withWan('d','192.168.93.20',[wg('192.168.93.21','TR069',false),wg('192.168.93.22','TR069',true,'IP_Bridged')]),ranges),{ip:'192.168.93.20',source:'management'});
  assert.deepEqual(selectTarget(withWan('e','192.168.93.20',[wg('192.168.94.21','TR069')]),ranges),{status:'excluded',source:'tr069',ip:'192.168.94.21'});
  const b2=withWan('b','192.168.93.19',[wg('192.168.93.19','TR069'),wg('192.168.93.21','TR069')]);
  assert.deepEqual(selectTarget(b2,ranges),{ip:'192.168.93.19',source:'tr069'});
  assert.equal(selectTarget(withWan('c','192.168.93.20',[wg('192.168.93.21','TR069'),wg('192.168.93.22','TR069')]),ranges).status,'ambiguous');
  assert.deepEqual(discoverManagementCidrs([a,b,device('public','50.50.50.251'),device('alone','192.168.94.1')],[],time),['192.168.93.0/24']);
  const calls=[];const svc=createOntPing({getNbi:()=> 'http://127.0.0.1:7557',managementCidrs:()=>['192.168.93.0/24'],getLocal:()=>[],now:()=>time,read:async()=>[a,b],probe:async ip=>{calls.push(ip);return {status:'ok',ms:2.5};}});
  const result=await svc.batch(['a','b']);assert.deepEqual(result.map(r=>[r.ip,r.source,r.status]),[['192.168.93.18','tr069','pending'],['192.168.93.19','tr069','pending']]);await tick();assert.deepEqual(calls,['192.168.93.18','192.168.93.19']);
});
test('duplicate TR-069/ConnectionRequest IP prevents a misleading result',async()=>{
 const {inventoryTargets}=await import('../ont-ping.mjs');
 const a=device('a','192.168.93.18'),b=device('b','192.168.93.18');
 const r=inventoryTargets([a,b],parseRanges('192.168.93.0/24'),[]);
 assert.equal(r.get('a').status,'ambiguous');assert.equal(r.get('b').status,'ambiguous');
});
