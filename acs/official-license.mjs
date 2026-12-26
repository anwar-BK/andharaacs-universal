// Fresh-install bootstrap trusts the fixed HTTPS origin only, then pins its Ed25519 key.
// A preexisting key is never overwritten. Sandbox cannot be used for new production installs.
import {randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {keyFingerprint,readResponse} from './license-sdk/license.mjs';
export const OFFICIAL_CENTER='https://license.billing-wifi.my.id';
export const SANDBOX_PUBLIC_KEY='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAEWLHn53683dKpQIfsc3XFEOTqAVUI+f5HX98llmWyNE=\n-----END PUBLIC KEY-----\n';
export async function installOfficialKey(root,{fetcher=fetch,timeoutMs=4000}={}){
 const path=join(root,'license-center-public.pem');
 function check(expected){
  const s=lstatSync(path);if(!s.isFile()||s.isSymbolicLink()||s.size>4096)throw Error('File kunci pusat tidak valid.');
  const actual=keyFingerprint(readFileSync(path,'utf8'));if(actual!==expected)throw Error('Kunci pusat berbeda. Hubungi ANDHARA untuk migrasi lisensi; kunci lama dipertahankan.');
 }
 const get=async p=>{const r=await fetcher(OFFICIAL_CENTER+p,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs)});if(!r.ok)throw Error('License Center belum tersedia');return readResponse(r,4096)};
 const health=await get('/health');if(health.ok!==true||health.environment!=='production'||health.version!=='1.0.0-production')throw Error('License Center produksi belum aktif.');
 const {publicKey}=await get('/api/v1/public-key');if(typeof publicKey!=='string'||publicKey.length>4096)throw Error('Kunci pusat tidak valid.');
 const expected=keyFingerprint(publicKey);if(expected===keyFingerprint(SANDBOX_PUBLIC_KEY))throw Error('Kunci Sandbox tidak diterima di produksi.');
 try{check(expected);return}catch(e){if(e.code!=='ENOENT')throw e}
 const tmp=path+'.tmp-'+randomBytes(12).toString('hex');try{writeFileSync(tmp,publicKey,{flag:'wx',mode:0o600});try{linkSync(tmp,path)}catch(e){if(e.code!=='EEXIST')throw e}check(expected)}finally{try{unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
