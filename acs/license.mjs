// RC6 offline signed licensing. Never stops the GenieACS engine or touches CPE.
import {randomBytes,createPublicKey,verify,sign} from 'node:crypto';
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,linkSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
const PRODUCT='AndharaACS-Universal', DAY=86400000;
const idOK=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const enc=b=>Buffer.from(b).toString('base64url');
function decode(s){if(typeof s!=='string'||!s||!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Format lisensi tidak valid.');const b=Buffer.from(s,'base64url');if(enc(b)!==s)throw Error('Format lisensi tidak valid.');return b;}
function payloadOK(p){
 if(!p||Object.keys(p).sort().join()!=='expiresAt,installationId,issuedAt,licenseId,plan,product,version'||p.product!==PRODUCT||p.version!==1||!idOK(p.installationId)||!idOK(p.licenseId)||!['trial','monthly'].includes(p.plan)||!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||p.issuedAt<0||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>(p.plan==='trial'?30:31)*DAY)throw Error('Isi lisensi tidak valid.');
 return p;
}
export function issueLicense(privateKey,{installationId,plan,days,now=Date.now()}){
 if(!Number.isInteger(days)||days<1)throw Error('Durasi harus berupa hari bulat positif.');
 const p=payloadOK({product:PRODUCT,version:1,installationId,licenseId:randomBytes(32).toString('hex'),plan,issuedAt:now,expiresAt:now+days*DAY});
 const raw=Buffer.from(JSON.stringify(p));return enc(raw)+'.'+enc(sign(null,raw,privateKey));
}
export function validateLicense(token,key,installationId,now=Date.now()){
 if(typeof token!=='string'||token.length>4096)throw Error('Format lisensi tidak valid.');
 const parts=token.trim().split('.');if(parts.length!==2)throw Error('Format lisensi tidak valid.');
 const raw=decode(parts[0]),sig=decode(parts[1]);const pub=createPublicKey(key);
 if(pub.asymmetricKeyType!=='ed25519'||sig.length!==64||!verify(null,raw,pub,sig))throw Error('Tanda tangan lisensi tidak valid.');
 const p=payloadOK(JSON.parse(raw));if(p.installationId!==installationId)throw Error('Lisensi untuk instalasi lain.');
 if(now<p.issuedAt)throw Error('Lisensi belum berlaku atau jam server salah.');
 return {...p,active:now<p.expiresAt,remainingDays:Math.max(0,Math.ceil((p.expiresAt-now)/DAY))};
}
function readSmall(file,max){const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>max)throw Error('File lisensi tidak valid.');return readFileSync(file,'utf8');}
function atomic(file,data,{exclusive=false}={}){const tmp=file+'.tmp-'+randomBytes(12).toString('hex');let fd;try{fd=openSync(tmp,'wx',0o600);writeFileSync(fd,data);fsyncSync(fd);closeSync(fd);fd=undefined;if(exclusive)linkSync(tmp,file);else renameSync(tmp,file);}finally{if(fd!==undefined)closeSync(fd);try{unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}}}
export function createLicenseStore(root,{now=Date.now}={}){
 const identity=join(root,'license-installation.id'),license=join(root,'license.token'),key=join(root,'license-public.pem');
 function readId(){const id=readSmall(identity,128).trim();if(!idOK(id))throw Error('ID instalasi tidak valid.');return id;}
 let id;try{id=readId();}catch(e){if(e.code!=='ENOENT')throw e;try{atomic(identity,randomBytes(32).toString('hex')+'\n',{exclusive:true});}catch(e){if(e.code!=='EEXIST')throw e;}id=readId();}
 function publicKey(){const raw=readSmall(key,4096);if(!raw.includes('-----BEGIN PUBLIC KEY-----')||createPublicKey(raw).asymmetricKeyType!=='ed25519')throw Error('Kunci publik Ed25519 diperlukan.');return raw;}
 function status(){const base={installationId:id,active:false,plan:null,expiresAt:null,remainingDays:0};let pub;try{pub=publicKey();}catch{return {...base,code:'key_missing',message:'Kunci publik penerbit belum tersedia atau tidak valid.'};}let token;try{token=readSmall(license,4096);}catch(e){return {...base,code:e.code==='ENOENT'?'unlicensed':'invalid',message:e.code==='ENOENT'?'Aktivasi lisensi diperlukan.':'File lisensi tidak valid.'};}try{const p=validateLicense(token,pub,id,now());return {...base,active:p.active,plan:p.plan,expiresAt:p.expiresAt,remainingDays:p.remainingDays,code:p.active?'active':'expired',message:p.active?'Lisensi aktif.':'Lisensi kedaluwarsa. Perbarui untuk membuka panel.'};}catch{return {...base,code:'invalid',message:'Lisensi tidak valid atau jam server tidak sesuai.'};}}
 function activate(token){const p=validateLicense(token,publicKey(),id,now());if(!p.active)throw Error('Lisensi sudah kedaluwarsa.');atomic(license,token.trim()+'\n');return status();}
 return {status,activate};
}
const allowed=new Set(['GET /api/public/app-name','POST /api/auth/login','POST /api/auth/refresh','POST /api/auth/logout','GET /api/auth/user','POST /api/auth/change-password','POST /api/auth/change-username','GET /api/license/status','POST /api/license/activate','POST /api/license/pair','POST /api/license/sync','POST /api/license/payments/plans','POST /api/license/payments/options','POST /api/license/payments/list','POST /api/license/payments/create','POST /api/license/payments/refresh']);
export function licenseGate(store){return (req,res,next)=>{if(!/^\/api(?:\/|$)/i.test(req.path)||allowed.has(req.method+' '+req.path)||store.status().active)return next();return res.status(402).json({success:false,code:'license_required',message:'Aktivasi AndharaACS diperlukan.',activationUrl:'/license.html'});};}
