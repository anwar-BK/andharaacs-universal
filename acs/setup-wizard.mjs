// RC11: bootstrap on trusted LAN or loopback, no existing DB or config may be adopted.
import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {lstatSync,openSync,writeFileSync,fsyncSync,closeSync,linkSync,unlinkSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseEngine,probeNbi} from './universal-engine.mjs';
import {readProfile} from './installer/profile.mjs';
import {parsePanelAccess,setupRequestAllowed} from './panel-access.mjs';
const blockers=['.env','database.sqlite','database.sqlite-wal','database.sqlite-shm','database.sqlite-journal','engine-settings.json','auto-cr-state.json'];
export function assertFresh(root){for(const name of blockers){try{lstatSync(join(root,name));throw Error('Setup ditolak: '+name+' sudah ada. Gunakan konfigurasi lama atau direktori instalasi baru.');}catch(e){if(e.code!=='ENOENT')throw e;}}}
export function validateSetup(input,{save=false,profile=null}={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Format setup tidak valid.');
 const expected=['mode','nbiUrl','cwmpUrl',...(save?['password','confirmPassword']:[])];
 const optional=['manualRefresh','managementCidrs'];
 const provided=optional.some(k=>Object.hasOwn(input,k));
 if(Object.keys(input).sort().join()!==[...expected,...(provided?optional:[])].sort().join())throw Error('Field setup tidak valid.');
 if(provided&&(typeof input.manualRefresh!=='boolean'||typeof input.managementCidrs!=='string'||input.managementCidrs.length>2048))throw Error('Pengaturan Summon tidak valid.');
 const manual=input.manualRefresh!==false,ranges=(input.managementCidrs||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(input.mode==='managed-local'&&profile?.mode!=='managed-local')throw Error('Engine bawaan belum disiapkan. Jalankan installer RC4 mode full.');
 if(profile?.mode==='managed-local'&&input.mode!=='managed-local')throw Error('Instalasi ini khusus engine bawaan. Gunakan instalasi terpisah untuk engine lain.');
 if(!['existing-local','external','managed-local'].includes(input.mode))throw Error('Mode tidak valid.');
 for(const key of ['nbiUrl','cwmpUrl'])if(typeof input[key]!=='string'||input[key].length>2048)throw Error('URL tidak valid.');
 if(input.cwmpUrl&&new URL(input.cwmpUrl).pathname!=='/')throw Error('CWMP harus berupa origin.');
 const cfg=parseEngine({ACS_ENGINE_MODE:input.mode,ACS_NBI_URL:input.nbiUrl,ACS_CWMP_URL:input.cwmpUrl,ACS_MANAGEMENT_CIDRS:ranges.join(',')||'all',ACS_MANUAL_REFRESH:String(manual),ACS_AUTO_REFRESH:'false'});
 if(input.mode==='managed-local'&&(cfg.root!==profile.nbiUrl||cfg.cwmp!==profile.cwmpUrl))throw Error('Alamat engine bawaan dikunci oleh installer.');
 const host=new URL(cfg.root).hostname;
 if(input.mode==='existing-local'&&!['127.0.0.1','localhost','[::1]'].includes(host))throw Error('Mode lokal harus menggunakan localhost, 127.0.0.1 atau ::1. Gunakan mode eksternal untuk alamat lain.');
 for(const url of [cfg.root,cfg.cwmp].filter(Boolean))if(!/^https?:\/\/[a-zA-Z0-9.:[\]-]+$/.test(url))throw Error('Karakter origin tidak didukung.');
 if(save&&(typeof input.password!=='string'||input.password!==input.confirmPassword||input.password.length<10||Buffer.byteLength(input.password)>72||/[\x00-\x1f\x7f]/.test(input.password)))throw Error('Password admin harus minimal 10 karakter, maksimal 72 byte, tanpa karakter kontrol, dan konfirmasi sama.');
 return cfg;
}
export function writeInitialConfig(root,cfg,hash,activation=null){
 assertFresh(root);
 if(!/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(hash))throw Error('Hash admin tidak valid.');
 const data=['NODE_ENV=production','JWT_SECRET='+randomBytes(48).toString('hex'),"ACS_ADMIN_PASSWORD_HASH='"+hash+"'",'ACS_ENGINE_MODE='+cfg.mode,'ACS_NBI_URL='+cfg.root,'ACS_CWMP_URL='+(cfg.cwmp||''),'ACS_MANAGEMENT_CIDRS='+cfg.ranges.join(','),'ACS_MANUAL_REFRESH='+String(cfg.manual),'ACS_AUTO_REFRESH=false','ACS_AUTO_CR='+String(cfg.mode==='managed-local'),...(activation?['ACS_LICENSE_CENTER_URL='+activation.endpoint,'ACS_LICENSE_LAB_HTTP='+(activation.allowLocalHttp?'1':'0')]:[]),''].join('\n');
 const tmp=join(root,'.env.setup-'+randomBytes(16).toString('hex'));let fd;
 try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,data);fsyncSync(fd);closeSync(fd);fd=undefined;assertFresh(root);linkSync(tmp,join(root,'.env'));}finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
const html=readFileSync(new URL('./setup/index.html',import.meta.url));
const script=readFileSync(new URL('./setup/wizard.js',import.meta.url));
const css=readFileSync(new URL('./setup/style.css',import.meta.url));
export function renderSetupHtml(profile,activation=false){
 let page=html.toString('utf8');
 if(profile?.mode==='managed-local'){
  page=page.replace('Sumber: GenieACS lokal.','Sumber: GenieACS bawaan sudah disiapkan.').replace('value="existing-local" checked','value="existing-local" disabled').replace('value="external"','value="external" disabled').replace('class="choice disabled"','class="choice"').replace('value="managed-local" disabled','value="managed-local" checked').replace('Engine bawaan belum disiapkan oleh installer.','Engine bawaan sudah disiapkan; koneksi akan diuji sebelum disimpan.').replace('id="nbi" type="url"','id="nbi" readonly type="url"').replace('id="cwmp" type="url"','id="cwmp" readonly value="'+profile.cwmpUrl+'" type="url"');
 }else if(profile?.mode==='external'){
  page=page.replace('Sumber: GenieACS lokal.','Sumber: GenieACS eksternal. Masukkan alamat NBI.').replace('id="connection"','id="connection" open').replace('value="existing-local" checked','value="existing-local"').replace('value="external"','value="external" checked').replace('value="http://127.0.0.1:7557"','value=""');
 }
 if(activation)page=page.replace('id="licenseSetup" hidden','id="licenseSetup"').replace('id="save" type="submit"','id="save" type="submit" disabled');
 return page;
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
function tokenOK(actual,expected){if(typeof actual!=='string'||actual.length!==expected.length)return false;const a=Buffer.from(actual),b=Buffer.from(expected);return a.length===b.length&&timingSafeEqual(a,b);}
async function body(req){if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Error('JSON diperlukan.');let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>8192)throw Error('Body terlalu besar.');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
export function createSetupServer({root,access=parsePanelAccess(),token=randomBytes(24).toString('hex'),probe=probeNbi,hashPassword=async p=>(await import('bcryptjs')).default.hash(p,12),onComplete=()=>{},activation=null}){
 assertFresh(root);const profile=readProfile(root);let busy=false,done=false;
 const server=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
  const port=server.address()?.port;
  if(!setupRequestAllowed(req,port,access))return json(res,403,{message:'Akses setup ditolak: gunakan alamat IP server dari jaringan yang diizinkan.'});
  if(req.method==='GET'){
   const assets={'/':['text/html',renderSetupHtml(profile,!!activation)],'/setup':['text/html',renderSetupHtml(profile,!!activation)],'/wizard.js':['text/javascript',script],'/style.css':['text/css',css]};const asset=assets[req.url];if(!Array.isArray(asset))return json(res,404,{message:'Tidak ditemukan.'});res.writeHead(200,{'Content-Type':asset[0]+'; charset=utf-8'});return res.end(asset[1]);
  }
  if(req.method!=='POST'||!['/api/setup/test','/api/setup/complete',...(activation?['/api/setup/license/start','/api/setup/license/status']:[])].includes(req.url))return json(res,404,{message:'Tidak ditemukan.'});
  if(req.headers.origin!=='http://'+req.headers.host||!tokenOK(req.headers['x-setup-token'],token))return json(res,403,{message:'Kode setup atau origin tidak valid.'});
  if(done||busy)return json(res,409,{message:'Setup sudah selesai atau sedang diproses.'});
  busy=true;
  try{
   assertFresh(root);const save=req.url.endsWith('/complete');const data=await body(req);if(activation&&req.url.startsWith('/api/setup/license/')){if(!data||Array.isArray(data)||Object.keys(data).length)throw Error('Field aktivasi tidak valid.');try{return json(res,200,await activation[req.url.endsWith('/start')?'start':'status']())}catch(e){return json(res,502,{message:e.message==='License Center produksi belum aktif.'?e.message:'Aktivasi belum dapat diperiksa. Periksa akses dan kunci License Center, lalu coba lagi.'})}}if(save&&activation&&!activation.local().active)return json(res,402,{message:'Aktifkan trial atau lisensi berbayar sebelum menyelesaikan setup.'});const cfg=validateSetup(data,{save,profile});
   let check;try{check=await probe(cfg);}catch{return json(res,502,{message:'NBI tidak dapat dihubungi atau respons tidak valid. Periksa alamat dan akses jaringan.'});}
   if(!check?.success)return json(res,502,{message:'Uji NBI gagal.'});
   if(!save)return json(res,200,{message:'Koneksi NBI berhasil.',deviceSample:check.deviceSample});
   const hash=await hashPassword(data.password);if(activation&&!activation.local().active)return json(res,402,{message:'Lisensi belum aktif. Periksa kembali.'});writeInitialConfig(root,cfg,hash,activation);done=true;
   res.once('finish',()=>onComplete(server));return json(res,200,{message:'Konfigurasi tersimpan. Panel akan segera dibuka.'});
  }catch(e){return json(res,400,{message:e instanceof SyntaxError?'JSON/URL tidak valid.':e.code?'Penyimpanan setup gagal.':e.message});}finally{busy=false;}
 });
 server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=30;
 return {server,token};
}
