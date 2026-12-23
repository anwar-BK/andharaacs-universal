import {isIP} from 'node:net';
import {readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
export const LOCAL_NBI='http://127.0.0.1:7557';
export function validateProfile(p){
 if(!p||typeof p!=='object'||Array.isArray(p))throw Error('Profil installer tidak valid');
 if(['existing-local','external'].includes(p.mode)&&Object.keys(p).length===1)return Object.freeze({mode:p.mode});
 if(p.mode==='managed-local'&&Object.keys(p).sort().join()==='cwmpUrl,mode,nbiUrl'&&p.nbiUrl===LOCAL_NBI){
  let u;try{u=new URL(p.cwmpUrl);}catch{throw Error('CWMP managed tidak valid');}
  if(u.protocol==='http:'&&isIP(u.hostname)===4&&u.hostname!=='0.0.0.0'&&u.port==='7547'&&p.cwmpUrl===u.origin)return Object.freeze({...p});
 }
 throw Error('Profil installer tidak valid');
}
export function readProfile(root){const f=join(root,'installer-profile.json');try{const st=lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.size>2048)throw Error('File profil installer tidak aman');return validateProfile(JSON.parse(readFileSync(f,'utf8')));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
export function suggestMode(localNbi){return localNbi?'existing-local':'external';}
export function checkFullHardware({arch,flags,ramKiB}){
 const f=new Set(flags.toLowerCase().split(/\s+/));
 if(arch==='x86_64'&&!f.has('avx'))return 'CPU x86 membutuhkan AVX untuk MongoDB modern.';
 if(arch==='aarch64'&&(!f.has('atomics')||!f.has('asimdhp')))return 'ARM lama tidak memenuhi pemeriksaan awal MongoDB ARMv8.2-A.';
 if(!['x86_64','aarch64'].includes(arch))return 'Arsitektur tidak didukung.';
 if(!Number.isFinite(ramKiB)||ramKiB<1700000)return 'Full Installation LAB memerlukan RAM sekitar 2 GB (MemTotal minimal 1700000 KiB).';
 return null;
}
