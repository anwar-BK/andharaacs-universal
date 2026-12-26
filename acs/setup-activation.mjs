// Opt-in fresh-install activation. No account/password or gateway credential enters the ACS wizard.
import {randomBytes} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {createCenterLicense} from './center-license.mjs';
import {readResponse,keyFingerprint} from './license-sdk/license.mjs';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const nonce=()=>randomBytes(32).toString('hex');
function readPrivate(path){
 const st=lstatSync(path);if(!st.isFile()||st.isSymbolicLink()||st.size>4096||(st.mode&0o077))throw Error('State setup lisensi tidak valid.');
 return JSON.parse(readFileSync(path,'utf8'));
}
export function createSetupActivation(root,{centerUrl,allowLocalHttp=false,timeoutMs=4000,ensureKey=null}={}){
 const u=new URL(centerUrl);if(u.username||u.password||u.search||u.hash||u.pathname!=='/'||!(u.protocol==='https:'||allowLocalHttp&&u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))throw Error('License Center wajib HTTPS; HTTP hanya loopback lab.');
 const endpoint=u.origin,keyPath=join(root,'license-center-public.pem'),path=join(root,'license-setup.pending.json');
 const store=createCenterLicense(root,{centerUrl:endpoint,allowLocalHttp,timeoutMs});
 function read(){try{const v=readPrivate(path);if(!hex(v.installationId)||!hex(v.code)||!hex(v.secret)||v.endpoint!==endpoint)throw Error('State setup lisensi tidak valid.');return v}catch(e){if(e.code==='ENOENT')return null;throw e}}
 function pending(){const existing=read();if(existing)return existing;const v={installationId:store.status().installationId,code:nonce(),secret:nonce(),endpoint};const tmp=path+'.'+nonce();try{writeFileSync(tmp,JSON.stringify(v),{flag:'wx',mode:0o600});linkSync(tmp,path)}finally{try{unlinkSync(tmp)}catch(e){if(e.code!=='ENOENT')throw e}}return v}
 async function request(route,v){
  if(ensureKey)await ensureKey();
  const options={redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs)};
  const keyStat=lstatSync(keyPath);if(!keyStat.isFile()||keyStat.isSymbolicLink()||keyStat.size>4096)throw Error('Kunci publik pusat tidak valid.');
  const expected=keyFingerprint(readFileSync(keyPath,'utf8'));const key=await fetch(endpoint+'/api/v1/public-key',options);
  if(!key.ok||keyFingerprint((await readResponse(key)).publicKey)!==expected)throw Error('Kunci License Center tidak sesuai.');
  const r=await fetch(endpoint+'/api/v1/setup/'+route,{...options,signal:AbortSignal.timeout(timeoutMs),method:'POST',headers:{authorization:'Bearer '+v.secret,'content-type':'application/json'},body:JSON.stringify({installationId:v.installationId,...(route==='start'?{code:v.code}:{})})});
  if(!r.ok)throw Error('Pusat lisensi menolak permintaan. Periksa konfigurasi dan tautan setup.');return readResponse(r);
 }
 const local=()=>{const s=store.status();return {active:s.active&&s.format==='universal-v2'&&s.paired,plan:s.plan,expiresAt:s.expiresAt}};
 function clear(){try{unlinkSync(path)}catch(e){if(e.code!=='ENOENT')throw e}}
 async function start(){const current=local();if(current.active)return {state:'active',...current};const v=pending();const r=await request('start',v);return {state:r.state,active:false,portalUrl:endpoint+'/customer#setup='+v.code}}
 async function status(){const s=local();if(s.active){clear();return {state:'active',...s}}const v=read();if(!v)return {state:'new',active:false};const r=await request('status',v);if(r.active===true){const result=await store.pair(v.installationId,v.secret);if(!result.status.active||result.status.format!=='universal-v2')throw Error('Lisensi pusat belum dapat diverifikasi.');const checked=local();if(!checked.active)throw Error('Aktivasi belum lengkap.');clear();return {state:'active',...checked}}return {state:r.state,active:false,portalUrl:endpoint+'/customer#setup='+v.code}}
 return {start,status,local,endpoint,allowLocalHttp};
}
