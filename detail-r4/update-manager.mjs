import fs from 'node:fs';
import path from 'node:path';
import {releases,newer,tagPattern} from './updater/protocol.mjs';
const read=(f)=>JSON.parse(fs.readFileSync(f,'utf8'));
export function installUpdateManager(app,auth,admin,root){
 const current=()=>read(path.join(root,'update-version.json')).version;
 const state=path.join(root,'.andhara-update');
 let cached=null,checked=0,pending=null,lastError=0;
 async function getReleases(force=false){
  if(cached&&Date.now()-checked<(force?60000:6*3600000))return cached;
  if(Date.now()-lastError<60000)throw Error("GitHub belum tersedia");
  if(!pending)pending=releases().then(r=>{cached=r;checked=Date.now();return r}).catch(e=>{lastError=Date.now();throw e}).finally(()=>{pending=null});
  return pending;
 }
 app.get('/api/andhara-update/health',(req,res)=>{
  if(req.socket.remoteAddress!=='127.0.0.1')return res.sendStatus(404);
  res.set('Cache-Control','no-store').json({ok:true,version:current()});
 });
 const guard=[auth,async(req,res,next)=>{
  try{if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await admin(req.user.userId))return res.status(403).json({message:'Khusus admin'});
   res.set('Cache-Control','no-store');next();
  }catch{return res.status(503).json({message:'Validasi admin gagal'})}
 }];
 function status(){if(fs.existsSync(path.join(state,'request.json')))return {phase:'queued',message:'Menunggu updater'};try{return read(path.join(state,'status.json'))}catch{return {phase:'idle'}}}
 const busy=s=>['queued','checking','prepared','applying','restarting','rolling-back'].includes(s.phase);
 app.get('/api/andhara-update/status',...guard,async(req,res)=>{
  const enabled=fs.existsSync(path.join(state,'enabled'));
  let available=null,error=null;
  if(enabled)try{available=(await getReleases(req.query.check==='1')).filter(r=>newer(r.version,current())).at(-1)||null}catch{error='GitHub belum dapat dihubungi. Coba lagi nanti.'}
  res.json({enabled,current:current(),available,job:status(),error});
 });
 app.post('/api/andhara-update/install',...guard,async(req,res)=>{
  try{
   if(!fs.existsSync(path.join(state,'enabled')))return res.status(409).json({message:'Updater belum terpasang'});
   if(busy(status())||fs.existsSync(path.join(state,'request.json')))return res.status(409).json({message:'Pembaruan sedang berlangsung'});
   const tag=req.body?.version;
   if(!tagPattern.test(tag||'')||!newer(tag,current())||(await getReleases()).filter(r=>newer(r.version,current())).at(-1)?.version!==tag)return res.status(400).json({message:'Versi tidak tersedia'});
   fs.writeFileSync(path.join(state,'request.json'),JSON.stringify({version:tag,created:Date.now()}),{flag:'wx',mode:0o600});
   res.status(202).json({message:'Pembaruan dijadwalkan. Jangan matikan server.'});
  }catch{return res.status(503).json({message:'Tidak dapat menjadwalkan pembaruan'})}
 });
}
