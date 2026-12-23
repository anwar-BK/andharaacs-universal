import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const lib=fileURLToPath(new URL('../installer/bootstrap-lib.sh',import.meta.url));
const root=fileURLToPath(new URL('../../install.sh',import.meta.url));
const run=(script,args=[],input='')=>spawnSync('bash',['-Eeuo','pipefail','-c','source "$1"; shift; '+script,'test',lib,...args],{encoding:'utf8',input});
const plan=(...args)=>spawnSync('bash',[root,...args,'--plan'],{encoding:'utf8'});
test('RC10 plan Full with auto LAN and Panel Only no Docker',()=>{
 const full=plan('--mode','full'),panel=plan('--mode','panel-only');
 assert.equal(full.status,0,full.stderr);assert.match(full.stdout,/cwmp-bind=auto-LAN/);assert.match(full.stdout,/Docker\/Compose, GenieACS \+ MongoDB/);
 assert.equal(panel.status,0,panel.stderr);assert.match(panel.stdout,/Docker tidak dipasang/);assert.match(panel.stdout,/panel=0\.0\.0\.0:2997/);
});
test('RC10 CWMP manual override and malformed addresses rejected before installation',()=>{
 assert.match(plan('--mode','full','--cwmp-bind','10.10.10.3').stdout,/cwmp-bind=10.10.10.3/);
 for(const ip of ['999.1.1.1','010.1.1.1','10.1.2','hello','10.1.1.-1'])assert.notEqual(plan('--mode','full','--cwmp-bind',ip).status,0,ip);
 assert.notEqual(plan('--mode','panel-only','--cwmp-bind','10.1.1.2').status,0);
});
test('RC10 chooses only physical/private address candidates; ignores common virtual networks',()=>{
 const input='2: eth0 inet 10.10.10.5/24 scope global eth0\n3: docker0 inet 172.17.0.1/16 scope global docker0\n4: ens3 inet 192.168.1.6/24 scope global ens3\n5: vethabc@if2 inet 10.10.20.1/24 scope global vethabc\n6: ens4 inet 8.8.8.8/24 scope global ens4\n7: eth0 inet 10.10.10.5/24 scope global eth0\n';
 const r=run('cwmp_candidates',[],input);assert.equal(r.status,0,r.stderr);assert.equal(r.stdout,'10.10.10.5\n192.168.1.6\n');
 assert.match(run('all_global_addresses',[],input).stdout,/8\.8\.8\.8/);
});
test('RC10 exact Node manifest architecture, version, checksum syntax and ambiguity checks',()=>{
 const h='a'.repeat(64), x=h+'  node-v22.16.0-linux-x64.tar.xz',arm=h+'  node-v22.16.0-linux-arm64.tar.xz';
 for(const [arch,entry] of [['x64',x],['arm64',arm]]){const r=run('node_manifest_entry "$1"',[arch],x+'\n'+arm+'\n');assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),entry.replace('  ',' '));}
 for(const bad of [x+'\n'+x,'bad  node-v22.16.0-linux-x64.tar.xz',h+' node-v22.15.0-linux-x64.tar.xz',h+' ../node-v22.16.0-linux-x64.tar.xz',h+' node-v23.16.0-linux-x64.tar.xz'])assert.notEqual(run('node_manifest_entry x64',[],bad+'\n').status,0,bad);
 assert.equal(run('node_dist_arch x86_64').stdout,'x64');assert.equal(run('node_dist_arch aarch64').stdout,'arm64');assert.notEqual(run('node_dist_arch armv7l').status,0);
});
test('RC10 dependency detection installs only missing packages',()=>{
 const r=run('pkg_present(){ [[ "$1" == installed ]]; }; missing_packages installed curl python3 installed');
 assert.equal(r.stdout,'curl\npython3\n');
});
test('RC10 private Node bootstrap verifies artifact, reuses it, and refuses a bad checksum (mock download)',t=>{
 const box=mkdtempSync(join(tmpdir(),'acs-bootstrap-'));t.after(()=>rmSync(box,{recursive:true,force:true}));
 const name='node-v22.16.0-linux-x64',archive=join(box,name+'.tar.xz'),bin=join(box,name,'bin');
 mkdirSync(bin,{recursive:true});
 writeFileSync(join(bin,'node'),'#!/bin/sh\nif [ "$1" = "-v" ]; then echo v22.16.0; fi\nexit 0\n');chmodSync(join(bin,'node'),0o755);
 writeFileSync(join(bin,'npm'),'fixture');
 const pack=spawnSync('tar',['-cJf',archive,'-C',box,name]);assert.equal(pack.status,0,String(pack.stderr));
 const manifest=join(box,'SHASUMS256.txt'); const hash=createHash('sha256').update(readFileSync(archive)).digest('hex');
 const script='box=$1; runtime=$2; node_pair_ok(){ [[ "$1" == "$box/"* && -x "$1" && -f "$2" ]]; }; root_safe_directory(){ [[ -d "$1" && ! -L "$1" ]]; }; fetch_https(){ case "$1" in */SHASUMS256.txt) cp "$box/SHASUMS256.txt" "$2";; https://nodejs.org/dist/v22.16.0/node-v22.16.0-linux-x64.tar.xz) cp "$box/node-v22.16.0-linux-x64.tar.xz" "$2";; *) return 1;; esac; }; select_runtime "$runtime" x64; [[ "$(command -v node)" == "$runtime/bin/node" ]]';
 writeFileSync(manifest,hash+'  '+name+'.tar.xz\n');
 let r=run(script,[box,join(box,'private','node22')]);assert.equal(r.status,0,r.stdout+r.stderr);
 assert.ok(existsSync(join(box,'private','node22','.andhara-node22')));
 r=run(script,[box,join(box,'private','node22')]);assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stdout,/digunakan kembali/);
 writeFileSync(manifest,'0'.repeat(64)+'  '+name+'.tar.xz\n');
 r=run(script,[box,join(box,'bad','node22')]);assert.notEqual(r.status,0);assert.ok(!existsSync(join(box,'bad','node22')));
});
