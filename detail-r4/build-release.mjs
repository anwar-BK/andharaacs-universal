// Sign only the R4 compatibility extensions. Never package the original R4 server or UI bundle.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {sha,sourceAllowed,newer,version,REPO,PAYLOAD,SIGNATURE,VERSION_FILE,verifySignature,MAX,parsePayload} from './protocol.mjs';
const git=(...a)=>execFileSync('git',a,{maxBuffer:MAX});
const [previous,sigstorePath]=process.argv.slice(2),prefix='detail-r4/files/';
const tag=JSON.parse(fs.readFileSync(prefix+VERSION_FILE)).version;version(tag);
const lockSha256=fs.readFileSync('detail-r4/lock.sha256','utf8').trim();
if(!/^[a-f0-9]{64}$/.test(lockSha256))throw Error('Lockfile fingerprint not valid');
let files=[];
if(previous!=='baseline'){
 if(!newer(tag,previous))throw Error('Versi rilis harus naik');
 if(git('show',previous+':detail-r4/lock.sha256').toString().trim()!==lockSha256)throw Error('Dependensi berubah; perlu bootstrap manual');
 for(const p of ['detail-r4/protocol.mjs','detail-r4/update-manager.mjs','detail-r4/prepare-r4.mjs'])
  if(!git('show',previous+':'+p).equals(fs.readFileSync(p)))throw Error('Broker/patch awal berubah; perlu bootstrap manual');
 const changes=git('diff','--name-status','--no-renames',previous,'HEAD','--',prefix).toString().trim().split('\n').filter(Boolean);
 for(const line of changes){
  const [kind,name]=line.split('\t'),p=name.slice(prefix.length);
  if(!['M','A'].includes(kind)||!sourceAllowed(p))throw Error('Perubahan bukan ekstensi R4: '+p);
  const data=fs.readFileSync(name);
  files.push({path:p,before:kind==='A'?null:sha(git('show',previous+':'+name)),after:sha(data),content:data.toString('base64')});
 }
 if(!files.some(f=>f.path===VERSION_FILE))throw Error('Versi tidak berubah');
}
const bytes=Buffer.from(JSON.stringify({schema:1,repository:REPO,from:previous,version:tag,lockSha256,files}));
if(bytes.length>MAX)throw Error('Paket melebihi batas');
if(previous!=='baseline')parsePayload(bytes,previous,tag,lockSha256);
const sigstore=createRequire(import.meta.url)(sigstorePath);
const bundle=Buffer.from(JSON.stringify(await sigstore.sign(bytes,{tlogUpload:true,timeout:15000,retry:2})));
await verifySignature(sigstore,bytes,bundle,undefined);
fs.mkdirSync('release-r4',{recursive:true});
fs.writeFileSync('release-r4/'+PAYLOAD,bytes);
fs.writeFileSync('release-r4/'+SIGNATURE,bundle);
console.log('Signed and verified',tag);
