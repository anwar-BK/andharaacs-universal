import {configureEngine} from '../universal-engine.mjs';
configureEngine({ACS_NBI_URL:'http://127.0.0.1:7557',ACS_MANAGEMENT_CIDRS:'192.168.93.0/24,10.200.10.0/24'});
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createManager,parsePilot,targetFromDevice,installDetailManagement} from '../andhara-detail-management.mjs';
import {blockedRoute} from '../zak-v53-safety.mjs';

const ID='00259E-HG8245H5-TEST01',IP='192.168.93.55',now=Date.parse('2026-12-20T06:00:00Z'),root='InternetGatewayDevice';
const wp=root+'.LANDevice.1.WLANConfiguration', cp=root+'.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1', newParent=root+'.WANDevice.1.WANConnectionDevice.2.WANPPPConnection';
const p=(x,t='xsd:string',w=true)=>({_value:x,_type:t,_writable:w});
const o=(extra={},w=true)=>({_object:true,_writable:w,...extra});
const b=()=>o({Lan1Enable:p(0,'xsd:int'),Lan2Enable:p(0,'xsd:int'),SSID1Enable:p(false,'xsd:boolean')});
const wifi=()=>o({Enable:p(false,'xsd:boolean'),SSID:p('LAB'),KeyPassphrase:p('testpass123'),BeaconType:p('11i'),Channel:p(1,'xsd:unsignedInt')});
const wan=(svc='INTERNET')=>o({Enable:p(false,'xsd:boolean'),Name:p('test1'),X_HW_VLAN:p(100,'xsd:int'),Username:p('old-user'),Password:p('old-password'),ConnectionType:p('IP_Routed'),NATEnabled:p(true,'xsd:boolean'),X_HW_SERVICELIST:p(svc),X_HW_LANBIND:b()});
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
   if(x.name==='deleteObject'){const a=x.objectName.split('.'),k=a.pop();delete leaf(d,a.join('.'))[k];}
   return response({_id:'a'.repeat(24),device:ID});
  }
  throw Error('unexpected path');
 };
 return {d,hits,logs,tasks,run:createManager({request,...(opts.auto?{}:{getPilot:()=>current}),now:()=>now,configuredNbi:async()=>opts.nbi||'http://127.0.0.1:7557/devices',presetApproval:async()=>opts.approved===true,audit:x=>logs.push(x)})};
}
const edit=(f,path,value,op='wifi-edit')=>f.run(op,{parameterPath:path,parameterValue:value,parameterType:'xsd:string'},ID,5);
const mutations=f=>f.hits.filter(x=>x[0]==='POST');
test('read-only default; exact pilot and current address required',async()=>{
 for(const opts of [{pilot:null},{pilot:{deviceId:'other',managementIp:IP}},{pilot:{deviceId:ID,managementIp:'192.168.93.56'}},{nbi:'http://10.0.0.5:7557/devices'},{modify:d=>{d._lastInform='2000-01-01';}}]){
  const f=fixture(opts);assert.equal((await edit(f,wp+'.1.SSID','NEW')).body.success,false);assert.equal(mutations(f).length,0);
 }
 assert.equal(parsePilot({deviceId:ID,managementIp:'127.0.0.1'}),null);
 assert.equal(parsePilot({deviceId:ID,managementIp:'169.254.1.1'}),null);
});
test('SSID edit uses discovered type and proves cache equality',async()=>{const f=fixture();assert.equal((await edit(f,wp+'.1.SSID','NEW')).status,200);assert.equal(leaf(f.d,wp+'.1.SSID')._value,'NEW');assert.equal((await edit(f,wp+'.1.Enable',true)).status,200);assert.equal(leaf(f.d,wp+'.1.Enable')._value,true);assert.equal(f.logs.length,2);assert.ok(!JSON.stringify(f.logs).includes('NEW'));});
test('WiFi password valid, bad value denied, writable only',async()=>{const f=fixture();assert.equal((await edit(f,wp+'.1.KeyPassphrase','validpass123')).status,200);assert.equal((await edit(f,wp+'.1.KeyPassphrase','short')).status,400);assert.equal((await edit(f,wp+'.1.SSID','X'.repeat(33))).status,400);leaf(f.d,wp+'.1.SSID')._writable=false;assert.equal((await edit(f,wp+'.1.SSID','NEW')).status,409);assert.equal(mutations(f).length,1);assert.ok(!JSON.stringify(f.logs).includes('validpass123'));});
test('arbitrary management path, other root and wrong role route stay blocked',async()=>{const f=fixture();for(const path of [root+'.ManagementServer.URL','Device.WiFi.SSID.1.SSID',cp+'.X_HW_VLAN'])assert.equal((await edit(f,path,'1')).status,403);assert.equal(mutations(f).length,0);assert.equal(blockedRoute('/api/reboot-device','POST'),true);assert.equal(blockedRoute('/api/security-config/set-parameter','POST'),true);});
test('WAN edit type derived, management service and mgmt IP protected',async()=>{const f=fixture();assert.equal((await edit(f,cp+'.X_HW_VLAN','101','wan-edit')).status,200);assert.equal(leaf(f.d,cp+'.X_HW_VLAN')._value,101);leaf(f.d,cp+'.X_HW_SERVICELIST')._value='INTERNET,TR069';assert.equal((await edit(f,cp+'.X_HW_VLAN','102','wan-edit')).status,409);assert.equal((await f.run('wan-delete',{path:cp},ID,5)).status,409);leaf(f.d,cp+'.X_HW_SERVICELIST')._value='INTERNET';leaf(f.d,cp).ExternalIPAddress=p(IP);assert.equal((await edit(f,cp+'.X_HW_VLAN','102','wan-edit')).status,409);assert.equal(mutations(f).length,1);});
test('binding edit supports mixed integer and boolean metadata, refuses collisions',async()=>{const f=fixture();assert.equal((await edit(f,cp+'.X_HW_LANBIND',JSON.stringify({lan1:true,ssid1:true}),'wan-edit')).status,200);assert.equal(leaf(f.d,cp+'.X_HW_LANBIND.Lan1Enable')._value,1);assert.equal(leaf(f.d,cp+'.X_HW_LANBIND.SSID1Enable')._value,true);const existing=wan();existing.X_HW_LANBIND.Lan2Enable._value=1;leaf(f.d,newParent)['2']=existing;assert.equal((await edit(f,cp+'.X_HW_LANBIND',JSON.stringify({lan2:true}),'wan-edit')).status,409);});
test('pending HTTP202 cancelled by exact task id and is not success',async()=>{const f=fixture({pending:'setParameterValues'});const r=await edit(f,wp+'.1.SSID','NEW');assert.equal(r.status,409);assert.equal(r.body.code,'DETAIL_PENDING');assert.equal(mutations(f).length,1);assert.ok(f.hits.some(x=>x[0]==='DELETE'));});
test('uncertain timeout never retries and no false success on cache mismatch',async()=>{for(const opts of [{error:'setParameterValues'},{ignoreWrite:true}]){const f=fixture(opts);assert.equal((await edit(f,wp+'.1.SSID','NEW')).status,409);assert.equal(mutations(f).length,1);}});
test('queue, preset and full queue protections',async()=>{for(const opts of [{modify:(d,t)=>t.push({device:ID})},{modify:(d,t)=>t.push(...[1,2,3].map(i=>({device:'other'+i})))},{presets:[{_id:'unreviewed'}]}]){const f=fixture(opts);assert.equal((await edit(f,wp+'.1.SSID','NEW')).status,409);assert.equal(mutations(f).length,0);}});
test('SSID AddObject actual instance confirmed and fixed-slot not duplicated',async()=>{const f=fixture();assert.equal((await f.run('wifi-add',{instance:2},ID,5)).status,200);assert.ok(leaf(f.d,wp+'.2'));assert.equal((await f.run('wifi-add',{instance:2},ID,5)).status,409);assert.equal(mutations(f).filter(x=>x[2]==='addObject').length,1);const fixed=fixture({modify:d=>leaf(d,wp)._writable=false});assert.equal((await fixed.run('wifi-add',{instance:2},ID,5)).status,409);assert.equal(mutations(fixed).length,0);});
test('wrong allocated SSID does not report success or retry',async()=>{const f=fixture({wrongSlot:4});assert.equal((await f.run('wifi-add',{instance:2},ID,5)).status,409);assert.equal(mutations(f).length,1);});
test('WAN PPP creation validates new exact instance, config and enables',async()=>{const f=fixture();const r=await f.run('wan-ppp',{name:'new-lab',username:'new-user',password:'new-password',vlanId:150,bindings:{lan1:true}},ID,5);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.connectionPath,newParent+'.1');assert.equal(leaf(f.d,newParent+'.1.X_HW_VLAN')._value,150);assert.equal(leaf(f.d,newParent+'.1.Enable')._value,true);assert.equal(leaf(f.d,cp+'.X_HW_VLAN')._value,100);assert.equal(mutations(f).filter(x=>x[2]==='addObject').length,1);assert.equal((await f.run('wan-ppp',{name:'new-lab',username:'new-user',password:'new-password',vlanId:150,bindings:{lan1:true}},ID,5)).status,409);});
test('WAN bridge and safe new container, ambiguous pending add stops workflow',async()=>{const f=fixture({modify:d=>delete leaf(d,root+'.WANDevice.1.WANConnectionDevice')['2']});const r=await f.run('wan-bridge',{name:'bridge',vlanId:155,bindings:{lan2:true}},ID,5);assert.equal(r.status,200,JSON.stringify(r));assert.equal(leaf(f.d,r.body.connectionPath+'.ConnectionType')._value,'IP_Bridged');const q=fixture({pending:'addObject'});assert.equal((await q.run('wan-bridge',{vlanId:155,bindings:{lan2:true}},ID,5)).status,409);assert.equal(mutations(q).length,1);});
test('delete confirmed only known nonmanagement WAN',async()=>{const f=fixture();assert.equal((await f.run('wan-delete',{path:cp},ID,5)).status,200);assert.equal(leaf(f.d,cp),undefined);});
test('mount keeps guard and requires admin recheck before lock',async()=>{const endpoints=new Map();let lock=0;const app={post:(p,a,h)=>endpoints.set(p,h)};installDetailManagement(app,()=>{},{tryLock:()=>{lock++;return false;},unlock:()=>{},adminCheck:async()=>false,configuredNbi:async()=>''});const call=endpoints.get('/api/ssid-config/set-parameter');const res={set(){},status(n){this.code=n;return this;},json(x){this.body=x;return this;}};await call({user:{role:'admin',userId:1},is:()=>true,body:{}},res);assert.equal(res.code,403);assert.equal(lock,0);assert.equal(blockedRoute('/api/add-wan-ppp/xcmcc/test','POST'),true);});

test('automatic management without installer ONT selection; exact target and trusted management IP',async()=>{
 const f=fixture({auto:true});
 assert.equal((await edit(f,wp+'.1.SSID','AUTO')).status,200);
 assert.equal(leaf(f.d,wp+'.1.SSID')._value,'AUTO');
 const g=fixture({auto:true,modify:d=>{d._id='00259E-HG8245H5-TEST02';leaf(d,root+'.ManagementServer.ConnectionRequestURL')._value='http://10.200.10.9:7547/cr';}});
 assert.equal((await g.run('wifi-edit',{parameterPath:wp+'.1.SSID',parameterValue:'AUTO2'},g.d._id,5)).status,200);
 assert.equal(leaf(g.d,wp+'.1.SSID')._value,'AUTO2');
});
test('automatic management refuses unsafe targets and stale inform before mutating',async()=>{
 for(const url of ['http://127.0.0.1:7557/devices','http://192.168.1.1/','http://10.200.10.255/','http://169.254.169.254/','http://example.com/','http://user:pass@192.168.93.55/']){
  const f=fixture({auto:true,modify:d=>{leaf(d,root+'.ManagementServer.ConnectionRequestURL')._value=url;}});
  assert.equal((await edit(f,wp+'.1.SSID','NOPE')).body.success,false);
  assert.equal(mutations(f).length,0);
 }
 const f=fixture({auto:true,modify:d=>{d._lastInform='2000-01-01';}});
 assert.equal((await edit(f,wp+'.1.SSID','NOPE')).status,409);assert.equal(mutations(f).length,0);
});

const staticBody={name:'static-lab',vlanId:150,bindings:{lan1:true},ipAddress:'192.0.2.10',subnetMask:'255.255.255.0',gateway:'192.0.2.1',dns1:'1.1.1.1',dns2:'8.8.8.8',natEnabled:true};
test('Static WAN creates a new routed WANIPConnection, configures complete IPv4 and enables after verified write',async()=>{
 const f=fixture();const r=await f.run('wan-static',staticBody,ID,5);
 assert.equal(r.status,200,JSON.stringify(r));assert.match(r.body.connectionPath,/WANIPConnection\.1$/);
 const path=r.body.connectionPath;
 for(const [k,value] of Object.entries({ConnectionType:'IP_Routed',AddressingType:'Static',ExternalIPAddress:staticBody.ipAddress,SubnetMask:staticBody.subnetMask,DefaultGateway:staticBody.gateway,DNSServers:'1.1.1.1,8.8.8.8',X_HW_SERVICELIST:'INTERNET',X_HW_VLAN:150,NATEnabled:true,DNSEnabled:true,DNSOverrideAllowed:false,Enable:true}))assert.equal(leaf(f.d,path+'.'+k)._value,value,k);
 assert.equal(leaf(f.d,cp+'.X_HW_VLAN')._value,100);assert.equal(leaf(f.d,cp+'.Username')._value,'old-user');
 const writes=mutations(f).filter(h=>h[2]==='setParameterValues');
 assert.equal(writes.at(-1)[3].parameterValues[0][0],path+'.Enable');
 assert.equal(writes.at(-1)[3].parameterValues[0][1],true);
});
test('DHCP WAN creates routed WANIPConnection with automatic addressing and optional NAT; no manual IP values',async()=>{
 const f=fixture();const r=await f.run('wan-dhcp',{name:'dhcp-lab',vlanId:152,bindings:{lan2:true},natEnabled:false},ID,5);
 assert.equal(r.status,200,JSON.stringify(r));assert.equal(leaf(f.d,r.body.connectionPath+'.AddressingType')._value,'DHCP');assert.equal(leaf(f.d,r.body.connectionPath+'.ConnectionType')._value,'IP_Routed');assert.equal(leaf(f.d,r.body.connectionPath+'.NATEnabled')._value,false);
 assert.ok(!mutations(f).filter(h=>h[2]==='setParameterValues').some(h=>h[3].parameterValues.some(([p])=>/\.(?:ExternalIPAddress|SubnetMask|DefaultGateway|DNSServers)$/.test(p))));
});
test('invalid static input is rejected before any CPE mutation, including management IP and duplicate WAN',async()=>{
 for(const change of [{ipAddress:'x'},{ipAddress:'192.0.2.0'},{ipAddress:'192.0.2.255'},{subnetMask:'255.0.255.0'},{gateway:'192.0.3.1'},{dns1:''},{dns2:'1.1.1.1'},{ipAddress:IP,gateway:'192.168.93.1'},{natEnabled:'true'},{vlanId:100}]){
 const f=fixture();const r=await f.run('wan-static',{...staticBody,...change},ID,5);assert.equal(r.body.success,false,JSON.stringify(change));assert.equal(mutations(f).length,0,JSON.stringify(change));}
 const f=fixture({modify:d=>leaf(d,cp).ExternalIPAddress=p(staticBody.ipAddress)});
 assert.equal((await f.run('wan-static',staticBody,ID,5)).status,409);assert.equal(mutations(f).length,0);
});
test('when Static fields are not writable, new WAN stays disabled and no repeat AddObject occurs',async()=>{
 const f=fixture({missingStatic:true});const r=await f.run('wan-static',staticBody,ID,5);assert.equal(r.body.code,'DETAIL_PARTIAL');assert.equal(r.body.success,false);
 const path=root+'.WANDevice.1.WANConnectionDevice.2.WANIPConnection.1';assert.equal(leaf(f.d,path+'.Enable')._value,false);
 assert.equal(mutations(f).filter(h=>h[2]==='addObject').length,1);
});
test('static IP edit checks combined IP settings and refuses management, PPP and DHCP paths',async()=>{
 const path=root+'.WANDevice.1.WANConnectionDevice.2.WANIPConnection.1';
 const make=()=>fixture({modify:d=>{const x=wanIP();x.AddressingType._value='Static';x.ExternalIPAddress._value='192.0.2.10';x.SubnetMask._value='255.255.255.0';x.DefaultGateway._value='192.0.2.1';x.DNSServers._value='1.1.1.1';leaf(d,path.slice(0,-2))['1']=x;}});
 const f=make();const valid=await edit(f,path+'.ExternalIPAddress','192.0.2.11','wan-edit');assert.equal(valid.status,200,JSON.stringify(valid));
 assert.equal((await edit(f,path+'.DefaultGateway','192.0.3.1','wan-edit')).status,400);assert.equal((await edit(f,cp+'.ExternalIPAddress','192.0.2.3','wan-edit')).status,403);
 leaf(f.d,path+'.AddressingType')._value='DHCP';assert.equal((await edit(f,path+'.ExternalIPAddress','192.0.2.12','wan-edit')).status,403);leaf(f.d,path+'.AddressingType')._value='Static';leaf(f.d,path+'.X_HW_SERVICELIST')._value='TR069,INTERNET';assert.equal((await edit(f,path+'.ExternalIPAddress','192.0.2.12','wan-edit')).status,409);assert.equal(mutations(f).length,1);
});
test('new static and DHCP endpoints are mounted under the same admin guard; unknown variant blocked',()=>{
 const paths=[];installDetailManagement({post:(p)=>paths.push(p)},()=>{},{});
 for(const k of ['static','dhcp']){assert.ok(paths.includes('/api/add-wan-'+k+'/:deviceId'));assert.ok(paths.includes('/api/add-wan-'+k+'/huawei/:deviceId'));assert.equal(blockedRoute('/api/add-wan-'+k+'/unknown/other','POST'),true)}
});

const lanPrefix=root+'.LANDevice.1.';
const csvPorts=[1,2,3,4].map(i=>lanPrefix+'LANEthernetInterfaceConfig.'+i).concat([1,5].map(i=>lanPrefix+'WLANConfiguration.'+i));
function addPorts(d){
 const lan=leaf(d,lanPrefix.slice(0,-1));lan.LANEthernetInterfaceConfig=o({1:o(),2:o(),3:o(),4:o()});lan.WLANConfiguration[5]=wifi();
}
function toFiber(row){
 delete row.X_HW_VLAN;delete row.X_HW_SERVICELIST;delete row.X_HW_LANBIND;
 Object.assign(row,{X_FH_ServiceList:p('INTERNET'),VLANID:p(100,'xsd:int'),VLANEnable:p(true,'xsd:boolean'),X_FH_LanInterface:p(''),ConnectionType:p('PPPoE_Routed'),PossibleConnectionTypes:p('PPPoE_Routed,PPPoE_Bridged,IP_Routed,IP_Bridged','xsd:string',false)});
}
test('FiberHome edits exact VLAN and CSV of six real LAN/WLAN paths (over 256 bytes)',async()=>{
 const f=fixture({modify:d=>{addPorts(d);toFiber(leaf(d,cp));}});
 const r=await f.run('wan-edit',{parameters:[{path:cp+'.AndharaVlan',value:'222'},{path:cp+'.AndharaBinding',value:{lan1:true,lan2:true,lan3:true,lan4:true,ssid1:true,ssid5:true}}]},ID,5);
 assert.equal(r.status,200,JSON.stringify(r));assert.equal(leaf(f.d,cp+'.VLANID')._value,222);assert.equal(leaf(f.d,cp+'.X_FH_LanInterface')._value,csvPorts.join(','));
});
test('FiberHome WAN PPPoE, WAN PPP bridge and WAN IP bridge use discovered modes',async()=>{
 for(const [kind,body,expected] of [
 ['wan-ppp',{username:'lab-new',password:'lab-test'},'PPPoE_Routed'],
 ['wan-bridge',{bridgeSlot:'ppp',service:'OTHER'},'PPPoE_Bridged'],
 ['wan-bridge',{bridgeSlot:'ip',service:'INTERNET'},'IP_Bridged'],
 ['wan-static',{...staticBody},'IP_Routed']]){
 const f=fixture({modify:d=>{addPorts(d);toFiber(leaf(d,cp));},newWan:(row,parent)=>{toFiber(row);row.X_FH_ServiceList._value='';row.VLANID._value=0;row.VLANEnable._value=false;if(parent.endsWith('WANIPConnection'))row.ConnectionType._value='IP_Routed';}});
 const r=await f.run(kind,{vlanId:150,bindings:{lan1:true,ssid5:true},...body},ID,5);
 assert.equal(r.status,200,JSON.stringify(r));const n=leaf(f.d,r.body.connectionPath);
 assert.equal(n.ConnectionType._value,expected);assert.equal(n.X_FH_ServiceList._value,body.service||'INTERNET');assert.equal(n.VLANEnable._value,true);assert.equal(n.Enable._value,true);assert.equal(leaf(f.d,cp+'.VLANID')._value,100);
 }
});
test('mixed FiberHome TR069 + INTERNET is protected, no change to maintenance WAN',async()=>{
 const f=fixture({modify:d=>{toFiber(leaf(d,cp));leaf(d,cp+'.X_FH_ServiceList')._value='TR069,INTERNET';}});
 assert.equal((await edit(f,cp+'.AndharaVlan',100,'wan-edit')).status,409);
 assert.equal((await f.run('wan-delete',{path:cp},ID,5)).status,409);assert.equal(mutations(f).length,0);
});
test('ZTE F670L-style binding exact WANInterface match and CSV update only corresponding row',async()=>{
 const table=root+'.X_ZTE-COM_PortBinding';
 const f=fixture({modify:d=>{addPorts(d);const row=leaf(d,cp);delete row.X_HW_VLAN;delete row.X_HW_SERVICELIST;delete row.X_HW_LANBIND;row['X_ZTE-COM_VLANID']=p(100,'xsd:int');row['X_ZTE-COM_ServiceList']=p('INTERNET');d[root]['X_ZTE-COM_PortBinding']=o({7:o({WANInterface:p(cp+'.'),LANInterface:p('')}),9:o({WANInterface:p(cp.replace(/\.1$/,'.2')),LANInterface:p(csvPorts[2])})});}});
 const r=await edit(f,cp+'.AndharaBinding',{lan1:true,ssid5:true},'wan-edit');assert.equal(r.status,200,JSON.stringify(r));assert.equal(leaf(f.d,table+'.7.LANInterface')._value,[csvPorts[0],csvPorts[5]].join(','));assert.equal(leaf(f.d,table+'.9.LANInterface')._value,csvPorts[2]);leaf(f.d,table)['8']=o({WANInterface:p(cp),LANInterface:p('')});
 assert.equal((await edit(f,cp+'.AndharaBinding',{lan2:true},'wan-edit')).status,409);assert.equal(mutations(f).length,1);
});
test('CIOT parent VLAN only with sole WAN child; unrelated shared link never modified',async()=>{
 const parent=cp.split('.').slice(0,-2).join('.');
 const f=fixture({modify:d=>{addPorts(d);const row=leaf(d,cp);delete row.X_HW_VLAN;delete row.X_HW_SERVICELIST;delete row.X_HW_LANBIND;row['X_CT-COM_ServiceList']=p('INTERNET');row['X_CT-COM_LanInterface']=p('');leaf(d,parent)['X_CT-COM_WANGponLinkConfig']=o({VLANIDMark:p(100,'xsd:int')});}});
 assert.equal((await edit(f,cp+'.AndharaVlan','150','wan-edit')).status,200);assert.equal(leaf(f.d,parent+'.X_CT-COM_WANGponLinkConfig.VLANIDMark')._value,150);
 leaf(f.d,parent+'.WANIPConnection')['1']=wanIP();assert.equal((await edit(f,cp+'.AndharaVlan','160','wan-edit')).status,409);assert.equal(mutations(f).length,1);
});
test('TR-181 WiFi editing maps SSID reference exactly, does not assume AccessPoint index',async()=>{
 const f=fixture({auto:true,modify:d=>{delete d[root];d.Device={ManagementServer:{ConnectionRequestURL:p('http://'+IP+'/cr')},WiFi:{SSID:o({2:o({SSID:p('LAB'),Enable:p(true,'xsd:boolean')})}),AccessPoint:o({7:o({SSIDReference:p('Device.WiFi.SSID.2.'),Security:o({ModeEnabled:p('WPA2-Personal'),KeyPassphrase:p('old-test-pass')})}),8:o({SSIDReference:p('Device.WiFi.SSID.9'),Security:o({ModeEnabled:p('WPA2-Personal')})})})}};}});
 assert.equal((await edit(f,'Device.WiFi.SSID.2.SSID','NEW')).status,200);
 assert.equal((await edit(f,'Device.WiFi.AccessPoint.7.Security.ModeEnabled','None')).status,200);
 assert.equal((await edit(f,'Device.WiFi.AccessPoint.8.Security.ModeEnabled','None')).status,403);
 assert.equal((await f.run('wan-static',staticBody,ID,5)).status,409);
 assert.equal(mutations(f).length,2);
});
test('operator-reviewed existing preset allows explicit operation, never permits arbitrary path',async()=>{
 const f=fixture({presets:[{_id:'operator-reviewed'}],approved:true});
 assert.equal((await edit(f,wp+'.1.SSID','REVIEWED')).status,200);
 assert.equal((await edit(f,root+'.ManagementServer.URL','https://example.invalid/')).status,403);
});
test('ZTE relation-table creation binds new disabled WAN using the exact allocated relation',async()=>{
 const table=root+'.X_ZTE-COM_PortBinding';
 const toZte=row=>{delete row.X_HW_VLAN;delete row.X_HW_SERVICELIST;delete row.X_HW_LANBIND;row['X_ZTE-COM_VLANID']=p(100,'xsd:int');row['X_ZTE-COM_ServiceList']=p('INTERNET');};
 const f=fixture({modify:d=>{addPorts(d);toZte(leaf(d,cp));d[root]['X_ZTE-COM_PortBinding']=o({7:o({WANInterface:p(cp+'.'),LANInterface:p(csvPorts[1])})});},newWan:row=>{toZte(row);row['X_ZTE-COM_ServiceList']._value='';row['X_ZTE-COM_VLANID']._value=0;}});
 const r=await f.run('wan-dhcp',{vlanId:250,bindings:{lan1:true,ssid5:true},natEnabled:true},ID,5);assert.equal(r.status,200,JSON.stringify(r));
 assert.equal(leaf(f.d,table+'.8.WANInterface')._value,r.body.connectionPath+'.');
 assert.equal(leaf(f.d,table+'.8.LANInterface')._value,[csvPorts[0],csvPorts[5]].join(','));
 assert.equal(leaf(f.d,table+'.7.WANInterface')._value,cp+'.');assert.equal(leaf(f.d,table+'.7.LANInterface')._value,csvPorts[1]);
 assert.equal(leaf(f.d,r.body.connectionPath+'.Enable')._value,true);
});
