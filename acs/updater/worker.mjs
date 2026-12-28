import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {sha,fetchPackage,verifySignature,parsePayload,checkedPath,newer,VERSION_FILE} from './protocol.mjs';
const [action,root,port,sigstorePath]=process.argv.slice(2),state=path.join(root,'.andhara-update');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const file=n=>path.join(state,n),journal=file('transaction.json');
function atomic(f,b){const tmp=f+'.tmp-'+process.pid;fs.writeFileSync(tmp,b,{mode:0o600,flag:'wx'});fs.renameSync(tmp,f)}
function json(f,obj){atomic(f,JSON.stringify(obj))}
const status=(phase,message,extra={})=>json(file('status.json'),{phase,message,time:new Date().toISOString(),...extra});
const current=()=>read(path.join(root,VERSION_FILE)).version;
function safeDir(p){fs.mkdirSync(p,{mode:0o700});}
function before(f){const dest=checkedPath(root,f.path,true);return fs.existsSync(dest)?sha(fs.readFileSync(dest)):null}
function loadTx(){return read(journal)}
function dataOf(f){return Buffer.from(f.content,'base64')}
function replaceFile(dest,bytes){atomic(dest,bytes)}
async function prepare(){
 if(fs.existsSync(journal))throw Error('Transaksi lama perlu dipulihkan');
 const request=read(file('request.json'));status('checking','Memeriksa signature dan kompatibilitas');
 fs.unlinkSync(file('request.json'));
 if(!Number.isFinite(request.created)||Math.abs(Date.now()-request.created)>15*60000||!newer(request.version,current()))throw Error('Permintaan kedaluwarsa atau versi tidak valid');
 const [bytes,bundle]=await fetchPackage(request.version);
 const sigstore=createRequire(import.meta.url)(sigstorePath);
 await verifySignature(sigstore,bytes,bundle,file('tuf'));
 const payload=parsePayload(bytes,current(),request.version,sha(fs.readFileSync(path.join(root,'package-lock.json'))));
 const dir=fs.mkdtempSync(file('backup-'));
 try{
  for(const f of payload.files){
   if(before(f)!==f.before)throw Error('Source lokal berbeda: '+f.path+'; upgrade manual diperlukan');
   const d=path.join(dir,f.path);fs.mkdirSync(path.dirname(d),{recursive:true,mode:0o700});
   if(f.before!==null)fs.writeFileSync(d,fs.readFileSync(checkedPath(root,f.path)),{mode:0o600,flag:'wx'});
   if(/\.(mjs|js)$/.test(f.path)){
    const check=path.join(dir,'check-'+path.basename(f.path).replace(/\.js$/,'.mjs'));fs.writeFileSync(check,dataOf(f),{mode:0o600,flag:'wx'});
    execFileSync(process.execPath,['--check',check],{timeout:15000,stdio:'ignore'});fs.unlinkSync(check);
   }
  }
  json(journal,{payload,backup:dir,phase:'prepared'});status('prepared','Paket terverifikasi; backup tersedia');
 }catch(e){fs.rmSync(dir,{recursive:true,force:true});throw e}
}
function apply(){
 const t=loadTx();if(t.phase!=='prepared')throw Error('Status transaksi tidak valid');
 for(const f of t.payload.files)if(before(f)!==f.before)throw Error('Source berubah setelah backup');
 t.phase='applying';json(journal,t);status('applying','Memasang source panel');
 for(const f of t.payload.files)replaceFile(checkedPath(root,f.path,true),dataOf(f));
 status('restarting','Menunggu panel hidup kembali');
}
function restore(){
 if(!fs.existsSync(journal))return;
 const t=loadTx();status('rolling-back','Mengembalikan source panel');
 if(t.phase==='applying')for(const f of [...t.payload.files].reverse()){
  const dest=checkedPath(root,f.path,true);
  if(f.before===null){fs.rmSync(dest,{force:true});continue}
  const old=fs.readFileSync(path.join(t.backup,f.path));
  if(sha(old)!==f.before)throw Error('Backup tidak valid');
  replaceFile(dest,old);
 }
 fs.unlinkSync(journal);
 status('failed','Pembaruan dibatalkan. Source panel sebelumnya dipulihkan.');
}
async function health(){
 const t=loadTx(),target=t.payload.version;
 const r=await fetch('http://127.0.0.1:'+port+'/api/andhara-update/health',{redirect:'error',signal:AbortSignal.timeout(2000)});
 const d=await r.json();if(!r.ok||d.ok!==true||d.version!==target)throw Error('Panel belum sehat');
}
function finish(){const t=loadTx();fs.unlinkSync(journal);status('success','Pembaruan berhasil',{version:t.payload.version});}
try{
 if(action==='prepare')await prepare();
 else if(action==='apply')apply();
 else if(action==='rollback')restore();
 else if(action==='health')await health();
 else if(action==='finish')finish();
 else throw Error('Perintah updater tidak valid');
}catch(e){
 if(action==='prepare'){try{fs.rmSync(file('request.json'),{force:true})}catch{}}
 if(action!=='health')try{status('failed',String(e.message||'Pembaruan gagal').slice(0,300))}catch{}
 process.exitCode=1;
}
