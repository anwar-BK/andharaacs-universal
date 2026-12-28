// GitHub runner only; signs an exact delta from a tagged, tested previous release.
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {sha,sourceAllowed,newer,version,REPO,PAYLOAD,SIGNATURE,VERSION_FILE,verifySignature,MAX} from './protocol.mjs';
const git=(...a)=>execFileSync('git',a,{maxBuffer:MAX});
const [previous,sigstorePath]=process.argv.slice(2);
const tag=JSON.parse(fs.readFileSync('acs/'+VERSION_FILE)).version;version(tag);
const lock=fs.readFileSync('acs/package-lock.json');
let files=[];
if(previous!=='baseline'){
 if(!newer(tag,previous))throw Error('Versi rilis harus naik');
 if(sha(git('show',previous+':acs/package-lock.json'))!==sha(lock)||!git('show',previous+':acs/package.json').equals(fs.readFileSync('acs/package.json')))throw Error('Dependensi berubah; perlu manual/bootstrap');
 const changes=git('diff','--name-status','--no-renames',previous,'HEAD','--','acs').toString().trim().split('\n').filter(Boolean);
 for(const line of changes){
  const [kind,name]=line.split('\t'),p=name.slice(4);
  if(/^(tests|tools)\//.test(p)||/\.(md|txt)$/.test(p))continue;
  if(!['M','A'].includes(kind)||!sourceAllowed(p))throw Error('Perubahan perlu bootstrap manual: '+p);
  const data=fs.readFileSync(name);
  files.push({path:p,before:kind==='A'?null:sha(git('show',previous+':'+name)),after:sha(data),content:data.toString('base64')});
 }
 if(!files.some(f=>f.path===VERSION_FILE))throw Error('Versi tidak berubah');
}
const bytes=Buffer.from(JSON.stringify({schema:1,repository:REPO,from:previous,version:tag,lockSha256:sha(lock),files}));
if(bytes.length>MAX)throw Error('Paket melebihi batas');
const sigstore=createRequire(import.meta.url)(sigstorePath);
const bundle=Buffer.from(JSON.stringify(await sigstore.sign(bytes,{tlogUpload:true,timeout:15000,retry:2})));
await verifySignature(sigstore,bytes,bundle,undefined);
fs.mkdirSync('release-output',{recursive:true});
fs.writeFileSync('release-output/'+PAYLOAD,bytes);
fs.writeFileSync('release-output/'+SIGNATURE,bundle);
console.log('Signed and verified',tag);
