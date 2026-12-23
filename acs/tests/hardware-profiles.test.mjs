import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
const hardware=fileURLToPath(new URL('../installer/hardware-lib.sh',import.meta.url));
const native=fileURLToPath(new URL('../installer/native-stb.sh',import.meta.url));
const root=fileURLToPath(new URL('../../install.sh',import.meta.url));
const run=(lib,script,args=[])=>spawnSync('bash',['-Eeuo','pipefail','-c','source "$1"; shift; '+script,'test',lib,...args],{encoding:'utf8'});
const resolve=(profile,arch,flags,ram,swap=0)=>run(hardware,'full_hardware "$@"',[profile,arch,flags,String(ram),String(swap)]);
const plan=(...args)=>spawnSync('bash',[root,...args,'--plan'],{encoding:'utf8'});
test('RC11 nominal 2 GB x86 and ARM server Standard, with lower heap/cache than 4 GB',()=>{
 for(const [arch,flags] of [['x64','avx avx2'],['arm64','atomics asimdhp']]){
  const r=resolve('auto',arch,flags,1900000);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.stdout.trim(),'standard modern 0.256 192 192');
 }
 assert.equal(resolve('standard','x64','avx',4194304).stdout.trim(),'standard modern 0.5 256 512');
 assert.notEqual(resolve('standard','x64','avx',1000000).status,0);
});
test('RC11 STB 1 GB with swap: modern ARM stays modern, old ARM uses separate legacy candidate',()=>{
 for(const [flags,kind] of [['atomics asimdhp aes','modern'],['asimd aes','legacy']]){
  const r=resolve('auto','arm64',flags,850000,1048576);
  assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.stdout.trim(),'stb '+kind+' 0.256 128 128');
 }
 assert.equal(resolve('stb','arm64','asimd',1900000).stdout.trim(),'stb legacy 0.256 128 128');
 assert.notEqual(resolve('stb','x64','avx',1000000,1048576).status,0);
});
test('RC11 refuses insufficient physical RAM, missing STB swap, unsupported CPU and profile',()=>{
 for(const args of [['stb','arm64','asimd',600000,1048576],['stb','arm64','asimd',900000,0],['standard','arm64','asimd',1900000],['standard','x64','sse2',1900000],['auto','i686','avx',1900000],['hax','arm64','asimd',900000,1048576]])assert.notEqual(resolve(...args).status,0,args.join(' '));
});
test('RC11 OS mapping only recognized Debian/Ubuntu/Armbian bases, not arbitrary derivative',()=>{
 for(const [id,like,suite,base] of [['ubuntu','debian','noble','ubuntu'],['debian','','bookworm','debian'],['armbian','debian','bookworm','debian'],['armbian','ubuntu debian','jammy','ubuntu']])assert.equal(run(hardware,'docker_os_base "$@"',[id,like,suite]).stdout.trim(),base);
 assert.notEqual(run(hardware,'docker_os_base "$@"',['armbian','','unknown']).status,0);
 assert.notEqual(run(hardware,'docker_os_base "$@"',['random','','bookworm']).status,0);
});
test('RC11 local Docker 28+ check rejects remote daemon and old localhost-publish behavior',()=>{
 const script='unset DOCKER_CONTEXT DOCKER_HOST; docker(){ case "$1" in context) echo "$ENDPOINT";; version) echo "$VERSION";; *) return 1;; esac; }; ENDPOINT=$1; VERSION=$2; docker_local_safe';
 assert.equal(run(hardware,script,['unix:///var/run/docker.sock','28.0.1']).status,0);
 for(const [endpoint,version] of [['ssh://server','29.0.0'],['tcp://public:2375','29.0.0'],['unix:///var/run/docker.sock','27.5.0']])assert.notEqual(run(hardware,script,[endpoint,version]).status,0);
});
test('RC11 full menu dry plan has profiles, no implicit legacy consent and refuses profile for Panel Only',()=>{
 for(const profile of ['auto','stb','standard']){
  const r=plan('--mode','full','--profile',profile);assert.equal(r.status,0,r.stderr);assert.match(r.stdout,new RegExp('profil='+profile));assert.match(r.stdout,/Standard 2 GB; STB ARM64 1 GB/);
 }
 assert.equal(plan('--mode','full','--profile','stb','--allow-legacy-stb').status,0);
 assert.notEqual(plan('--mode','full','--profile','standard','--allow-legacy-stb').status,0);
 assert.notEqual(plan('--mode','panel-only','--profile','stb').status,0);
 assert.notEqual(plan('--mode','panel-only','--allow-legacy-stb').status,0);
 assert.notEqual(plan('--mode','full','--profile','bad').status,0);
 assert.match(plan('--mode','panel-only').stdout,/Docker tidak dipasang/);
});
test('RC11 native STB unit rendering isolates NBI/FS and uses one worker per service',()=>{
 for(const kind of ['cwmp','nbi','fs']){
  const r=run(native,'render_native_unit "$@"',[kind,'/opt/runtime/bin/node','/opt/andharaacs-v57-lab-engine','192.168.10.4']);assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/User=andharaacs-v57-lab-acs/);
  assert.match(r.stdout,new RegExp('GENIEACS_'+kind.toUpperCase()+'_INTERFACE='+(kind==='cwmp'?'192\\.168\\.10\\.4':'127\\.0\\.0\\.1')));
  assert.match(r.stdout,new RegExp('GENIEACS_'+kind.toUpperCase()+'_WORKER_PROCESSES=1'));
  assert.match(r.stdout,/EnvironmentFile=\/opt\/andharaacs-v57-lab-engine\/genieacs.env/);
  assert.match(r.stdout,/ProtectSystem=strict/);assert.match(r.stdout,/NoNewPrivileges=true/);assert.doesNotMatch(r.stdout,/mongodb:\/\//);
 }
 assert.notEqual(run(native,'render_native_unit "$@"',['unknown','/usr/bin/node','/opt/test','10.1.1.1']).status,0);
});
test('RC11 Mongo DB init works with both modern and legacy shell environment APIs, fails closed on missing password',()=>{
 const src=readFileSync(new URL('../installer/engine/init-mongo.js',import.meta.url),'utf8'), pw='1'.repeat(64);
 for(const vars of [{process:{env:{ACS_MONGO_APP_PASSWORD:pw}}},{_getEnv:k=>{assert.equal(k,'ACS_MONGO_APP_PASSWORD');return pw}}]){
  let result;runInNewContext(src,{...vars,db:{getSiblingDB(name){assert.equal(name,'genieacs');return {createUser(user){result=JSON.parse(JSON.stringify(user))}}}}});
  assert.deepEqual(result,{user:'andhara',pwd:pw,roles:[{role:'readWrite',db:'genieacs'}]});
 }
 assert.throws(()=>runInNewContext(src,{_getEnv:()=>'',db:{getSiblingDB(){assert.fail('Should not create DB user')}}}),/Missing generated app password/);
});
test('RC11 compose templates isolate Mongo, tune memory and keep legacy image pin in installer',()=>{
 const std=readFileSync(new URL('../installer/engine/compose.yaml',import.meta.url),'utf8');
 const stb=readFileSync(new URL('../installer/engine/compose-stb.yaml',import.meta.url),'utf8');
 const core=readFileSync(new URL('../install.sh',import.meta.url),'utf8');
 assert.match(std,/image: mongo:7\.0/);assert.match(std,/--wiredTigerCacheSizeGB/);assert.match(std,/NODE_OPTIONS: --max-old-space-size=/);
 assert.match(stb,/127\.0\.0\.1:27017:27017/);assert.match(stb,/ACS_MONGO_SHELL/);assert.doesNotMatch(stb,/\n  (cwmp|nbi|fs):/);
 assert.match(core,/arm64v8\/mongo@sha256:766daf21cc3bdcd2f9cf0265473ce1d81c3712e4e625fd1ea72e626ed1378d72/);
 assert.match(core,/memerlukan --allow-legacy-stb/);
});
