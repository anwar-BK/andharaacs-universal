import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePanelAccess,setupRequestAllowed,panelAccessGuard} from '../panel-access.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createSetupServer} from '../setup-wizard.mjs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const lan=parsePanelAccess({ACS_PANEL_ACCESS:'lan'});
test('RC9 default installer LAN policy accepts IPv4 private/CGNAT and denies public TCP peer',()=>{
 assert.equal(lan.host,'0.0.0.0');for(const ip of ['127.0.0.1','192.168.1.9','10.10.60.5','172.16.1.8','172.31.255.254','100.64.1.1','169.254.1.1'])assert.equal(lan.allows(ip),true,ip);
 for(const ip of ['8.8.8.8','172.32.0.1','100.128.0.1','0.0.0.0','2001:db8::1','::ffff:192.168.1.1',''])assert.equal(lan.allows(ip),false,ip);
});
test('RC9 direct code retains loopback default; additional CIDRs explicitly allowed',()=>{
 const loop=parsePanelAccess();assert.equal(loop.host,'127.0.0.1');assert.equal(loop.allows('127.0.0.1'),true);assert.equal(loop.allows('10.1.1.1'),false);
 const cfg=parsePanelAccess({ACS_PANEL_ACCESS:'lan',ACS_PANEL_EXTRA_CIDRS:'20.20.10.0/24,50.50.50.0/24'});
 assert.equal(cfg.allows('20.20.10.7'),true);assert.equal(cfg.allows('20.20.11.7'),false);assert.equal(cfg.allows('50.50.50.100'),true);
});
test('RC9 rejects invalid/non-network CIDRs, /0, injection, loopback override',()=>{
 for(const x of ['0.0.0.0/0','192.168.1.3/24','999.0.0.0/8','20.20.10.0/24,','20.20.10.0/24\nX=1','::/0','20.20.10.0/-1'])assert.throws(()=>parsePanelAccess({ACS_PANEL_ACCESS:'lan',ACS_PANEL_EXTRA_CIDRS:x}));
 assert.throws(()=>parsePanelAccess({ACS_PANEL_ACCESS:'loopback',ACS_PANEL_EXTRA_CIDRS:'10.0.0.0/8'}));
});
test('RC9 setup accepts both direct local IPv4 destinations, rejects spoofed host/remote',()=>{
 const req=(remote,local,host)=>({socket:{remoteAddress:remote,localAddress:local},headers:{host,'x-forwarded-for':'10.0.0.1'}});
 assert.equal(setupRequestAllowed(req('192.168.1.20','192.168.1.5','192.168.1.5:2997'),2997,lan),true);
 assert.equal(setupRequestAllowed(req('10.10.2.20','10.10.3.1','10.10.3.1:2997'),2997,lan),true);
 assert.equal(setupRequestAllowed(req('10.10.2.20','10.10.3.1','evil.example:2997'),2997,lan),false);
 assert.equal(setupRequestAllowed(req('8.8.8.8','10.10.3.1','10.10.3.1:2997'),2997,lan),false);
 assert.equal(setupRequestAllowed(req('127.0.0.1','127.0.0.1','localhost:2997'),2997,lan),true);
});
test('RC9 panel ACL blocks forwarded-header bypass before serving UI/API',()=>{
 let next=0;const middleware=panelAccessGuard(lan);const res={status(code){this.code=code;return this},json(data){this.data=data}};
 middleware({socket:{remoteAddress:'8.8.8.8'},headers:{'x-forwarded-for':'192.168.1.2'}},res,()=>next++);assert.equal(res.code,403);assert.equal(next,0);
 middleware({socket:{remoteAddress:'192.168.1.2'}},res,()=>next++);assert.equal(next,1);
});
test('RC9 real HTTP setup listener on all IPv4 interfaces; invalid origin and setup token blocked',async t=>{
 const root=mkdtempSync(join(tmpdir(),'andhara-lan-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const f=createSetupServer({root,access:lan,probe:async()=>({success:true,deviceSample:0})});
 f.server.listen(0,lan.host);await once(f.server,'listening');t.after(()=>new Promise(resolve=>{f.server.close(resolve);f.server.closeAllConnections()}));
 assert.equal(f.server.address().address,'0.0.0.0');
 const origin='http://127.0.0.1:'+f.server.address().port;
 assert.equal((await fetch(origin+'/setup')).status,200);
 const body={mode:'existing-local',nbiUrl:'http://127.0.0.1:7557',cwmpUrl:''};
 const post=(header)=>fetch(origin+'/api/setup/test',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Setup-Token':f.token,...header},body:JSON.stringify(body)});
 assert.equal((await post({})).status,200);
 assert.equal((await post({Origin:'http://evil.example'})).status,403);
 assert.equal((await post({'X-Setup-Token':'wrong'})).status,403);
});
test('RC9 installer both modes use LAN plan, loopback remains selectable; rejects unsafe CIDRs',()=>{
 const script=fileURLToPath(new URL('../../install.sh',import.meta.url));
 const run=args=>spawnSync('bash',[script,...args,'--plan'],{encoding:'utf8'});
 for(const mode of ['full','panel-only']){const r=run(['--mode',mode]);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/panel=0\.0\.0\.0:2997 akses=lan/)}
 assert.match(run(['--panel-access','loopback']).stdout,/panel=127\.0\.0\.1:2997/);
 assert.equal(run(['--panel-cidrs','20.20.10.0/24']).status,0);
 for(const v of ['0.0.0.0/0','192.168.1.2/24','10.0.0.0/8,','10.0.0.0/8\nX=1'])assert.notEqual(run(['--panel-cidrs',v]).status,0,v);
});
