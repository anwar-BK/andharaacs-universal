import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAutoCr} from '../auto-cr.mjs';
import {parseEngine,configureEngine} from '../universal-engine.mjs';
import {makeManual} from '../zak-v53-safety.mjs';

const base={ACS_NBI_URL:'http://127.0.0.1:7557',ACS_ENGINE_MODE:'managed-local',ACS_MANUAL_REFRESH:'true',ACS_MANAGEMENT_CIDRS:'10.0.20.0/24'};
const cfg=configureEngine(base);
const OLD='00259E-HG8145V5-OLD', A='00259E-HG8145V5-NEW', B='001141-TR181-NEW';
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
function fixture(t,overrides={}){
 const dir=mkdtempSync(join(tmpdir(),'autocr-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const devs=new Map(),tasks=new Map(),posts=[],hits=[];
 let at=Date.parse('2026-12-24T01:00:00Z'),n=0,licensed=true,legacy=false,approved=false,presets=[],ambiguous=false;
 const put=(id,root='InternetGatewayDevice',opts={})=>{
  const mgmt={ConnectionRequestUsername:{_writable:true,_value:'previous'},ConnectionRequestPassword:{_writable:true,_value:''},ConnectionRequestURL:{_value:'http://10.0.20.18:7547/'}};
  devs.set(id,{_id:id,_registered:new Date(at).toISOString(),_lastInform:new Date(at).toISOString(),[root]:opts.discover?{_object:true}:{ManagementServer:mgmt},...opts.extra});
  return devs.get(id);
 };
 put(OLD);at+=1000;
 const request=async(url,opts={})=>{
  const u=new URL(url),query=JSON.parse(u.searchParams.get('query')||'{}');hits.push([opts.method||'GET',u.pathname]);
  if(u.pathname==='/devices')return response([...devs.values()].filter(d=>!query._id||d._id===query._id));
  if(u.pathname==='/tasks')return response([...tasks.values()]);
  if(u.pathname==='/presets')return response(presets);
  if(u.pathname==='/provisions')return response([{_id:'operator',script:'example'}]);
  const id=decodeURIComponent(u.pathname.split('/')[2]);
  if(opts.method==='POST'&&u.pathname.endsWith('/tasks')){
   const p=JSON.parse(opts.body);const task={...p,_id:(++n).toString(16).padStart(24,'0'),device:id,expiry:new Date(at+86400000).toISOString()};
   posts.push({id,p,verify:u.searchParams.has('connection_request')});
   if(ambiguous)throw Error('lost response');
   if(u.searchParams.has('connection_request'))return response(task,200);
   tasks.set(task._id,task);return response(task,202);
  }
  throw Error('unexpected call '+u.pathname);
 };
 const complete=()=>{
  const [tid,task]=tasks.entries().next().value;
  const d=devs.get(task.device),root=(task.parameterValues?.[0]?.[0]||task.objectName).split('.')[0];
  if(task.name==='setParameterValues')for(const [p,v] of task.parameterValues)d[root].ManagementServer[p.split('.').at(-1)]._value=v;
  else if(task.name==='refreshObject')d[root].ManagementServer={ConnectionRequestUsername:{_writable:true,_value:'x'},ConnectionRequestPassword:{_writable:true,_value:''},ConnectionRequestURL:{_value:'http://10.0.20.18:7547/'}};
  tasks.delete(tid);return task;
 };
 const opts={dir,cfg,defaultEnabled:true,licenseActive:()=>licensed,legacy:()=>legacy,presetApproval:async()=>approved,request,now:()=>at,schedule:()=>null,log:()=>{},...overrides};
 let worker=createAutoCr(opts);
 return {dir,devs,tasks,posts,hits,put,complete,opts,get worker(){return worker},restart(){worker.stop();worker=createAutoCr(opts);},advance(ms=60000){at+=ms;},license(v){licensed=v},legacy(v){legacy=v},presets(v,allow=false){presets=v;approved=allow},ambiguous(){ambiguous=true},state(){return JSON.parse(readFileSync(join(dir,'auto-cr-state.json'),'utf8'))}};
}
test('baseline protects all existing IDs and enrollment is one-time across restart, TR-098, TR-181',async t=>{
 const f=fixture(t);await f.worker.tick();assert.equal(f.worker.status().protected,1);
 f.advance();f.put(A);f.put(B,'Device',{discover:true});
 await f.worker.tick();assert.equal(f.posts.length,1);assert.equal(f.posts[0].id,A);
 const task=[...f.tasks.values()][0];assert.equal(f.worker.ownsTask(task),true);
 assert.equal(f.worker.ownsTask({...task,parameterValues:[[task.parameterValues[0][0],'changed','xsd:string']]}),false);
 assert.equal(f.worker.ownsTask({...task,_id:'ffffffffffffffffffffffff'}),false);
 f.restart();assert.equal(f.worker.ownsTask(task),true);f.advance();await f.worker.tick();assert.equal(f.posts[1].id,B);assert.equal(f.posts[1].p.name,'refreshObject');
 f.complete();f.advance();await f.worker.tick();assert.equal(f.posts[2].verify,true);assert.equal(f.posts[2].id,A);
 f.complete();f.advance();await f.worker.tick();assert.equal(f.posts[3].p.parameterValues[0][0],'Device.ManagementServer.ConnectionRequestUsername');
 assert.notEqual(f.posts[0].p.parameterValues[1][1],f.posts[3].p.parameterValues[1][1]);
 f.complete();f.advance();await f.worker.tick();assert.equal(f.worker.status().counts.ready,2);
 f.restart();f.advance();await f.worker.tick();assert.equal(f.posts.length,5);
 assert.ok(f.posts.every(p=>p.id!==OLD));assert.equal(statSync(join(f.dir,'auto-cr-state.json')).mode&0o777,0o600);
 assert.ok(!readFileSync(join(f.dir,'auto-cr-state.json'),'utf8').includes(f.posts[0].p.parameterValues[1][1]));
});
test('Panel Only disabled by default; activation requires baseline, and state pins origin',async t=>{
 const external=parseEngine({ACS_NBI_URL:'http://10.0.2.5:7557',ACS_ENGINE_MODE:'external'});
 const f=fixture(t,{cfg:external});await f.worker.tick();assert.equal(f.hits.length,0);
 await f.worker.setEnabled(true);assert.equal(f.worker.status().protected,1);
 f.advance();f.put(A);await f.worker.tick();assert.equal(f.posts.length,1);
 const wrong=createAutoCr({...f.opts,cfg});assert.equal(wrong.status().status,'state-error');await wrong.tick();assert.equal(f.posts.length,1);
});
test('license inactive and legacy worker both block mutation; current baseline remains protected',async t=>{
 const f=fixture(t);f.legacy(true);await f.worker.tick();assert.equal(f.hits.length,0);
 f.legacy(false);f.license(false);await f.worker.tick();f.advance();f.put(A);await f.worker.tick();assert.equal(f.posts.length,0);
 f.license(true);await f.worker.tick();assert.equal(f.posts.length,1);
});
test('unreviewed presets block writes and a reviewed snapshot permits later enrollment',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);f.presets([{_id:'operator'}]);await f.worker.tick();
 assert.equal(f.posts.length,0);assert.equal(f.worker.status().status,'preset-review-required');
 f.presets([{_id:'operator'}],true);await f.worker.tick();assert.equal(f.posts.length,1);
});
test('old imports and missing registration, read-only and ambiguous roots do not get credentials',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();
 f.put(A,'InternetGatewayDevice',{extra:{_registered:'2020-01-01T00:00:00Z'}});
 f.put(B,'Device',{extra:{_registered:null}});
 const c=f.put('001141-RO-NEW');c.InternetGatewayDevice.ManagementServer.ConnectionRequestUsername._writable=false;
 const ambiguous=f.put('001141-AMB-NEW');ambiguous.Device=structuredClone(ambiguous.InternetGatewayDevice);
 await f.worker.tick();assert.equal(f.posts.length,0);assert.equal(f.worker.status().counts.unsupported,2);assert.equal(f.worker.status().counts.protected,1);
});
test('unknown POST outcome never automatically repeats credential write',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);f.ambiguous();await f.worker.tick();
 assert.equal(f.worker.status().counts.review,1);assert.equal(f.posts.length,1);f.restart();f.advance();await f.worker.tick();assert.equal(f.posts.length,1);
});
test('a vanished task with nonmatching cache is not reported as success or repeated',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);await f.worker.tick();f.tasks.clear();
 f.advance(700000);f.devs.get(A)._lastInform=new Date(Date.parse(f.devs.get(A)._lastInform)+700000).toISOString();await f.worker.tick();
 assert.equal(f.worker.status().counts.review,1);assert.equal(f.posts.length,1);
});
test('wildcard verification refuses duplicate management address',async t=>{
 const f=fixture(t,{cfg:parseEngine({...base,ACS_MANAGEMENT_CIDRS:'all'})});await f.worker.tick();f.advance();f.put(A);await f.worker.tick();f.complete();f.advance();await f.worker.tick();
 assert.equal(f.posts.length,1);assert.equal(f.worker.status().counts['credentials-applied'],1);
});
test('wildcard verification accepts a unique current ONT on a new routed network',async t=>{
 const f=fixture(t,{cfg:parseEngine({...base,ACS_MANAGEMENT_CIDRS:'all'})});
 await f.worker.tick();f.advance();const d=f.put(A);d.InternetGatewayDevice.ManagementServer.ConnectionRequestURL._value='http://50.50.50.251:7547/';
 await f.worker.tick();f.complete();f.advance();await f.worker.tick();
 assert.equal(f.posts.length,2);assert.equal(f.posts[1].verify,true);assert.equal(f.worker.status().counts.ready,1);
});
test('foreign write and queue cap are respected',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);
 f.tasks.set('f',{device:OLD,name:'setParameterValues',_id:'f'});await f.worker.tick();assert.equal(f.posts.length,0);f.tasks.clear();
 for(let i=0;i<3;i++)f.tasks.set(String(i),{device:OLD,name:'getParameterValues',_id:String(i)});
 await f.worker.tick();assert.equal(f.posts.length,0);f.tasks.clear();await f.worker.tick();assert.equal(f.posts.length,1);
});
test('manual Summon ignores unrelated tasks; blocks AutoCR and foreign writes on the chosen ONT',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);await f.worker.tick();const own=[...f.tasks.values()][0];
 let posts=0;
 const request=async(url,opts={})=>{
  const u=new URL(url);
  if(u.pathname==='/presets')return response([]);
  if(u.pathname==='/tasks')return response([own]);
  if(u.pathname==='/devices')return response([f.devs.get(OLD)]);
  if(opts.method==='POST'){posts++;return response({},409);}
  throw Error('unexpected call');
 };
 // Refresh old Inform for a simulated manual read; credential write must not be awakened.
 f.devs.get(OLD)._lastInform=new Date(f.opts.now()).toISOString();
 const manual=makeManual({request,now:f.opts.now,ownsAutoCrTask:t=>f.worker.ownsTask(t)});
 await manual(OLD);assert.equal(posts,1);
 const r=await manual(A);assert.match(r.body.message,/AutoCR/);assert.equal(posts,1);
 const foreign=makeManual({request,now:f.opts.now,ownsAutoCrTask:()=>false});await foreign(OLD);assert.equal(posts,2);assert.match((await foreign(A)).body.message,/Task konfigurasi aktif/);assert.equal(posts,2);
});

test('credential management conflict in preset is blocked even after operator review',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);f.presets([{_id:'existing',configurations:[{type:'value',name:'InternetGatewayDevice.ManagementServer.ConnectionRequestUsername'}]}],true);
 await f.worker.tick();assert.equal(f.worker.status().status,'credential-policy-conflict');assert.equal(f.posts.length,0);
});
test('unsafe state mode and corrupted state fail closed',async t=>{
 const f=fixture(t);await f.worker.tick();f.advance();f.put(A);
 writeFileSync(join(f.dir,'auto-cr-state.json'),'{"schema":"broken"}');
 f.restart();await f.worker.tick();assert.equal(f.worker.status().status,'state-error');assert.equal(f.posts.length,0);
});
