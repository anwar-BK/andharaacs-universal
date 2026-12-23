// Operator approves an exact snapshot, not a blanket bypass. Raw provision scripts never leave NBI to browser.
import {createHash,randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {engine} from './universal-engine.mjs';
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const sorted=x=>x.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
export function fingerprint(root,presets,provisions){
 if(!Array.isArray(presets)||!Array.isArray(provisions))throw Error('NBI response invalid');
 return createHash('sha256').update(JSON.stringify(canonical({root,presets:sorted(presets),provisions:sorted(provisions)}))).digest('hex');
}
export function createPresetReview(dir,cfg,{request=globalThis.fetch,now=Date.now}={}){
 const file=join(dir,'device-management-review.json');
 function approved(presets,provisions){
  try{
   const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.mode&0o022||st.size>4096)return false;
   const row=JSON.parse(readFileSync(file,'utf8'));
   return row.root===cfg.root&&row.digest===fingerprint(cfg.root,presets,provisions);
  }catch{return false;}
 }
 async function read(collection){
  const r=await request(cfg.root+'/'+collection,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('NBI HTTP '+r.status);const rows=await r.json();if(!Array.isArray(rows))throw Error('Invalid NBI');return rows;
 }
 async function inspect(){
  const presets=await read('presets'),provisions=presets.length?await read('provisions'):[];
  return {digest:fingerprint(cfg.root,presets,provisions),presets:presets.map((x,i)=>String(x._id||'preset-'+(i+1)).slice(0,100)),provisions:provisions.map((x,i)=>String(x._id||'provision-'+(i+1)).slice(0,100)),approved:approved(presets,provisions)};
 }
 async function approve(digest,ack,actor){
  if(!ack||typeof digest!=='string'||!/^\w{64}$/.test(digest)||!Number.isInteger(actor))throw Error('Konfirmasi tidak valid');
  const snapshot=await inspect();if(snapshot.digest!==digest)throw Error('Preset/provision berubah; baca ulang.');
  const tmp=file+'.tmp-'+randomBytes(8).toString('hex');let fd;
  try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,JSON.stringify({root:cfg.root,digest,actor,at:new Date(now()).toISOString()}));fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,file);}
  finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e;}}
  return {...snapshot,approved:true};
 }
 function revoke(){try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e;}return {approved:false}}
 return {inspect,approve,approved,revoke};
}
export function installPresetReview(app,auth,adminCheck,review){
 const guard=async(req,res,next)=>{res.set('Cache-Control','no-store');if(req.user?.role!=='admin'||req.user?.portal||req.user?.tokenType||!Number.isInteger(req.user?.userId)||!await adminCheck(req.user.userId).catch(()=>false))return res.status(403).json({message:'Admin required'});next();};
 app.get('/api/device-profiles/review',auth,guard,async(req,res)=>{try{res.json(await review.inspect())}catch{res.status(503).json({message:'Tidak dapat membaca preset/provision NBI.'})}});
 app.post('/api/device-profiles/review',auth,guard,async(req,res)=>{if(!req.is('application/json'))return res.status(400).json({message:'JSON required'});try{res.json(await review.approve(req.body?.digest,req.body?.acknowledge===true,req.user.userId))}catch(e){res.status(409).json({message:'Persetujuan ditolak atau snapshot berubah. Baca ulang.'})}});
 app.delete('/api/device-profiles/review',auth,guard,(req,res)=>res.json(review.revoke()));
}
