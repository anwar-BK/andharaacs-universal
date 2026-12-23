// Full Express + sqlite3 smoke test; only synthetic data, temporary directories and loopback.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync,cpSync,rmSync,symlinkSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createLicenseStore,issueLicense} from '../license.mjs';
const source=fileURLToPath(new URL('../',import.meta.url));
if(!existsSync(join(source,'node_modules','express')))throw Error('Dependency belum tersedia; jalankan npm ci --omit=dev di salinan LAB terlebih dahulu.');
const hits=[];const ont={_id:'LAB-ONT-1',_deviceId:{_ProductClass:'LAB',_SerialNumber:'LAB001'},_registered:new Date().toISOString(),_lastInform:new Date().toISOString()};
const nbi=createServer((req,res)=>{hits.push([req.method,req.url]);const p=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type','application/json');if(req.method!=='GET'){res.statusCode=405;return res.end('{}');}if(p==='/devices')return res.end(JSON.stringify([ont]));if(['/tasks','/faults','/presets','/provisions'].includes(p))return res.end('[]');res.statusCode=404;res.end('{}');});
async function listen(s){s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;}
async function close(s){await new Promise(r=>{s.close(r);s.closeAllConnections?.();});}
const origin='http://127.0.0.1:'+await listen(nbi);
const base=mkdtempSync(join(tmpdir(),'andhara-rc5-smoke-'));
try{for(const mode of ['existing-local','external']){
 const root=join(base,mode);cpSync(source,root,{recursive:true,filter:p=>!(/^(node_modules|\.git|\.env.*|database\.sqlite.*|engine-settings\.json|installer-profile\.json|license-v2-state|license-installation\.id|license\.token|license-public\.pem|logs|backups|uploads)$/.test(basename(p)))});symlinkSync(join(source,'node_modules'),join(root,'node_modules'),'dir');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');writeFileSync(join(root,'license-public.pem'),publicKey.export({type:'spki',format:'pem'}));const store=createLicenseStore(root);const labToken=issueLicense(privateKey,{installationId:store.status().installationId,plan:'trial',days:1});
 const reserve=createServer();const port=await listen(reserve);await close(reserve);
 const password='Lab!'+randomBytes(15).toString('hex');const env={PATH:process.env.PATH,HOME:root,NODE_ENV:'production',PORT:String(port),JWT_SECRET:randomBytes(48).toString('hex'),ACS_LAB_PASSWORD:password,ACS_ENGINE_MODE:mode,ACS_NBI_URL:origin,ACS_MANAGEMENT_CIDRS:'all',ACS_MANUAL_REFRESH:'false',ACS_AUTO_REFRESH:'false'};
 const child=spawn(process.execPath,['launcher.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});let log='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b).slice(-12000);});
 try{const panel='http://127.0.0.1:'+port;let ready=false;for(let i=0;i<80;i++){if(child.exitCode!==null)break;try{const r=await fetch(panel+'/api/public/app-name',{signal:AbortSignal.timeout(500)});if(r.ok&&(await r.json()).appName==='AndharaACS'){ready=true;break;}}catch{}await sleep(250);}assert.ok(ready,'Panel gagal start: '+log);
 const req=async(path,{method='GET',token,body}={})=>{const r=await fetch(panel+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 assert.equal((await req('/api/engine')).status,402);assert.equal((await req('/api/license/status')).status,401);const login=await req('/api/auth/login',{method:'POST',body:{username:'admin',password}});assert.equal(login.status,200);const token=login.data.token;assert.ok(token);assert.equal((await req('/api/license/activate',{method:'POST',token,body:{token:labToken}})).status,200);assert.equal((await req('/api/engine')).status,401);assert.equal((await req('/api/getdevice',{token:login.data.refreshToken})).status,403);
 const settings=await req('/api/engine',{token});assert.equal(settings.status,200);assert.equal(settings.data.nbiUrl,origin+'/devices');assert.deepEqual(settings.data.managementCidrs,['all']);
 for(const path of ['/api/getdevice','/api/dashboard/metrics','/api/zak-noc-v5','/api/zak-safety/queue','/api/vendor-management/vendors','/api/vendor-management/wifi-security-config','/api/map-settings','/api/mapping-data/nodes','/api/mapping-data/edges']){const r=await req(path,{token});assert.equal(r.status,200,path);assert.notEqual(r.data?.success,false,path);if(path==='/api/getdevice')assert.equal(r.data[0]._id,ont._id);if(path==='/api/zak-noc-v5')assert.equal(r.data.mappingOK,true);}
 assert.equal((await req('/api/reboot-device',{method:'POST',token,body:{device_id:ont._id}})).status,423);const summon=await req('/api/summon-device',{method:'POST',token,body:{device_id:ont._id}});assert.equal(summon.data.success,false);assert.ok(hits.every(x=>x[0]==='GET'));console.log('PASS '+mode+' (synthetic NBI, Express, SQLite)');
 }finally{if(child.exitCode===null){const exited=once(child,'exit');child.kill('SIGKILL');await exited;}}
 }}finally{await close(nbi);rmSync(base,{recursive:true,force:true});}
