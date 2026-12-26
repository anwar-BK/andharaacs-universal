// Keep existing environment-based installations compatible; bootstrap only fresh installs.
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {createSetupServer} from './setup-wizard.mjs';
import {createSetupActivation} from './setup-activation.mjs';
import {OFFICIAL_CENTER,installOfficialKey} from './official-license.mjs';
import {parsePanelAccess} from './panel-access.mjs';
import {networkInterfaces} from 'node:os';
const root=dirname(fileURLToPath(import.meta.url));process.chdir(root);
const start=()=>import('./server.js');
if(existsSync(join(root,'.env'))||process.env.ACS_NBI_URL){await start();}
else{
 if(['JWT_SECRET','ACS_LAB_PASSWORD','ACS_ADMIN_PASSWORD_HASH','ACS_ENGINE_MODE','ACS_CWMP_URL','ACS_MANAGEMENT_CIDRS','ACS_MANUAL_REFRESH','ACS_AUTO_REFRESH','ACS_AUTO_CR'].some(k=>process.env[k]!==undefined))throw Error('Konfigurasi environment parsial. Gunakan konfigurasi lengkap atau environment bersih untuk setup.');
 const port=Number(process.env.PORT||1997);if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT tidak valid.');
 const access=parsePanelAccess(process.env);
 // Fresh installs use the official public issuer by default. Existing .env installs remain untouched.
 const centerUrl=process.env.ACS_LICENSE_CENTER_URL||OFFICIAL_CENTER;
 let verifiedIssuer=false;const ensureKey=async()=>{if(!verifiedIssuer){await installOfficialKey(root);verifiedIssuer=true}};
 const activation=createSetupActivation(root,{centerUrl,allowLocalHttp:process.env.ACS_LICENSE_LAB_HTTP==='1',ensureKey:centerUrl===OFFICIAL_CENTER?ensureKey:null});
 const {server,token}=createSetupServer({root,access,activation,onComplete(s){s.close(()=>start().catch(e=>{console.error('Panel gagal dimulai setelah setup:',e.message);process.exitCode=1;}));s.closeIdleConnections();}});
 server.listen(port,access.host,()=>{
  console.log('AndharaACS RC11 Setup: http://127.0.0.1:'+port+'/setup');
  if(access.mode==='lan'){
   console.log('Alamat panel: http://IP_SERVER:'+port+'/setup');
   try{for(const nic of Object.values(networkInterfaces()).flat())if(nic.family==='IPv4'&&!nic.internal)console.log('Alamat panel: http://'+nic.address+':'+port+'/setup');}catch{console.log('Daftar interface tidak tersedia; gunakan alamat IPv4 server.');}
  }
  console.log('Kode setup sekali pakai: '+token);
  console.log('Akses panel: '+access.mode+'; jaringan klien: '+access.ranges.join(', ')+'. Jangan expose wizard ke internet.');
 });
}
