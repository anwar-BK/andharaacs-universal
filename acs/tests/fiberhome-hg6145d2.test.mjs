import {configureEngine} from '../universal-engine.mjs';
configureEngine({ACS_NBI_URL:'http://127.0.0.1:7557',ACS_MANAGEMENT_CIDRS:'192.0.2.0/24,198.51.100.0/24'});
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createManager,parsePilot,targetFromDevice,installDetailManagement} from '../andhara-detail-management.mjs';
import {blockedRoute} from '../zak-v53-safety.mjs';

const ID='FIBERHOME-HG6145D2-SYNTHETIC',IP='192.0.2.55',now=Date.parse('2026-12-20T06:00:00Z'),root='InternetGatewayDevice';
const wp=root+'.LANDevice.1.WLANConfiguration', cp=root+'.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1', newParent=root+'.WANDevice.1.WANConnectionDevice.2.WANPPPConnection';
const p=(x,t='xsd:string',w=true)=>({_value:x,_type:t,_writable:w});
const o=(extra={},w=true)=>({_object:true,_writable:w,...extra});
const b=()=>o({Lan1Enable:p(0,'xsd:int'),Lan2Enable:p(0,'xsd:int'),SSID1Enable:p(false,'xsd:boolean')});
const wifi=()=>o({Enable:p(false,'xsd:boolean'),SSID:p('LAB'),KeyPassphrase:p('synthetic-wifi-placeholder'),BeaconType:p('11i'),Channel:p(1,'xsd:unsignedInt')});
const wan=(svc='INTERNET')=>o({Enable:p(false,'xsd:boolean'),Name:p('test1'),X_HW_VLAN:p(100,'xsd:int'),Username:p('synthetic-unused-user'),Password:p('synthetic-unused-placeholder'),ConnectionType:p('IP_Routed'),NATEnabled:p(true,'xsd:boolean'),X_HW_SERVICELIST:p(svc),X_HW_LANBIND:b()});
const wanIP=(svc='INTERNET')=>{const result=wan(svc);delete result.Username;delete result.Password;return Object.assign(result,{AddressingType:p('DHCP'),ExternalIPAddress:p('0.0.0.0'),SubnetMask:p('0.0.0.0'),DefaultGateway:p('0.0.0.0'),DNSServers:p(''),DNSEnabled:p(true,'xsd:boolean'),DNSOverrideAllowed:p(true,'xsd:boolean')});};
function initial(){return {_id:ID,_deviceId:{_Manufacturer:'Huawei',_ProductClass:'HG8245H5'},_lastInform:new Date(now).toISOString(),[root]:{ManagementServer:{ConnectionRequestURL:p('http://'+IP+':7547/abc')},LANDevice:{1:{WLANConfiguration:o({1:wifi()})}},WANDevice:{1:{WANConnectionDevice:o({1:{WANPPPConnection:o({1:wan()}),WANIPConnection:o({})},2:{WANPPPConnection:o({}),WANIPConnection:o({})}})}}}}}
const leaf=(d,path)=>path.split('.').reduce((a,k)=>a?.[k],d);
function fixture(opts={}){
 const d=initial(),hits=[],tasks=[],logs=[];let current=opts.pilot===undefined?{deviceId:ID,managementIp:IP}:opts.pilot;
 opts.modify?.(d,tasks);
 const request=async(url,config={})=>{
  const path=new URL(url).pathname,method=config.method||'GET';
  assert.equal(new URL(url).origin,'http://127.0.0.1:7557');
  assert.equal(config.redirect,'error');hits.push([method,path]);
  const response=(x,status=200,statusText='')=>new Response(JSON.stringify(x),{status,statusText});
  if(method==='GET'){
   if(path==='/presets')return response(opts.presets||[]);
   if(path==='/provisions')return response([]);
   if(path==='/tasks')return response(tasks);
   if(path==='/devices')return response([d]);
  }
  if(method==='DELETE'&&path.startsWith('/tasks/')){tasks.length=0;return response({});}
  if(method==='POST'&&path.endsWith('/tasks')){
   const x=JSON.parse(config.body);hits.at(-1).push(x.name,x);
   if(opts.pending===x.name){const t={_id:'a'.repeat(24),device:ID};tasks.push(t);return response(t,202,'queued');}
   if(opts.error===x.name)throw Error('simulated timeout');
   if(x.name==='setParameterValues'&&!opts.ignoreWrite){for(const [path,val] of x.parameterValues){const node=leaf(d,path);assert.ok(node,path);node._value=val;}}
   if(x.name==='addObject'){
    const parent=leaf(d,x.objectName),next=opts.wrongSlot??Math.max(0,...Object.keys(parent).filter(x=>/^\d+$/.test(x)).map(Number))+1;
    parent[next]=x.objectName===root+'.X_ZTE-COM_PortBinding'?o({WANInterface:p(''),LANInterface:p('')}):x.objectName===wp?wifi():x.objectName.endsWith('WANConnectionDevice')?o({WANPPPConnection:o({}),WANIPConnection:o({})}):x.objectName.endsWith('WANIPConnection')?wanIP(''):wan('');
    if(x.objectName!==wp&&x.objectName!==root+'.X_ZTE-COM_PortBinding'&&!x.objectName.endsWith('WANConnectionDevice')){parent[next].Name._value='';parent[next].X_HW_VLAN._value=0;if(parent[next].Username)parent[next].Username._value='';if(opts.missingStatic&&parent[next].AddressingType)parent[next].ExternalIPAddress._writable=false;opts.newWan?.(parent[next],x.objectName);}
   }
   if(x.name==='getParameterValues')opts.onGet?.(d,x.parameterNames);
   if(x.name==='deleteObject'){const a=x.objectName.split('.'),k=a.pop();delete leaf(d,a.join('.'))[k];}
   return response({_id:'a'.repeat(24),device:ID});
  }
  throw Error('unexpected path');
 };
 return {d,hits,logs,tasks,run:createManager({request,...(opts.auto?{}:{getPilot:()=>current}),now:()=>now,configuredNbi:async()=>opts.nbi||'http://127.0.0.1:7557/devices',presetApproval:async()=>opts.approved===true,audit:x=>logs.push(x)})};
}
const edit=(f,path,value,op='wifi-edit')=>f.run(op,{parameterPath:path,parameterValue:value,parameterType:'xsd:string'},ID,5);
const mutations=f=>f.hits.filter(x=>x[0]==='POST');
const lanPrefix=root+'.LANDevice.1.';
const csvPorts=[1,2,3,4].map(i=>lanPrefix+'LANEthernetInterfaceConfig.'+i).concat([1,5].map(i=>lanPrefix+'WLANConfiguration.'+i));
function addPorts(d){
 const lan=leaf(d,lanPrefix.slice(0,-1));lan.LANEthernetInterfaceConfig=o({1:o(),2:o(),3:o(),4:o()});lan.WLANConfiguration[5]=wifi();
}
function toFiber(row){
 delete row.X_HW_VLAN;delete row.X_HW_SERVICELIST;delete row.X_HW_LANBIND;
 Object.assign(row,{X_FH_ServiceList:p('INTERNET'),VLANID:p(100,'xsd:int'),VLANEnable:p(true,'xsd:boolean'),X_FH_LanInterface:p(''),ConnectionType:p('PPPoE_Routed'),PossibleConnectionTypes:p('PPPoE_Routed,PPPoE_Bridged,IP_Routed,IP_Bridged','xsd:string',false)});
}

const fiberPppPath=newParent+'.1';
const fiberMgmtPath=cp.replace('WANPPPConnection','WANIPConnection');
function hg6145Fixture({mode='',possible='',model='HG6145D2',resume=false,partialChange,ignoreWrite=false,onGet}={}){
 const newPpp=row=>{
  toFiber(row);row.X_FH_ServiceList._value='';row.VLANID._value=0;row.VLANEnable._value=false;
  row.Name._value='';row.Username._value='';row.Password._value='';row.ConnectionType._value=mode;
  if(possible===null)delete row.PossibleConnectionTypes;else row.PossibleConnectionTypes._value=possible;
  partialChange?.(row);
 };
 return fixture({ignoreWrite,onGet,newWan:newPpp,modify:d=>{
  d._deviceId={_Manufacturer:'FiberHome',_ProductClass:model};
  addPorts(d);const container=leaf(d,cp.split('.').slice(0,-2).join('.'));
  delete container.WANPPPConnection['1'];
  const management=wanIP('TR069,VOIP');toFiber(management);management.X_FH_ServiceList._value='TR069,VOIP';management.ConnectionType._value='IP_Routed';management.Enable._value=true;management.ExternalIPAddress._value=IP;management.Name._value='TR069_VOIP';container.WANIPConnection['1']=management;
  if(resume){const row=wan('');newPpp(row);leaf(d,newParent)['1']=row}
 }});
}
const fhBody={name:'SYNTHETIC-INTERNET',vlanId:200,username:'fixture-ppp',password:'synthetic-ppp-placeholder',bindings:{lan1:true,lan2:true,lan3:true,lan4:true,ssid1:true,ssid5:true}};
test('HG6145D2 with blank or absent PossibleConnectionTypes creates PPPoE_Routed only, preserving TR069/VOIP',async()=>{
 for(const possible of ['',null]){
  const f=hg6145Fixture({possible}),before=JSON.stringify(leaf(f.d,fiberMgmtPath));
  const r=await f.run('wan-ppp',fhBody,ID,5);
  assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.connectionPath,fiberPppPath);
  const row=leaf(f.d,fiberPppPath);assert.equal(row.ConnectionType._value,'PPPoE_Routed');assert.equal(row.Enable._value,true);assert.equal(row.VLANID._value,200);assert.equal(row.X_FH_ServiceList._value,'INTERNET');assert.equal(row.X_FH_LanInterface._value,csvPorts.join(','));
  assert.equal(JSON.stringify(leaf(f.d,fiberMgmtPath)),before);
  const writes=mutations(f).filter(h=>h[2]==='setParameterValues');
  assert.deepEqual(writes[0][3].parameterValues,[[fiberPppPath+'.ConnectionType','PPPoE_Routed','xsd:string']]);
  assert.deepEqual(writes.at(-1)[3].parameterValues,[[fiberPppPath+'.Enable',true,'xsd:boolean']]);
  assert.ok(writes.every(h=>h[3].parameterValues.every(([path])=>path.startsWith(fiberPppPath+'.'))));
 }
});
test('HG6145D2 avoids writing mode already initialized and never overrides a contradictory advertised mode',async()=>{
 const f=hg6145Fixture({mode:'PPPoE_Routed'});assert.equal((await f.run('wan-ppp',fhBody,ID,5)).status,200);
 assert.ok(!mutations(f).some(h=>h[3].parameterValues?.some(([path])=>path.endsWith('.ConnectionType'))));
 for(const opts of [{possible:'IP_Bridged'},{model:'UNVERIFIED-FIBERHOME'}]){
  const bad=hg6145Fixture(opts),r=await bad.run('wan-ppp',fhBody,ID,5);
  assert.equal(r.body.code,'DETAIL_PARTIAL');assert.equal(leaf(bad.d,fiberPppPath+'.Enable')._value,false);
  assert.ok(!mutations(bad).some(h=>h[2]==='setParameterValues'));
 }
});
test('HG6145D2 resumes a unique provably unused PPP slot without new AddObject or management writes',async()=>{
 const f=hg6145Fixture({resume:true,mode:'PPPoE_Routed'}),before=JSON.stringify(leaf(f.d,fiberMgmtPath));
 const r=await f.run('wan-ppp',fhBody,ID,5);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.connectionPath,fiberPppPath);
 assert.match(r.body.message,/dilanjutkan/);assert.ok(!mutations(f).some(h=>h[2]==='addObject'));assert.equal(JSON.stringify(leaf(f.d,fiberMgmtPath)),before);
 assert.equal((await f.run('wan-ppp',fhBody,ID,5)).status,409);
 assert.ok(!mutations(f).some(h=>h[2]==='addObject'));
});
test('HG6145D2 refuses reuse of ambiguous, active, bound, populated, or management-adjacent PPP slot',async()=>{
 for(const change of [
  row=>row.Enable._value=true,
  row=>row.Username._value='other-user',
  row=>row.VLANID._value=100,
  row=>row.X_FH_LanInterface._value=csvPorts[0],
  row=>row.Name._value='TR069',
  row=>delete row.Username._value,
  row=>row.ExternalIPAddress=p(IP)
 ]){
  const f=hg6145Fixture({resume:true,partialChange:change});const before=JSON.stringify(f.d);
  assert.equal((await f.run('wan-ppp',fhBody,ID,5)).status,409);
  assert.ok(mutations(f).every(h=>h[2]==='refreshObject'));assert.equal(JSON.stringify(f.d),before);
 }
 const f=hg6145Fixture({resume:true});
 leaf(f.d,newParent)['2']=structuredClone(leaf(f.d,fiberPppPath));
 assert.equal((await f.run('wan-ppp',fhBody,ID,5)).status,409);assert.equal(mutations(f).length,0);
 const sibling=hg6145Fixture({resume:true});
 leaf(sibling.d,newParent.replace('WANPPPConnection','WANIPConnection'))['1']=structuredClone(leaf(sibling.d,fiberMgmtPath));
 assert.equal((await sibling.run('wan-ppp',fhBody,ID,5)).status,409);assert.ok(mutations(sibling).every(h=>h[2]==='refreshObject'));
});
test('HG6145D2 never enables WAN when mode write readback fails',async()=>{
 const f=hg6145Fixture({ignoreWrite:true});
 const r=await f.run('wan-ppp',fhBody,ID,5);assert.equal(r.body.code,'DETAIL_PARTIAL');assert.equal(leaf(f.d,fiberPppPath+'.Enable')._value,false);
 assert.equal(mutations(f).filter(h=>h[2]==='setParameterValues').length,1);
});

test('HG6145D2 retrieves the exact typed ConnectionType if initial cache lacks the type',async()=>{
 const f=hg6145Fixture({partialChange:row=>{delete row.ConnectionType._type;delete row.ConnectionType._value},onGet:(d,names)=>{assert.deepEqual(names,[fiberPppPath+'.ConnectionType']);leaf(d,fiberPppPath).ConnectionType=p('PPPoE_Routed')}});
 const r=await f.run('wan-ppp',fhBody,ID,5);assert.equal(r.status,200,JSON.stringify(r));
 assert.equal(mutations(f).filter(h=>h[2]==='getParameterValues').length,1);
 assert.ok(!mutations(f).some(h=>h[3].parameterValues?.some(([path])=>path.endsWith('.ConnectionType'))));
});
