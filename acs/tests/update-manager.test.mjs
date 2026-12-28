import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {sha,sourceAllowed,parsePayload,checkedPath,newer,verifySignature,IDENTITY,ISSUER,REPO} from '../updater/protocol.mjs';
const from='v5.7.0-rc.12.1',tag='v5.7.0-rc.12.2',lock=sha('lock');
const entry=(p,before,data)=>({path:p,before,after:sha(data),content:Buffer.from(data).toString('base64')});
const payload=()=>({schema:1,repository:REPO,from,version:tag,lockSha256:lock,files:[entry('update-version.json',sha(JSON.stringify({version:from})),JSON.stringify({version:tag})),entry('server.js',sha('old'),'new')]});
const parse=p=>parsePayload(Buffer.from(JSON.stringify(p)),from,tag,lock);
test('only approved panel source files; no state, engine, privileged broker or dependency files',()=>{
 for(const p of ['server.js','public/assets/index.js','update-version.json'])assert.equal(sourceAllowed(p),true,p);
 for(const p of ['../server.js','/server.js','database.sqlite','.env','license.token','node_modules/a.js','updater/worker.mjs','launcher.mjs','update-manager.mjs','package-lock.json','public/../server.js','public/.secret.js'])assert.equal(sourceAllowed(p),false,p);
});
test('version comparison rejects downgrade',()=>{assert(newer(tag,from));assert(!newer(from,tag));assert(!newer(tag,tag));assert.throws(()=>newer('main',from))});
test('signed payload parser rejects wrong base, hash, lock, duplicate and protected path',()=>{
 assert.equal(parse(payload()).version,tag);
 for(const mutate of [p=>p.from='v5.7.0-rc.11.1',p=>p.lockSha256='invalid',p=>p.files[0].content='dGVzdA==',p=>p.files.push(p.files[0]),p=>p.files[1].path='database.sqlite',p=>p.version=from,p=>p.files.shift()]){
  const p=payload();mutate(p);assert.throws(()=>parse(p));
 }
});
test('signature verification fixes repo workflow identity, OIDC issuer, transparency thresholds; never ignores verifier failure',async()=>{
 const capture={async verify(bundle,bytes,opts){assert.equal(opts.certificateIdentityURI,IDENTITY);assert.equal(opts.certificateIssuer,ISSUER);assert.equal(opts.tlogThreshold,1);assert.equal(opts.ctLogThreshold,1);throw Error('Invalid signature')}};
 await assert.rejects(verifySignature(capture,Buffer.from('data'),Buffer.from('{}'),'/tmp/cache'),/Invalid signature/);
});
test('reject symlink and hardlink sources',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'andhara-test-'));
 try{fs.writeFileSync(path.join(root,'target'),'secret');fs.symlinkSync('target',path.join(root,'server.js'));assert.throws(()=>checkedPath(root,'server.js'));fs.unlinkSync(path.join(root,'server.js'));fs.linkSync(path.join(root,'target'),path.join(root,'server.js'));assert.throws(()=>checkedPath(root,'server.js'))}finally{fs.rmSync(root,{recursive:true,force:true})}
});
test('worker applies verified-stage fixture and rollback restores exact previous source, leaves database and license',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'andhara-test-')),state=path.join(root,'.andhara-update'),backup=path.join(state,'backup-test');
 fs.mkdirSync(backup,{recursive:true});const p=payload();
 for(const [f,b] of [['update-version.json',JSON.stringify({version:from})],['server.js','old']]){fs.writeFileSync(path.join(root,f),b);fs.writeFileSync(path.join(backup,f),b)}
 fs.writeFileSync(path.join(root,'database.sqlite'),'database');fs.writeFileSync(path.join(root,'license.token'),'license');
 fs.writeFileSync(path.join(state,'transaction.json'),JSON.stringify({payload:p,backup,phase:'prepared'}));
 const worker=action=>spawnSync(process.execPath,[path.resolve('updater/worker.mjs'),action,root,'2997','unused'],{encoding:'utf8'});
 try{assert.equal(worker('apply').status,0);assert.equal(fs.readFileSync(path.join(root,'server.js'),'utf8'),'new');assert.equal(worker('rollback').status,0);assert.equal(fs.readFileSync(path.join(root,'server.js'),'utf8'),'old');assert.equal(fs.readFileSync(path.join(root,'database.sqlite'),'utf8'),'database');assert.equal(fs.readFileSync(path.join(root,'license.token'),'utf8'),'license');assert.equal(JSON.parse(fs.readFileSync(path.join(root,'update-version.json'))).version,from)}
 finally{fs.rmSync(root,{recursive:true,force:true})}
});
