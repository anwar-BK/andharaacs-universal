import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {configureEngine} from '../universal-engine.mjs';
import {activeDeviceTasks,createLanLayer3,installLanLayer3} from '../andhara-lan-layer3.mjs';
import {makeManual} from '../zak-v53-safety.mjs';
import {patchLanBundle} from '../lan-ui-bridge.mjs';
import {patchPingBundle} from '../ping-ui-bridge.mjs';
import {patchNotificationBundle} from '../notification-ui-bridge.mjs';
import {patchSystemBundle} from '../system-ui-bridge.mjs';
const cfg=configureEngine({ACS_NBI_URL:'http://127.0.0.1:7557',ACS_MANUAL_REFRESH:'true',ACS_MANAGEMENT_CIDRS:'all'});
const now=Date.now(),id='SYNTHETIC-ONT',root='InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig';
const stamp=s=>new Date(s).toISOString();
const field=(value,type='xsd:boolean',writable=true)=>({_value:value,_writable:writable,_type:type,_timestamp:stamp(now-10000)});
function fixture({tasks=[],manufacturer='Huawei',ports={1:{X_HW_L3Enable:field(false)},2:{X_HW_L3Enable:field('1','xsd:string')},3:{X_HW_L3Enable:field(0,'xsd:int',false)},4:{Enable:field(true)}},url='http://192.0.2.12:7547/',inform=now-1000,apply=true,discover=false,code=200,allowed=true}={}){
 const d={_id:id,_deviceId:{_Manufacturer:manufacturer},_lastInform:stamp(inform),InternetGatewayDevice:{DeviceInfo:{UpTime:field(1)},ManagementServer:{ConnectionRequestURL:{_value:url}},LANDevice:{1:{LANEthernetInterfaceConfig:ports}}}};
 const hits=[];
 const request=async(raw,opt={})=>{
  const u=new URL(raw);hits.push({path:u.pathname,method:opt.method||'GET',query:u.searchParams.get('query'),body:opt.body?JSON.parse(opt.body):null});
  if(u.pathname==='/tasks')return Response.json(tasks);
  if(u.pathname==='/devices')return Response.json([d]);
  if(u.pathname==='/devices/'+id+'/tasks'){
   const b=JSON.parse(opt.body);
   if(apply&&code===200){
    if(b.name==='setParameterValues')for(const [p,x,t] of b.parameterValues){const port=p.split('.').at(-2);assert.equal(t,ports[port].X_HW_L3Enable._type);ports[port].X_HW_L3Enable._value=x;ports[port].X_HW_L3Enable._timestamp=stamp(now);}
    if(b.name==='getParameterValues'||b.name==='refreshObject'){
     if(discover&&b.name==='refreshObject')ports['4']={X_HW_L3Enable:field(false)};
     for(const row of Object.values(ports))if(row.X_HW_L3Enable)row.X_HW_L3Enable._timestamp=stamp(now);
    }
   }
   return Response.json({_id:'123456789012345678901234',device:id,name:b.name},{status:code});
  }
  if(u.pathname==='/tasks/123456789012345678901234'&&opt.method==='DELETE')return new Response(null,{status:204});
  throw Error('Unexpected path');
 };
 return {d,hits,run:createLanLayer3({cfg,request,now:()=>now,enabled:()=>allowed}),request};
}
const change=(port,expected,enabled)=>({port,expected,enabled,confirmed:true});
test('status is cache-only; false, true, read-only, missing values distinct',async()=>{
 const f=fixture(),r=await f.run('status',id);assert.equal(r.status,200);
 assert.deepEqual(r.body.ports.map(p=>[p.port,p.value,p.writable]),[[1,false,true],[2,true,true],[3,false,false],[4,null,false]]);
 assert.equal(f.hits.length,1);assert.equal(f.hits[0].method,'GET');
 const n=fixture({manufacturer:'ZTE',ports:{1:{Enable:field(true)}}});assert.equal((await n.run('status',id)).body.candidate,false);
 const x=fixture({manufacturer:'Unknown',ports:{1:{X_HW_L3Enable:field(false)}}});assert.equal((await x.run('status',id)).body.candidate,true);
});
test('target scope: unrelated and expired tasks ignored; untrusted/malformed expiry is active',()=>{
 const expired={device:id,expiry:stamp(now-1),name:'reboot'};
 assert.deepEqual(activeDeviceTasks([expired,{device:'OTHER',name:'reboot'}],id,now),[]);
 assert.equal(activeDeviceTasks([{device:id,expiry:'bad'}],id,now).length,1);
 assert.equal(activeDeviceTasks([{device:id,expiry:now-10}],id,now).length,1);
 assert.throws(()=>activeDeviceTasks([{}],id,now));
});
test('refresh discovery is bounded to LAN Ethernet table, no writes and no unrelated device block',async()=>{
 const f=fixture({tasks:[{device:'OTHER',name:'reboot'},{device:id,expiry:stamp(now-1),name:'setParameterValues'}],discover:true});
 const r=await f.run('refresh',id,{});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.verified,true);
 assert.deepEqual(f.hits.find(x=>x.path==='/tasks').query,JSON.stringify({device:id}));
 assert.deepEqual(f.hits.find(x=>x.method==='POST').body,{name:'refreshObject',objectName:root,expiry:25});
 assert.equal(r.body.ports[3].value,false);
});
test('refresh known ports uses exact read-only paths; stale timestamps are not reported as fresh',async()=>{
 const f=fixture({ports:{1:{X_HW_L3Enable:field(false)},3:{X_HW_L3Enable:field(true)}},apply:false});
 const r=await f.run('refresh',id,{});assert.equal(r.status,200);assert.equal(r.body.verified,false);
 assert.deepEqual(f.hits.find(x=>x.method==='POST').body,{name:'getParameterValues',parameterNames:[root+'.1.X_HW_L3Enable',root+'.3.X_HW_L3Enable'],expiry:25});
});
test('admin can change exactly one supported writable port, preserving type and checking returned state',async()=>{
 const f=fixture({tasks:[{device:'OTHER',name:'setParameterValues'}]});
 assert.equal((await f.run('set',id,change(1,false,true))).body.verified,true);
 assert.deepEqual(f.hits.find(x=>x.method==='POST').body.parameterValues,[[root+'.1.X_HW_L3Enable',true,'xsd:boolean']]);
 const g=fixture();assert.equal((await g.run('set',id,change(2,true,false))).body.verified,true);
 assert.deepEqual(g.hits.find(x=>x.method==='POST').body.parameterValues,[[root+'.2.X_HW_L3Enable','0','xsd:string']]);
 const h=fixture({ports:{7:{X_HW_L3Enable:field(0,'xsd:unsignedInt')}}});assert.equal((await h.run('set',id,change(7,false,true))).status,200);
 assert.deepEqual(h.hits.find(x=>x.method==='POST').body.parameterValues,[[root+'.7.X_HW_L3Enable',1,'xsd:unsignedInt']]);
});
test('unsafe, stale, read-only, unsupported or conflicting operations never write',async()=>{
 for(const [f,b] of [[fixture(),change(3,false,true)],[fixture(),change(4,false,true)],[fixture(),change(1,true,false)],[fixture(),{...change(1,false,true),confirmed:false}],[fixture(),{...change(1,false,true),path:'arbitrary'}],[fixture({tasks:[{device:id,name:'reboot'}]}),change(1,false,true)],[fixture({url:'http://127.0.0.1:7557'}),change(1,false,true)],[fixture({inform:now-700000}),change(1,false,true)],[fixture({allowed:false}),change(1,false,true)]]){
  assert.ok((await f.run('set',id,b)).status>=400);assert.ok(!f.hits.some(h=>h.method==='POST'));
 }
});
test('unverified writes and pending tasks do not produce success or retry',async()=>{
 const f=fixture({apply:false}),r=await f.run('set',id,change(1,false,true));assert.equal(r.status,409);assert.equal(f.hits.filter(h=>h.method==='POST').length,1);
 const g=fixture({code:202}),q=await g.run('set',id,change(1,false,true));assert.equal(q.status,409);assert.deepEqual(g.hits.filter(h=>h.method==='DELETE').map(h=>h.path),['/tasks/123456789012345678901234']);
});
test('Summon target query excludes unrelated and expired tasks; active mutation blocks',async()=>{
 for(const tasks of [[{device:'OTHER',name:'reboot'}],[{device:id,name:'reboot',expiry:stamp(now-1000)}],[{device:id,name:'reboot'}]]){
  let wrote=false;const d={_id:id,_lastInform:stamp(now-100),InternetGatewayDevice:{DeviceInfo:{UpTime:{_value:7,_timestamp:stamp(now-2000)}},ManagementServer:{ConnectionRequestURL:{_value:'http://192.0.2.12:7547/'}}}};
  const f=makeManual({now:()=>now,request:async(raw,o={})=>{const u=new URL(raw);if(u.pathname==='/tasks'){assert.deepEqual(JSON.parse(u.searchParams.get('query')),{device:id});return Response.json(tasks)}if(u.pathname==='/devices')return Response.json([d]);wrote=true;d.InternetGatewayDevice.DeviceInfo.UpTime._timestamp=stamp(now);assert.equal(JSON.parse(o.body).name,'getParameterValues');return Response.json({});}});
  const r=await f(id);const allowed=tasks[0].device!==id||!!tasks[0].expiry;assert.equal(wrote,allowed);assert.equal(r.status,allowed?200:409);
 }
});
test('LAN routes require verified admin and reject portal tokens before any NBI request',async()=>{
 const routes={};const app={get:(p,_,f)=>routes['GET '+p]=f,post:(p,_,f)=>routes['POST '+p]=f};
 installLanLayer3(app,()=>{},{tryLock:()=>true,unlock:()=>{},adminCheck:async()=>false,configuredNbi:async()=>{throw Error('must not call')},licenseActive:()=>true});
 assert.equal(Object.keys(routes).filter(k=>k.includes('/api/andhara-lan/')).length,3);
 for(const user of [{role:'viewer',userId:1},{role:'admin',portal:true,userId:1},{role:'admin',userId:1}]){
  let status;const res={set(){},status(c){status=c;return this},json(){return this}};
  await routes['POST /api/andhara-lan/:id/set']({user,params:{id},body:change(1,false,true),is:()=>true},res);assert.equal(status,403);
 }
});
test('LAN UI is composed with ping, notification and system UI; inserts one scoped card, changes visible version',()=>{
 const raw=readFileSync(new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url),'utf8');
 const lan=patchLanBundle(patchSystemBundle(patchNotificationBundle(patchPingBundle(raw))));
 assert.equal(lan.split('s.jsx(andharaLanLayer3RC12,{deviceId:e,key:e})').length,2);
 assert.match(lan,/V5\.7 RC12/);assert.match(lan,/andharaSystemControlR1/);assert.match(lan,/data-andhara-ping-r1/);
 assert.match(lan,/body\.expected|expected:p\.value/);assert.equal(patchLanBundle(lan),lan);
});

test('rendered LAN card sends only the selected port after confirmation and keeps unsupported port read-only',async()=>{
 const vm=await import('node:vm');
 const raw=readFileSync(new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url),'utf8');
 const src=patchLanBundle(raw).split('function andharaLanLayer3RC12(')[1].split('\nfunction andhara569NewRows(v){')[0];
 let states=[],refs=[],i=0,j=0,confirm=false;const requests=[];
 const state={success:true,candidate:true,canRefresh:true,ports:[{port:1,value:false,available:true,writable:true,updatedAt:now},{port:2,value:null,available:false,writable:false,updatedAt:null}]};
 const jsx=(tag,props)=>({tag,props});
 const ctx=vm.createContext({Y:{useState:init=>{let n=i++;if(!(n in states))states[n]=init;return [states[n],v=>states[n]=v]},useRef:init=>{let n=j++;return refs[n]??(refs[n]={current:init})},useEffect:()=>{}},s:{jsx,jsxs:jsx},window:{confirm:()=>confirm},sessionStorage:{getItem:()=>'synthetic-token'},fetch:async(url,opts)=>{requests.push([url,JSON.parse(opts.body)]);return Response.json({...state,ports:[{...state.ports[0],value:true},state.ports[1]]})},AbortSignal,Intl});
 vm.runInContext('function andharaLanLayer3RC12('+src+';globalThis.render=andharaLanLayer3RC12',ctx);
 function render(){i=j=0;return ctx.render({deviceId:id})}
 function find(n,tag,text){if(Array.isArray(n))return n.map(x=>find(x,tag,text)).find(Boolean);if(!n||typeof n!=='object')return null;if(n.tag===tag&&n.props.children===text)return n;return find(n.props?.children,tag,text)}
 render();states[0]=state;
 let tree=render();assert.ok(find(tree,'span','Layer 2'));assert.ok(find(tree,'span','Belum terbaca'));
 const b=find(tree,'button','Ubah ke Layer 3');assert.ok(b);
 b.props.onClick();assert.equal(requests.length,0);
 confirm=true;b.props.onClick();await new Promise(setImmediate);
 assert.deepEqual(requests,[['/api/andhara-lan/'+id+'/set',{port:1,expected:false,enabled:true,confirmed:true}]]);
 tree=render();assert.ok(find(tree,'span','Layer 3'));
});
