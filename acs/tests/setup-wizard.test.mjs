import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,statSync,existsSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {assertFresh,validateSetup,writeInitialConfig,createSetupServer} from '../setup-wizard.mjs';
const local={mode:'existing-local',nbiUrl:'http://127.0.0.1:7557/devices',cwmpUrl:'http://127.0.0.1:7547'};
const external={mode:'external',nbiUrl:'http://192.168.2.20:7557',cwmpUrl:''};
const password='TestPassword!123';
const hash='$2b$12$'+'A'.repeat(53); // synthetic hash for filesystem/HTTP tests only
const save={...local,password,confirmPassword:password};
function temp(t){const root=mkdtempSync(join(tmpdir(),'andhara-setup-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
async function fixture(t,opts={}){const root=temp(t),f=createSetupServer({root,hashPassword:async()=>hash,probe:async()=>({success:true,deviceSample:1}),...opts});f.server.listen(0,'127.0.0.1');await once(f.server,'listening');t.after(()=>new Promise(resolve=>{f.server.close(resolve);f.server.closeAllConnections();}));const origin='http://127.0.0.1:'+f.server.address().port;const post=(path,data,headers={})=>fetch(origin+'/api/setup/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Setup-Token':f.token,...headers},body:JSON.stringify(data)});return {...f,root,origin,post};}
test('RC3 local normalizes NBI and defaults all networks and manual Summon, no automatic refresh',()=>{const cfg=validateSetup(local);assert.equal(cfg.root,'http://127.0.0.1:7557');assert.deepEqual(cfg.ranges,['all']);assert.equal(cfg.manual,true);assert.equal(cfg.auto,false);});
test('RC3 external NBI and IPv6 URL accepted',()=>{assert.equal(validateSetup(external).mode,'external');assert.equal(validateSetup({...external,nbiUrl:'http://[2001:db8::1]:7557'}).root,'http://[2001:db8::1]:7557');});
test('RC4 refuses managed provisioning without installer profile',()=>assert.throws(()=>validateSetup({...local,mode:'managed-local'}),/RC4/));
test('RC3 rejects nonlocal URL in local mode, auth, query and extra keys',()=>{for(const input of [{...local,nbiUrl:external.nbiUrl},{...local,nbiUrl:'http://user:pass@localhost:7557'},{...local,nbiUrl:'http://localhost:7557?x=y'},{...local,manualRefresh:true},{...local,cwmpUrl:'http://localhost:7547/devices'}])assert.throws(()=>validateSetup(input));});
test('RC3 password validation and bcrypt 72-byte limit',()=>{assert.doesNotThrow(()=>validateSetup(save,{save:true}));for(const input of [{...save,password:'123',confirmPassword:'123'},{...save,confirmPassword:'different'},{...save,password:'é'.repeat(40),confirmPassword:'é'.repeat(40)}])assert.throws(()=>validateSetup(input,{save:true}));});
test('RC3 blocks existing database, config and dangling symlink',t=>{const root=temp(t);assert.doesNotThrow(()=>assertFresh(root));for(const name of ['database.sqlite','database.sqlite-wal','engine-settings.json','.env']){writeFileSync(join(root,name),'old');assert.throws(()=>assertFresh(root),/sudah ada/);rmSync(join(root,name));}symlinkSync(join(root,'missing'),join(root,'.env'));assert.throws(()=>assertFresh(root));});
test('RC3 atomic env permission and no plaintext password or overwrite',t=>{const root=temp(t);writeInitialConfig(root,validateSetup(save,{save:true}),hash);const file=join(root,'.env'),text=readFileSync(file,'utf8');assert.match(text,/JWT_SECRET=[a-f0-9]{96}/);assert.match(text,/ACS_ADMIN_PASSWORD_HASH='\$2b\$12\$/);assert.match(text,/ACS_MANAGEMENT_CIDRS=all/);assert.ok(!text.includes(password));assert.equal(statSync(file).mode&0o777,0o600);assert.throws(()=>writeInitialConfig(root,validateSetup(local),hash));assert.equal(readFileSync(file,'utf8'),text);});
test('RC3 HTTP UI served and security headers',async t=>{const f=await fixture(t);const response=await fetch(f.origin+'/setup');assert.equal(response.status,200);assert.match(await response.text(),/Full Installation/);assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal((await fetch(f.origin+'/api/engine')).status,404);});
test('RC3 HTTP wrong token and origin denied',async t=>{const f=await fixture(t);assert.equal((await f.post('test',local,{'X-Setup-Token':'wrong'})).status,403);assert.equal((await f.post('test',local,{Origin:'http://evil.example'})).status,403);assert.equal(existsSync(join(f.root,'.env')),false);});
test('RC3 HTTP test only and failed NBI do not save',async t=>{let available=true;const f=await fixture(t,{probe:async()=>{if(!available)throw Error('unavailable');return {success:true,deviceSample:0};}});assert.equal((await f.post('test',local)).status,200);assert.equal(existsSync(join(f.root,'.env')),false);available=false;assert.equal((await f.post('complete',save)).status,502);assert.equal(existsSync(join(f.root,'.env')),false);});
test('RC3 HTTP completion saves once and calls handoff once',async t=>{let calls=0;const f=await fixture(t,{onComplete:()=>calls++});assert.equal((await f.post('complete',save)).status,200);assert.equal(calls,1);assert.equal((await f.post('complete',save)).status,409);assert.equal(calls,1);assert.equal(existsSync(join(f.root,'.env')),true);});
test('RC3 HTTP existing state appearing during probe refuses write',async t=>{let root;const f=await fixture(t,{probe:async()=>{writeFileSync(join(root,'database.sqlite'),'old');return {success:true,deviceSample:0};}});root=f.root;assert.equal((await f.post('complete',save)).status,400);assert.equal(existsSync(join(root,'.env')),false);assert.equal(readFileSync(join(root,'database.sqlite'),'utf8'),'old');});

test('RC3 setup uses real read-only HTTP probe against simulated NBI',async t=>{
 const {createServer}=await import('node:http');const requests=[];
 const nbi=createServer((req,res)=>{requests.push([req.method,req.url]);res.setHeader('Content-Type','application/json');res.end(JSON.stringify([{_id:'sample-device'}]));});
 nbi.listen(0,'127.0.0.1');await once(nbi,'listening');t.after(()=>new Promise(resolve=>{nbi.close(resolve);nbi.closeAllConnections();}));
 const f=await fixture(t,{probe:undefined});const input={...local,nbiUrl:'http://127.0.0.1:'+nbi.address().port};
 const response=await f.post('test',input);assert.equal(response.status,200);assert.equal((await response.json()).deviceSample,1);
 assert.deepEqual(requests,[['GET','/devices?limit=1&projection=_id']]);assert.equal(existsSync(join(f.root,'.env')),false);
});

test('Summon uses all networks by default; custom scope and opt-out remain compatible',()=>{
 const selected=validateSetup({...local,manualRefresh:true,managementCidrs:'10.0.20.0/24,192.168.93.0/24'});
 assert.equal(selected.manual,true);assert.deepEqual([...selected.ranges],['10.0.20.0/24','192.168.93.0/24']);
 for(const managementCidrs of ['127.0.0.0/8','10.0.20.1/24'])assert.throws(()=>validateSetup({...local,manualRefresh:true,managementCidrs}));
 for(const managementCidrs of ['','all','0.0.0.0/0'])assert.equal(validateSetup({...local,manualRefresh:true,managementCidrs}).manual,true);
 assert.equal(validateSetup(local).manual,true);
 assert.equal(validateSetup({...local,manualRefresh:false,managementCidrs:'all'}).manual,false);
});
