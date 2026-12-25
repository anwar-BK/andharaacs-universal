import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {execFileSync} from 'node:child_process';
import {createSystemControl,WEB_PATHS,installSystemControl} from '../andhara-system-control.mjs';
import {patchSystemBundle} from '../system-ui-bridge.mjs';
const id='00259E-HG8145V5-TEST', fixed=Date.now(), ip='10.0.20.18';
const node=(value,type='xsd:boolean',writable=true)=>({_value:value,_type:type,_writable:writable});
function fake(options={}){
 let now=fixed, data={_id:id,_lastInform:new Date(fixed).toISOString(),_deviceId:{_Manufacturer:'Huawei',_ProductClass:'HG8145V5'},InternetGatewayDevice:{ManagementServer:{ConnectionRequestURL:node('http://'+ip+':7547/request','xsd:string')},X_HW_Security:{AclServices:{HTTPWanEnable:node(false),HTTPSWanEnable:node('0','xsd:string')}}}};
 const tasks=[],deletes=[],probes=[], root='http://127.0.0.1:7557';let status=options.status||200;
 const response=(code,body)=>({status:code,ok:code>=200&&code<300,json:async()=>body});
 const request=async(url,opt)=>{
  const u=new URL(url),p=u.pathname,method=opt.method||'GET';
  if(method==='POST'){
   const body=JSON.parse(opt.body);tasks.push({path:p,body,query:u.search});
   if(status===200&&body.name==='setParameterValues'){
    const [path,v]=body.parameterValues[0];const l=path.split('.').reduce((x,k)=>x[k],data);if(!options.noVerify)l._value=v;
   }
   return response(status,{_id:'112233445566778899001122',device:id,name:body.name});
  }
  if(method==='DELETE'){deletes.push(p);return response(200,{})}
  if(p==='/devices'){const q=JSON.parse(u.searchParams.get('query'));return response(200,q._id?[data]:[data,...(options.duplicate?[{...data,_id:'OTHER'}]:[])])}
  if(p==='/tasks')return response(200,options.pending?[{device:id}]:(options.otherTasks||[]));
  if(p==='/presets')return response(200,options.presets||[]);
  if(p==='/provisions')return response(200,[]);
  throw Error('Unexpected '+p)
 };
 const manage=createSystemControl({root:()=>root,configuredNbi:async()=>root+'/devices',managementCidrs:()=>options.scope||['10.0.20.0/24'],getLocal:()=>[],request,now:()=>now,probe:async(ip,port)=>{probes.push([ip,port]);return port===443}});
 return {manage,data,tasks,deletes,probes,advance:m=>{now+=m}};
}
test('only typed known HTTP parameter changes; verify write and reject unrestricted enable',async()=>{
 const f=fake();
 assert.equal((await f.manage('web',id,{protocol:'http',enabled:true})).status,400);
 assert.equal((await f.manage('web',id,{protocol:'firewall',enabled:true,restrictedNetwork:true})).status,400);
 assert.equal(f.tasks.length,0);
 const r=await f.manage('web',id,{protocol:'http',enabled:true,restrictedNetwork:true});assert.equal(r.status,200);assert.equal(r.body.http.value,true);
 assert.deepEqual(f.tasks[0].body,{name:'setParameterValues',parameterValues:[[WEB_PATHS.http,true,'xsd:boolean']],expiry:25});
 assert.match(f.tasks[0].query,/connection_request/);
 const https=await f.manage('web',id,{protocol:'https',enabled:true,restrictedNetwork:true});assert.equal(https.status,200);assert.deepEqual(f.tasks[1].body.parameterValues,[[WEB_PATHS.https,'1','xsd:string']]);
 assert.equal((await f.manage('web',id,{protocol:'http',enabled:false})).status,200);
});
test('unknown or read-only firmware and unverified readback fail closed',async()=>{
 const f=fake();delete f.data.InternetGatewayDevice.X_HW_Security.AclServices.HTTPWanEnable;
 assert.equal((await f.manage('web',id,{protocol:'http',enabled:true,restrictedNetwork:true})).status,409);assert.equal(f.tasks.length,0);
 const g=fake({noVerify:true});assert.equal((await g.manage('web',id,{protocol:'http',enabled:true,restrictedNetwork:true})).body.code,'SYSTEM_UNVERIFIED');
});
test('reboot requires confirmation, uses bounded immediate operation and cooldown',async()=>{
 const f=fake();
 assert.equal((await f.manage('reboot',id,{})).status,400);
 assert.equal((await f.manage('reboot',id,{confirmed:true})).status,200);
 assert.deepEqual(f.tasks[0].body,{name:'reboot',expiry:25});
 assert.equal((await f.manage('reboot',id,{confirmed:true})).status,429);assert.equal(f.tasks.length,1);
 f.advance(181000);assert.equal((await f.manage('reboot',id,{confirmed:true})).status,200);
});
test('202 must not be reported as success; only exact task cancelled; no automatic retry',async()=>{
 const f=fake({status:202});
 assert.equal((await f.manage('reboot',id,{confirmed:true})).body.code,'SYSTEM_PENDING');
 assert.deepEqual(f.deletes,['/tasks/112233445566778899001122']);assert.equal(f.tasks.length,1);
 assert.equal((await f.manage('reboot',id,{confirmed:true})).status,429);assert.equal(f.tasks.length,1);
});
test('scope, duplicate target, stale inform and same ONT task queue',async()=>{
 for(const opts of [{scope:['10.0.99.0/24']},{duplicate:true},{pending:true}]){
 const f=fake(opts);assert.equal((await f.manage('reboot',id,{confirmed:true})).status,409);assert.equal(f.tasks.length,0);
 }
 const f=fake();f.advance(601000);assert.equal((await f.manage('reboot',id,{confirmed:true})).status,409);assert.equal(f.tasks.length,0);
});
test('refresh mapped object only; TCP check fixed ports on verified target, no CPE mutation',async()=>{
 const f=fake();assert.equal((await f.manage('refresh',id)).status,200);assert.equal(f.tasks[0].body.name,'refreshObject');assert.match(f.tasks[0].body.objectName,/X_HW_Security.AclServices$/);
 const r=await f.manage('check',id);assert.deepEqual(r.body.ports,{http:false,https:true});assert.deepEqual(f.probes,[[ip,80],[ip,443]]);assert.equal(f.tasks.length,1);
 const g=fake({duplicate:true});assert.equal((await g.manage('check',id)).status,409);assert.equal(g.probes.length,0);
});
test('verified database admin and common lock required for mutations',async()=>{
 const routes={};const auth=(req,res,next)=>next();
 const app={get:(p,...h)=>routes[p]=h,post:(p,...h)=>routes[p]=h};
 installSystemControl(app,auth,{tryLock:()=>false,unlock:()=>{},adminCheck:async id=>id===1});
 const handler=routes['/api/andhara-system/:id/reboot'][1];
 const invoke=async user=>{let status=200;const r={set(){return this},status(s){status=s;return this},json(b){return {status,b}}};return handler({user,params:{id},is:()=>true,body:{confirmed:true}},r)};
 assert.equal((await invoke({role:'admin',userId:2})).status,403);
 assert.equal((await invoke({role:'admin',userId:1,tokenType:'portal'})).status,403);
 assert.equal((await invoke({role:'admin',userId:1})).status,429);
});
test('both compiled UIs preserve notification/ping and replace old reboot request',()=>{
 const files=process.env.ANDHARA_SYSTEM_FIXTURES?.split(':')||[new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url)];
 for(const file of files){const s=fs.readFileSync(file,'utf8'),p=patchSystemBundle(s);execFileSync(process.execPath,['--input-type=module','--check'],{input:p});assert.match(p,/function andharaSystemControlR1/);assert.match(p,/andhara-system\/\$\{encodeURIComponent\(d\)\}\/reboot/);assert.match(p,/JSON.stringify\(\{confirmed:true\}\)/);if(s.includes('andharaNotificationReadR1'))assert.match(p,/andharaNotificationReadR1/);if(s.includes('data-andhara-ping-r1'))assert.match(p,/data-andhara-ping-r1/);assert.throws(()=>patchSystemBundle(p))}
});

test('all scope permits registered ONT on an unlisted routed network',async()=>{
 const f=fake({scope:['all']});
 f.data.InternetGatewayDevice.ManagementServer.ConnectionRequestURL._value='http://50.50.50.251:7547/';
 const r=await f.manage('web',id,{protocol:'http',enabled:true,restrictedNetwork:true});
 assert.equal(r.status,200);assert.equal(f.tasks.length,1);
});

test('manual reboot works with existing presets and unrelated tasks without global approval',async()=>{const f=fake({presets:[{_id:'existing'}],otherTasks:[1,2,3,4].map(i=>({device:'other'+i,name:'reboot'}))});assert.equal((await f.manage('reboot',id,{confirmed:true})).status,200);assert.equal(f.tasks.length,1);});
