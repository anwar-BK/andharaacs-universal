import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,symlinkSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateProfile,readProfile,checkFullHardware,suggestMode} from '../installer/profile.mjs';
import {validateSetup,renderSetupHtml,createSetupServer} from '../setup-wizard.mjs';
const profile={mode:'managed-local',nbiUrl:'http://127.0.0.1:7557',cwmpUrl:'http://192.168.44.2:7547'};
const input={...profile,password:'TestPassword123!',confirmPassword:'TestPassword123!'};
const hash='$2b$12$'+'A'.repeat(53);
function temp(t){const root=mkdtempSync(join(tmpdir(),'andhara-rc4-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;}
test('RC4 detects existing local NBI, otherwise defaults external without automatic engine install',()=>{assert.equal(suggestMode(true),'existing-local');assert.equal(suggestMode(false),'external');});
test('RC4 hardware preflight accepts compatible x86 and newer ARM, rejects older STB/Atom and low RAM',()=>{
 assert.equal(checkFullHardware({arch:'x86_64',flags:'avx avx2',ramKiB:4194304}),null);
 assert.equal(checkFullHardware({arch:'aarch64',flags:'atomics asimdhp',ramKiB:4194304}),null);
 assert.match(checkFullHardware({arch:'x86_64',flags:'sse2',ramKiB:4194304}),/AVX/);
 assert.match(checkFullHardware({arch:'aarch64',flags:'asimd aes',ramKiB:4194304}),/ARM/);
 assert.match(checkFullHardware({arch:'aarch64',flags:'atomics asimdhp',ramKiB:1000000}),/RAM/);
 assert.match(checkFullHardware({arch:'i686',flags:'avx',ramKiB:4194304}),/Arsitektur/);
});
test('RC4 profile validates fixed local NBI and non-wildcard CWMP',()=>{
 assert.deepEqual(validateProfile(profile),profile);
 for(const bad of [{...profile,nbiUrl:'http://example.org:7557'},{...profile,cwmpUrl:'http://0.0.0.0:7547'},{...profile,cwmpUrl:'http://192.168.1.1:7547/path'},{...profile,extra:true},{mode:'external',cwmpUrl:'http://localhost:7547'}])assert.throws(()=>validateProfile(bad));
});
test('RC4 reads profile only from regular file; rejects dangling symlink',t=>{const root=temp(t),f=join(root,'installer-profile.json');assert.equal(readProfile(root),null);writeFileSync(f,JSON.stringify(profile));assert.deepEqual(readProfile(root),profile);rmSync(f);symlinkSync(join(root,'missing'),f);assert.throws(()=>readProfile(root));});
test('RC4 managed setup accepts only prepared exact addresses, defaults all and enables manual Summon, disables automatic refresh',()=>{
 const cfg=validateSetup(input,{save:true,profile});assert.equal(cfg.mode,'managed-local');assert.equal(cfg.root,profile.nbiUrl);assert.equal(cfg.cwmp,profile.cwmpUrl);assert.deepEqual(cfg.ranges,['all']);assert.equal(cfg.manual,true);assert.equal(cfg.auto,false);
 for(const bad of [{...input,nbiUrl:'http://127.0.0.1:9999'},{...input,cwmpUrl:''},{...input,mode:'external'}])assert.throws(()=>validateSetup(bad,{save:true,profile}));
 assert.throws(()=>validateSetup(input,{save:true}));
});
test('RC4 UI preselects installer mode and locks managed fields; unprepared full disabled',()=>{
 const plain=renderSetupHtml(null),external=renderSetupHtml({mode:'external'}),full=renderSetupHtml(profile);
 assert.match(plain,/value="managed-local" disabled/);assert.match(external,/value="external" checked/);assert.match(external,/id="nbi"[^>]+value=""/);
 assert.match(full,/value="managed-local" checked/);assert.match(full,/value="external" disabled/);assert.match(full,/id="cwmp" readonly value="http:\/\/192\.168\.44\.2:7547"/);
});
test('RC4 managed HTTP wizard refuses engine substitution and commits only after probe',async t=>{
 const root=temp(t);writeFileSync(join(root,'installer-profile.json'),JSON.stringify(profile));let probes=0;
 const f=createSetupServer({root,hashPassword:async()=>hash,probe:async cfg=>{probes++;assert.equal(cfg.root,profile.nbiUrl);return {success:true,deviceSample:0};}});
 f.server.listen(0,'127.0.0.1');await once(f.server,'listening');t.after(()=>new Promise(r=>{f.server.close(r);f.server.closeAllConnections();}));
 const origin='http://127.0.0.1:'+f.server.address().port,post=data=>fetch(origin+'/api/setup/complete',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Setup-Token':f.token},body:JSON.stringify(data)});
 assert.equal((await post({...input,nbiUrl:'http://127.0.0.1:1111'})).status,400);assert.equal(probes,0);assert.equal(existsSync(join(root,'.env')),false);
 assert.equal((await post(input)).status,200);assert.equal(probes,1);assert.match(readFileSync(join(root,'.env'),'utf8'),/ACS_ENGINE_MODE=managed-local/);
});
const installer=fileURLToPath(new URL('../install.sh',import.meta.url));
test('RC4 shell installer dry plan supports all modes without root or writes',()=>{for(const mode of ['auto','local','external','full']){const r=spawnSync('bash',[installer,'--mode',mode,'--plan'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,new RegExp('mode='+mode));assert.match(r.stdout,/Tidak ada perubahan/);}});
test('RC4 installer rejects invalid port, mode and CWMP bind option in Panel Only',()=>{for(const args of [['--mode','oops'],['--panel-port','99999'],['--panel-port','0'],['--mode','external','--cwmp-bind','10.1.1.2'],['--mode','full','--cwmp-bind','example.com'],['--mode']])assert.notEqual(spawnSync('bash',[installer,'--plan',...args]).status,0);});
