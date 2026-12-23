// RC2: staged web settings, immutable NBI binding and process-local active configuration.
import {readFileSync,lstatSync,openSync,closeSync,writeFileSync,fsyncSync,renameSync,unlinkSync,constants} from 'node:fs';
import {dirname,basename,join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {parseEngine,normalizeNbi,probeNbi} from './universal-engine.mjs';
const keys=['cwmpUrl','managementCidrs'];
export function editable(cfg){return {cwmpUrl:cfg.cwmp||'',managementCidrs:[...cfg.ranges]};}
export function publicConfig(cfg){return {mode:cfg.mode,nbiUrl:cfg.devices,cwmpUrl:cfg.cwmp,managementCidrs:[...cfg.ranges],manualRefresh:cfg.manual,autoRefresh:cfg.auto,switchLocked:true};}
function equal(a,b){return JSON.stringify(editable(a))===JSON.stringify(editable(b));}
export function validateEdit(base,input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!==keys.sort().join(','))throw Error('Hanya URL CWMP dan subnet manajemen yang dapat disimpan.');
 if(typeof input.cwmpUrl!=='string'||input.cwmpUrl.length>2048||!Array.isArray(input.managementCidrs)||input.managementCidrs.length>64||input.managementCidrs.some(x=>typeof x!=='string'||x.length>32||x.includes(',')))throw Error('Format pengaturan tidak valid.');
 const cwmp=input.cwmpUrl.trim();
 if(cwmp&&new URL(cwmp).pathname!=='/')throw Error('URL CWMP harus origin tanpa path.');
 // Mode, NBI and feature flags never originate from browser input.
 return parseEngine({ACS_NBI_URL:base.root,ACS_ENGINE_MODE:base.mode,ACS_CWMP_URL:cwmp,ACS_MANAGEMENT_CIDRS:[...new Set(input.managementCidrs.map(x=>x.trim()).filter(Boolean))].join(','),ACS_MANUAL_REFRESH:String(base.manual),ACS_AUTO_REFRESH:String(base.auto)});
}
function readConfig(file,base){
 let stat;try{stat=lstatSync(file);}catch(e){if(e.code==='ENOENT')return base;throw e;}
 if(!stat.isFile()||stat.size>16384||(stat.mode&0o077)!==0)throw Error('File pengaturan engine tidak aman.');
 const raw=JSON.parse(readFileSync(file,'utf8'));
 if(raw?.version!==1||raw.origin!==base.root||raw.mode!==base.mode)throw Error('File pengaturan terikat ke engine berbeda.');
 return validateEdit(base,raw.settings);
}
function atomicWrite(file,data){
 const tmp=join(dirname(file),'.'+basename(file)+'.'+randomBytes(12).toString('hex'));
 let fd;try{fd=openSync(tmp,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY,0o600);writeFileSync(fd,JSON.stringify(data,null,2)+'\n');fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(tmp,file);}finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
export function loadEngineSettings(env,file){const base=parseEngine(env);return readConfig(file,base);}
export function configEnv(cfg){return {ACS_NBI_URL:cfg.root,ACS_ENGINE_MODE:cfg.mode,ACS_CWMP_URL:cfg.cwmp||'',ACS_MANAGEMENT_CIDRS:cfg.ranges.join(','),ACS_MANUAL_REFRESH:String(cfg.manual),ACS_AUTO_REFRESH:String(cfg.auto)};}
export function createEngineSettings({active,file,probe=probeNbi}){
 let testing=false;
 return {
  status(){const saved=readConfig(file,active);return {...publicConfig(active),saved:editable(saved),restartRequired:!equal(active,saved)};},
  async test(){if(testing)throw Object.assign(Error('Pengujian sedang berlangsung.'),{status:429});testing=true;try{return await probe(active);}finally{testing=false;}},
  save(input){const cfg=validateEdit(active,input);atomicWrite(file,{version:1,origin:active.root,mode:active.mode,settings:editable(cfg)});return this.status();},
  reset(){atomicWrite(file,{version:1,origin:active.root,mode:active.mode,settings:editable(active)});return this.status();}
 };
}
// Routes use the existing authenticated, database-verified admin middleware.
export function installEngineSettings(app,auth,admin,store){
 const guard=(req,res,next)=>{res.set('Cache-Control','no-store, private');if(!req.is('application/json'))return res.status(415).json({message:'JSON required'});next();};
 app.get('/api/engine',auth,admin,(req,res)=>{try{return res.json(store.status());}catch{return res.status(503).json({message:'Pengaturan engine tidak dapat dibaca.'});}});
 app.post('/api/engine/test',auth,admin,guard,async(req,res)=>{try{if(Object.keys(req.body||{}).length)return res.status(400).json({message:'Tes hanya untuk NBI aktif.'});const r=await store.test();return res.json({...r,message:'Koneksi NBI berhasil (maksimal satu sampel ONT).'});}catch(e){return res.status(e.status===429?429:502).json({message:e.status===429?e.message:'NBI tidak tersedia atau respons tidak valid.'});}});
 app.put('/api/engine',auth,admin,guard,(req,res)=>{try{return res.json(store.save(req.body));}catch(e){return res.status(400).json({message:e instanceof TypeError?'Format URL tidak valid.':e.code?'Pengaturan gagal disimpan.':e.message});}});
 app.post('/api/engine/reset',auth,admin,guard,(req,res)=>{try{if(Object.keys(req.body||{}).length)return res.status(400).json({message:'Body harus kosong.'});return res.json(store.reset());}catch{return res.status(503).json({message:'Pengaturan gagal dibatalkan.'});}});
}
