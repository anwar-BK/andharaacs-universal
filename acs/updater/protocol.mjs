// Architecture-neutral, signed, panel-source-only update protocol.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
export const REPO='anwar-BK/andharaacs-universal';
export const IDENTITY='https://github.com/'+REPO+'/.github/workflows/andhara-release.yml@refs/heads/main';
export const ISSUER='https://token.actions.githubusercontent.com';
export const PAYLOAD='andharaacs-panel-update.json',SIGNATURE=PAYLOAD+'.sigstore.json';
export const MAX=20*1024*1024, BUNDLE_MAX=256*1024;
export const VERSION_FILE='update-version.json';
export const tagPattern=/^v5\.7\.0-rc\.\d{1,4}\.\d{1,4}$/;
export function version(s){if(typeof s!=='string'||!tagPattern.test(s))throw Error('Versi tidak didukung');return s.split('.').slice(-2).map(Number)}
export function newer(a,b){const x=version(a),y=version(b);return x[0]>y[0]||x[0]===y[0]&&x[1]>y[1]}
export const sha=b=>createHash('sha256').update(b).digest('hex');
export function sourceAllowed(p){
 return typeof p==='string'&&p.length<160&&/^[A-Za-z0-9_./-]+$/.test(p)&&!p.split('/').some(x=>!x||x==='.'||x==='..'||x.startsWith('.'))&&(p===VERSION_FILE||
 /^[A-Za-z0-9_-]+\.(?:mjs|js)$/.test(p)||/^public\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|css|html)$/.test(p))&&!['launcher.mjs','setup-wizard.mjs','setup-activation.mjs','update-manager.mjs'].includes(p);
}
export function checkedPath(root,p,absent=false){
 if(!sourceAllowed(p))throw Error('File di luar cakupan panel');
 const f=path.join(root,p);let cur=root;
 for(const part of p.split('/').slice(0,-1)){cur=path.join(cur,part);const st=fs.lstatSync(cur);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Direktori source tidak aman')}
 try{const st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)throw Error('File source tidak aman');}catch(e){if(!(absent&&e.code==='ENOENT'))throw e;}
 return f;
}
export function parsePayload(bytes,current,tag,lockHash){
 if(bytes.length>MAX)throw Error('Paket terlalu besar');
 const p=JSON.parse(bytes);
 if(p.schema!==1||p.repository!==REPO||p.from!==current||p.version!==tag||!newer(tag,current)||p.lockSha256!==lockHash||!Array.isArray(p.files)||p.files.length<1||p.files.length>150)throw Error('Paket tidak kompatibel dengan instalasi ini');
 const seen=new Set(); let total=0;
 for(const f of p.files){
  if(!sourceAllowed(f.path)||seen.has(f.path)||!(f.before===null||/^[a-f0-9]{64}$/.test(f.before))||!/^[a-f0-9]{64}$/.test(f.after)||typeof f.content!=='string'||! /^[A-Za-z0-9+/]*={0,2}$/.test(f.content))throw Error('Daftar file tidak valid');
  const data=Buffer.from(f.content,'base64');total+=data.length;
  if(total>MAX||sha(data)!==f.after)throw Error('Hash file tidak cocok');
  if(f.path===VERSION_FILE&&JSON.parse(data).version!==tag)throw Error('Versi file tidak cocok');
  seen.add(f.path);
 }
 if(!seen.has(VERSION_FILE))throw Error('Versi baru tidak ada');
 return p;
}
async function download(url,limit,api=false){
 let u=new URL(url);
 for(let i=0;i<5;i++){
  if(u.protocol!=='https:'||u.username||u.password||u.port||!(api?u.hostname==='api.github.com':['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(u.hostname)))throw Error('Origin unduhan ditolak');
  const r=await fetch(u,{redirect:'manual',headers:{'User-Agent':'AndharaACS-Updater/1',Accept:api?'application/vnd.github+json':'application/octet-stream'},signal:AbortSignal.timeout(60000)});
  if([301,302,303,307,308].includes(r.status)){const loc=r.headers.get('location');await r.body?.cancel();if(!loc)throw Error('Redirect tidak valid');u=new URL(loc,u);continue}
  if(!r.ok){await r.body?.cancel();throw Error('GitHub HTTP '+r.status)}
  if(Number(r.headers.get('content-length'))>limit){await r.body?.cancel();throw Error('Unduhan terlalu besar')}
  const chunks=[];let n=0;for await(const c of r.body){n+=c.length;if(n>limit)throw Error('Unduhan terlalu besar');chunks.push(c)}
  return Buffer.concat(chunks);
 }
 throw Error('Redirect terlalu banyak');
}
export async function releases(){
 const list=JSON.parse(await download('https://api.github.com/repos/'+REPO+'/releases?per_page=30',1024*1024,true));
 if(!Array.isArray(list))throw Error('Daftar release tidak valid');
 return list.filter(r=>!r.draft&&tagPattern.test(r.tag_name)&&Array.isArray(r.assets)&&[PAYLOAD,SIGNATURE].every(n=>r.assets.some(a=>a.name===n))).map(r=>({version:r.tag_name,title:String(r.name||r.tag_name).slice(0,120),notes:String(r.body||'').slice(0,1800),date:r.published_at,url:'https://github.com/'+REPO+'/releases/tag/'+r.tag_name})).sort((a,b)=>newer(a.version,b.version)?-1:newer(b.version,a.version)?1:0);
}
export async function fetchPackage(tag){
 version(tag);const base='https://github.com/'+REPO+'/releases/download/'+tag+'/';
 return Promise.all([download(base+PAYLOAD,MAX),download(base+SIGNATURE,BUNDLE_MAX)]);
}
export async function verifySignature(sigstore,bytes,bundle,cache){
 // No caller-configured issuer, identity, roots or verification thresholds.
 await sigstore.verify(JSON.parse(bundle),bytes,{certificateIssuer:ISSUER,certificateIdentityURI:IDENTITY,tlogThreshold:1,ctLogThreshold:1,tufCachePath:cache,timeout:10000,retry:1});
}
