import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {connectRouter,encodeLength,decodeLength,encodeSentence,validateRouter,createRouterStore,bitRate,createMonitor,installMikrotikMonitor} from '../andhara-r4-mikrotik.mjs';
const valid={name:'Documentation router',host:'192.0.2.45',user:'monitoring',password:'synthetic-password',transport:'api',trustedNetwork:true};
test('RouterOS framing roundtrip and bounded word sizes',()=>{
 for(const n of [0,1,127,128,1000,16383,16384,65536]){const b=encodeLength(n);assert.deepEqual(decodeLength(b),{n,size:b.length});if(b.length>1)assert.equal(decodeLength(b.subarray(0,b.length-1)),null)}
 assert.throws(()=>encodeLength(65537));
 assert.throws(()=>decodeLength(Buffer.from([0xf8])));
 assert.throws(()=>decodeLength(Buffer.from([0xf0,0,2,0,0])));
});
test('real TCP fixture: fragmented API frames, read-only command allowlist, trap and login',async()=>{
 const received=[],sockets=new Set();
 const server=net.createServer(s=>{
  sockets.add(s);s.on('close',()=>sockets.delete(s));
  let buffer=Buffer.alloc(0),words=[];
  s.on('data',chunk=>{
   buffer=Buffer.concat([buffer,chunk]);let at=0;
   while(at<buffer.length){const l=decodeLength(buffer,at);if(!l||at+l.size+l.n>buffer.length)break;at+=l.size;
    if(l.n){words.push(buffer.subarray(at,at+l.n).toString());at+=l.n;continue}
    const cmd=words[0];received.push(words);words=[];
    const reply=cmd==='/login'?encodeSentence(['!done']):cmd==='/system/resource/print'?Buffer.concat([encodeSentence(['!re','=cpu-load=12','=board-name=Fixture']),encodeSentence(['!done'])]):Buffer.concat([encodeSentence(['!trap','=message=not permitted']),encodeSentence(['!done'])]);
    s.write(reply.subarray(0,2));s.write(reply.subarray(2));
   }
   buffer=buffer.subarray(at);
  });
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 let client;
 try{
  client=await connectRouter({host:'127.0.0.1',port:server.address().port,transport:'api',user:'test-user'},'test-pass');
  assert.deepEqual(received[0],['/login','=name=test-user','=password=test-pass']);
  const rows=await client.read('/system/resource/print',['cpu-load','board-name']);assert.equal(rows[0]['cpu-load'],'12');
  await assert.rejects(client.command('/system/reboot'),/tidak tersedia/);assert.equal(received.length,2);
  await assert.rejects(client.read('/log/print',['message']),/tidak didukung/);
  assert.equal((await client.read('/system/resource/print',['cpu-load']))[0]['cpu-load'],'12');
  assert.deepEqual(received[1],['/system/resource/print','=.proplist=cpu-load,board-name']);
 }finally{client?.stop();for(const s of sockets)s.destroy();await new Promise(r=>server.close(r))}
});
test('input validation: only numeric IPv4 management targets and valid standard or custom API ports',()=>{
 assert.equal(validateRouter(valid,{local:[]}).config.port,8728);
 assert.equal(validateRouter({...valid,transport:'api-ssl',trustedNetwork:false},{local:[]}).config.port,8729);
 assert.equal(validateRouter({...valid,port:'18728'},{local:[]}).config.port,18728);
 assert.equal(validateRouter({...valid,transport:'api-ssl',trustedNetwork:false,port:18729},{local:[]}).config.port,18729);
 for(const port of [1,65535])assert.equal(validateRouter({...valid,port},{local:[]}).config.port,port);
 for(const port of ['',0,65536,-1,1.5,'12.5','0x1',true,null,NaN])assert.throws(()=>validateRouter({...valid,port},{local:[]}),/Port API/);
 for(const host of ['127.0.0.1','169.254.169.254','0.0.0.0','224.0.0.1','http://192.0.2.45','::1','router.example.test'])assert.throws(()=>validateRouter({...valid,host},{local:[]}));
 assert.throws(()=>validateRouter(valid,{local:[valid.host]}));
 assert.throws(()=>validateRouter({...valid,trustedNetwork:false},{local:[]}));
 assert.throws(()=>validateRouter({...valid,transport:'telnet'},{local:[]}));
 assert.throws(()=>validateRouter({...valid,transport:'api-ssl',ca:'not a certificate'},{local:[]}));
});
test('encrypted local storage: credentials never appear in config plaintext',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'andhara-mt-store-'));try{
  const store=createRouterStore(dir),id='00000000-0000-4000-8000-000000000000';
  const row={...validateRouter(valid,{local:[]}).config,id,secret:store.seal(valid.password,id)};store.save([row]);
  assert.equal(store.open(store.list()[0]),valid.password);
  assert.ok(!fs.readFileSync(path.join(dir,'routers.json'),'utf8').includes(valid.password));
  assert.equal(fs.statSync(path.join(dir,'routers.json')).mode&0o777,0o600);
  assert.equal(fs.statSync(path.join(dir,'key')).mode&0o777,0o600);
  assert.throws(()=>store.open({...row,id:'11111111-1111-4111-8111-111111111111'}));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('counters are converted to rates, wrap/reset not misreported',()=>{
 assert.equal(bitRate('2200','1000',1000),9600);assert.equal(bitRate('100','200',1000),null);assert.equal(bitRate('200','100',10),null);
 assert.equal(bitRate('9223372036854776000','9223372036854775000',1000),8000);
});
test('mock router: add, summaries, details, backoff, bounded read-only calls, no credential leakage',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'andhara-mt-poll-'));let now=100000,rx='1000',cpu='12',calls=[],failed=false,connections=0;
 const connect=async(cfg,password)=>{
  assert.equal(password,valid.password);connections++;if(failed)throw Error('offline');
  return {closed:false,stop(){this.closed=true},async read(command,fields,extra=[]){calls.push({command,fields,extra});
   switch(command){
    case '/system/resource/print':return [{'cpu-load':cpu,'board-name':'Router fixture','total-memory':'1000','free-memory':'700'}];
    case '/interface/print':return [{'.id':'*1',name:'ether1',type:'ether',running:'true','rx-byte':rx,'tx-byte':'500'}];
    case '/system/health/print':return [{name:'temperature',value:'43',type:'C'}];
    case '/ppp/active/print':return [{name:'sample-client',service:'pppoe',address:'192.0.2.2'}];
    case '/ip/hotspot/active/print':return [];
    case '/log/print':return [{time:'12:00:00',topics:'system,info',message:'user login'},{time:'12:00:01',topics:'system,info',message:'password changed'},{time:'12:00:02',topics:'debug,packet',message:'packet'}];
    default:throw Error('unexpected command');
   }
  }};
 };
 try{
  const m=createMonitor({dir,connect,now:()=>now,validate:input=>validateRouter(input,{local:[]})});const row=await m.add(valid);
  assert.ok(!JSON.stringify(row).includes(valid.password));assert.equal(row.snapshot.resource.ram,30);
  await m.tick();let data=m.get(row.id).snapshot;
  assert.equal(data.pppoe.count,1);assert.equal(data.hotspot.count,0);assert.equal(data.logs.length,2);assert.equal(data.logs[0].message,'[Pesan sensitif disembunyikan]');
  assert.equal(data.interfaces[0].rxBps,null);assert.deepEqual(calls.find(c=>c.command==='/interface/print').extra,['=stats=','?dynamic=false']);const n=connections;
  await m.tick();assert.equal(connections,n);
  now+=30000;rx='31000';calls=[];await m.tick();
  assert.equal(m.get(row.id).snapshot.interfaces[0].rxBps,8000);assert.equal(calls.length,2);
  now+=30000;cpu='88';calls=[];await m.tick();
  assert.equal(calls.length,1);assert.equal(m.get(row.id).snapshot.throttled,true);
  now+=60000;failed=true;await m.tick();assert.equal(m.get(row.id).snapshot.state,'unreachable');
  await assert.rejects(m.edit(row.id,{...valid,port:'18728'}),/offline/);
  assert.equal(m.get(row.id).port,8728);
  failed=false;
  const changed=await m.edit(row.id,{...valid,port:'18728'});
  assert.equal(changed.id,row.id);assert.equal(changed.port,18728);assert.equal(m.list().length,1);
  assert.ok(!JSON.stringify(changed).includes(valid.password));
  assert.equal(createRouterStore(dir).list()[0].port,18728);
  const other=await m.add({...valid,port:18729});
  await assert.rejects(m.edit(row.id,{...valid,port:18729}),/sudah terdaftar/);
  assert.equal(m.get(row.id).port,18728);
  m.remove(other.id);m.remove(row.id);assert.equal(m.list().length,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('server endpoints reject non-admin and portal tokens and never pass credentials in response',async()=>{
 const routes={};const app={get:(p,_,fn)=>routes['GET '+p]=fn,post:(p,_,fn)=>routes['POST '+p]=fn};let calls=0;
 const service={list:()=>{calls++;return []},get:()=>({}),add:()=>({}),edit:(id,body)=>{assert.equal(id,'fixture');assert.equal(body.port,18728);return {id,port:body.port}},remove:()=>{},tick:async()=>{}};
 installMikrotikMonitor(app,()=>{},{adminCheck:async id=>id===1,service,start:false});
 assert.equal(Object.keys(routes).length,5);
 for(const user of [{role:'viewer',userId:1},{role:'admin',portal:true,userId:1},{role:'admin',userId:2}]){
  let status;const res={set(){},status(c){status=c;return this},json(){return this}};
  await routes['GET /api/andhara-mikrotik/routers']({user},res);assert.equal(status,403);
  status=0;await routes['POST /api/andhara-mikrotik/routers/:id/edit']({user},res);assert.equal(status,403);
 }
 assert.equal(calls,0);
 const res={set(){},json(d){assert.deepEqual(d,{success:true,routers:[]})}};
 await routes['GET /api/andhara-mikrotik/routers']({user:{role:'admin',userId:1}},res);assert.equal(calls,1);
 await routes['POST /api/andhara-mikrotik/routers/:id/edit']({user:{role:'admin',userId:1},is:()=>true,params:{id:'fixture'},body:{port:18728}},{set(){},json(d){assert.deepEqual(d,{success:true,router:{id:'fixture',port:18728}})}});
});
test('both update channels use identical monitoring code and allowed extension paths',async()=>{
 const {sourceAllowed:universal}=await import('../updater/protocol.mjs'),{sourceAllowed:r4}=await import('../../detail-r4/protocol.mjs');
 for(const f of ['andhara-r4-mikrotik.mjs','public/r4-mikrotik-ui.js','public/r4-mikrotik.css']){
  assert.ok(universal(f));assert.ok(r4(f));assert.equal(fs.readFileSync(new URL('../'+f,import.meta.url),'utf8'),fs.readFileSync(new URL('../../detail-r4/files/'+f,import.meta.url),'utf8'));
 }
});

test('dashboard monitoring UI uses native outlet, bounded API methods and safe text rendering',()=>{
 const ui=fs.readFileSync(new URL('../public/r4-mikrotik-ui.js',import.meta.url),'utf8');
 const css=fs.readFileSync(new URL('../public/r4-mikrotik.css',import.meta.url),'utf8');
 assert.ok(ui.includes('Monitoring ONT'));assert.ok(ui.includes('Monitoring MikroTik'));assert.ok(ui.includes('max-w-(--breakpoint-2xl)'));
 assert.ok(ui.includes('e.textContent=String(text)'));assert.ok(ui.includes('data-mk=\"save\"'));
 assert.ok(ui.includes('Uji koneksi &amp; simpan'));assert.ok(css.includes('[data-andhara-mt-open]'));
 assert.ok(ui.includes('name="port" type="number" min="1" max="65535"'));
 assert.ok(ui.includes('Edit koneksi'));assert.ok(ui.includes("'/edit'"));
 assert.ok(!ui.includes('localStorage.setItem'));
});
