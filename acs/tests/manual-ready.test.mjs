import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {configureEngine} from '../universal-engine.mjs';
import {createManager} from '../andhara-detail-management.mjs';
import {makeManual} from '../zak-v53-safety.mjs';
import {renderSetupHtml} from '../setup-wizard.mjs';
const cfg=configureEngine({ACS_NBI_URL:'http://127.0.0.1:7557',ACS_MANUAL_REFRESH:'true',ACS_MANAGEMENT_CIDRS:'all'});
const now=Date.now(),id='FHTT-HG6145D2-TEST';
function fixture(tasks=[],{url='http://192.0.2.12:7547/',inform=now-1000}={}){
 const hits=[];let wrote=false;
 const device=()=>({_id:id,_lastInform:new Date(inform).toISOString(),InternetGatewayDevice:{DeviceInfo:{UpTime:{_value:123,_timestamp:new Date(wrote?now:now-10000).toISOString()}},ManagementServer:{ConnectionRequestURL:{_value:url}}}});
 const request=async(raw,opt={})=>{
  const u=new URL(raw);hits.push([u.pathname,opt.method||'GET',u.searchParams.get('query'),opt.body]);
  if(u.pathname==='/tasks')return Response.json(tasks);
  if(u.pathname==='/devices')return Response.json([device()]);
  if(u.pathname==='/devices/'+id+'/tasks'&&opt.method==='POST'){
   wrote=true;assert.equal(JSON.parse(opt.body).name,'getParameterValues');return Response.json({_id:'123456789012345678901234',device:id});
  }
  throw Error('Unexpected '+u.pathname);
 };
 return {hits,run:makeManual({request,now:()=>now})};
}
test('normal summons work without any preset API or approval, even with unrelated existing tasks',async()=>{
 const f=fixture(Array.from({length:50},(_,i)=>({device:'OTHER'+i,name:'reboot'})));
 const r=await f.run(id);assert.equal(r.status,200,JSON.stringify(r));
 assert.deepEqual(f.hits.map(h=>h[0]),['/tasks','/devices','/devices/'+id+'/tasks','/devices']);
 assert.deepEqual(JSON.parse(f.hits[0][2]),{device:id});
});
test('same ONT writes, AutoCR, unsafe targets and stale inform remain protected',async()=>{
 for(const f of [fixture([{device:id,name:'setParameterValues'}]),fixture([],{url:'http://127.0.0.1:7557/'}),fixture([],{inform:now-700000})]){
  assert.equal((await f.run(id)).status,409);assert.ok(!f.hits.some(h=>h[1]==='POST'));
 }
});
test('local and full setup use detected engine, external can enter NBI; only one primary submit',()=>{
 const local=renderSetupHtml({mode:'existing-local'});assert.match(local,/<details id="connection">/);assert.match(local,/Selesai &amp; buka panel/);assert.doesNotMatch(local,/id="test"/);
 const full=renderSetupHtml({mode:'managed-local',nbiUrl:cfg.root,cwmpUrl:'http://10.0.0.1:7547'});assert.match(full,/value="managed-local" checked/);
 const ext=renderSetupHtml({mode:'external'});assert.match(ext,/<details id="connection" open>/);assert.match(ext,/value="external" checked/);
});
test('customer name loading on authenticated LAN does not require HTTPS in browser and still uses JWT',()=>{
 const s=readFileSync(new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url),'utf8');
 const nameRequest=s.slice(s.indexOf('async function zakCustomerRequest'),s.indexOf('function zakCustomerCell'));
 assert.doesNotMatch(nameRequest,/isSecureContext|location.protocol/);assert.match(nameRequest,/sessionStorage.getItem\('auth_token'\)/);
 assert.match(nameRequest,/Authorization:'Bearer '\+token/);assert.match(s,/error:zakNamesError/);
});

test('ordinary admin WiFi edit succeeds without reading presets despite other tasks; pilot stays separate',async()=>{
 const root='InternetGatewayDevice',path=root+'.LANDevice.1.WLANConfiguration.1.SSID';
 const param={_value:'SYNTHETIC-TEST-SSID',_type:'xsd:string',_writable:true};
 const d={_id:id,_lastInform:new Date(now-1000).toISOString(),[root]:{ManagementServer:{ConnectionRequestURL:{_value:'http://192.0.2.12:7547/'}},LANDevice:{1:{WLANConfiguration:{1:{_object:true,SSID:param}}}}}};
 let mutations=0;
 const manage=createManager({cfg,now:()=>now,request:async(raw,opt={})=>{
  const u=new URL(raw);if(u.pathname==='/tasks'){assert.deepEqual(JSON.parse(u.searchParams.get('query')),{device:id});return Response.json([1,2,3,4].map(i=>({device:'SYNTHETIC-OTHER-'+i})))}
  if(u.pathname==='/devices')return Response.json([d]);
  if(u.pathname==='/devices/'+id+'/tasks'&&opt.method==='POST'){const payload=JSON.parse(opt.body);assert.equal(payload.name,'setParameterValues');assert.equal(payload.parameterValues[0][0],path);param._value=payload.parameterValues[0][1];mutations++;return Response.json({});}
  throw Error('Unexpected '+u.pathname);
 }});
 const r=await manage('wifi-edit',{parameterPath:path,parameterValue:'SYNTHETIC-NEW-SSID'},id,7);assert.equal(r.status,200,JSON.stringify(r));assert.equal(mutations,1);
});
