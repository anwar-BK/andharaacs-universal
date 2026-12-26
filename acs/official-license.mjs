// Public Ed25519 verification key of ANDHARA License Center RC7 LAB.
// Pinned from the official HTTPS endpoint; no issuer secrets belong in this repository.
import {randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {keyFingerprint} from './license-sdk/license.mjs';
export const OFFICIAL_CENTER='https://license.billing-wifi.my.id';
export const OFFICIAL_PUBLIC_KEY='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAEWLHn53683dKpQIfsc3XFEOTqAVUI+f5HX98llmWyNE=\n-----END PUBLIC KEY-----\n';
export function installOfficialKey(root){
 const keyPath=join(root,'license-center-public.pem');
 function check(){
  const s=lstatSync(keyPath);
  if(!s.isFile()||s.isSymbolicLink()||s.size>4096||keyFingerprint(readFileSync(keyPath,'utf8'))!==keyFingerprint(OFFICIAL_PUBLIC_KEY))throw Error('Kunci pusat berbeda; pertahankan state lama dan hubungi ANDHARA.');
 }
 try{check();return}catch(e){if(e.code!=='ENOENT')throw e}
 const temp=keyPath+'.tmp-'+randomBytes(12).toString('hex');
 try{writeFileSync(temp,OFFICIAL_PUBLIC_KEY,{flag:'wx',mode:0o600});try{linkSync(temp,keyPath)}catch(e){if(e.code!=='EEXIST')throw e}check()}finally{try{unlinkSync(temp)}catch(e){if(e.code!=='ENOENT')throw e}}
}
