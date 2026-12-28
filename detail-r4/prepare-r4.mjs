// Surgical upgrade of the already-installed internal Detail R4. Never distributes the old panel.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {patchLanBundle} from './lan-ui-bridge.mjs';
const [app,stage]=process.argv.slice(2),base=path.dirname(fileURLToPath(import.meta.url)),asset='public/assets/index-BIwpXSQ6.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
function load(root,p){const f=path.join(root,p),st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||fs.realpathSync(f)!==f)throw Error('Source tidak aman: '+p);return fs.readFileSync(f)}
function save(p,s){const f=path.join(stage,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s)}
function swap(s,a,b){if(s.split(a).length!==2)throw Error('Source R4 tidak dikenali: '+a.slice(0,80));return s.replace(a,b)}
if(!app||!stage)throw Error('Usage: prepare-r4.mjs APP STAGE');
if(hash(load(app,'package-lock.json'))!==load(base,'lock.sha256').toString().trim())throw Error('Dependensi R4 lokal berbeda; tidak diubah.');
for(const p of ['andhara-detail-management.mjs','zak-v542-monitor.mjs','getdetaildevice.js','package.json'])load(app,p);
if(!load(app,'andhara-detail-management.mjs').toString().includes('export function targetFromDevice('))throw Error('Validator jaringan R4 lokal tidak tersedia.');
let safety=load(app,'zak-v53-safety.mjs').toString();
if(safety.includes('andhara-r4-lan-layer3'))throw Error('R4.1 sudah ada.');
const query="const [presets,tasks]=await Promise.all(['/presets','/tasks'].map(read));";
const gate="if(!reviewedAuth(presets,presets.length?await read('/provisions'):[]))return result(409,'Preset belum diaudit; Summon ditahan.');";
if(!safety.includes(gate)||!safety.includes("const ROOT='http://127.0.0.1:7557';"))throw Error('Pengamanan Detail R4 berbeda.');
safety=swap(safety,query,"const [presets,tasks]=await Promise.all([read('/presets'),read('/tasks?'+new URLSearchParams({query:JSON.stringify({device:id})}))]);");
const predicate="t.name!=='getParameterValues'||!Array.isArray(t.parameterNames)||!t.parameterNames.length||t.parameterNames.length>48||t.parameterNames.some(p=>!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p))";
const old="   if(tasks.some(t=>"+predicate+"||typeof t.device!=='string'))return result(409,'Ada Task di luar pembacaan aman; audit dahulu.');\n"+
 "   const pending=tasks.filter(t=>!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>now());\n"+
 "   const existing=pending.filter(t=>t.device===id);\n"+
 "   if(!existing.length&&pending.length>=3)return result(409,'Antrean penuh (3 Task).');\n";
safety=swap(safety,old,"   const existing=activeDeviceTasks(tasks,id,now());\n"+
 "   if(existing.some(t=>"+predicate.replace('!isDetailPath(p)','!isDetailPath(p)&&!isLanLayer3Path(p)')+"))return result(409,'ONT ini memiliki Task konfigurasi aktif. Tunggu task selesai.');\n");
const mount="  installDetailManagement(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi});";
safety=swap(safety,mount,"  installLanLayer3(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi});\n"+mount);
safety="import {activeDeviceTasks,installLanLayer3,isLanLayer3Path} from './andhara-r4-lan-layer3.mjs';\n"+safety;
save('zak-v53-safety.mjs',safety);
let server=load(app,'server.js').toString();
if(/licenseGate|createCenterLicense|installUpdateManager/.test(server))throw Error('Bukan instalasi Detail R4 internal lama.');
const admin="adminCheck: id => new Promise((resolve,reject)=>db.get('SELECT role FROM users WHERE id=?',[id],(err,row)=>err?reject(err):resolve(row?.role==='admin'))),";
const serverAnchor='installSafety(app, authenticateToken, {';
if(!server.includes(admin)||!server.includes('function authenticateToken('))throw Error('Autentikasi R4 berbeda.');
server="import {installUpdateManager} from './update-manager.mjs';\n"+swap(server,serverAnchor,
 "installUpdateManager(app,authenticateToken,id=>new Promise((resolve,reject)=>db.get('SELECT role FROM users WHERE id=?',[id],(err,row)=>err?reject(err):resolve(row?.role==='admin'))),__dirname);\n"+serverAnchor);
save('server.js',server);
const bundle=load(app,asset).toString();
if(!bundle.includes('Aurora Teal • Detail R4'))throw Error('Bundle bukan Detail R4.');
save(asset,patchLanBundle(bundle).replace('Aurora Teal • Detail R4','Aurora Teal • Detail R4.1'));
let html=load(app,'public/index.html').toString(),matches=html.match(/src="\/assets\/index-BIwpXSQ6\.js(?:\?[^"]*)?"/g);
if(matches?.length!==1||html.split('</body>').length!==2)throw Error('Index R4 tidak dikenali.');
html=html.replace(matches[0],'src="/assets/index-BIwpXSQ6.js?v=detail-r4.1-update"').replace('</body>','  <script src="/update-link.js?v=detail-r4.1" defer></script>\n</body>');
save('public/index.html',html);
for(const p of ['update-manager.mjs','update-version.json','andhara-r4-engine.mjs','andhara-r4-lan-layer3.mjs','updater/protocol.mjs','public/update-link.js','public/update.html','public/update-ui.js','public/update.css']){
 if(fs.existsSync(path.join(app,p)))throw Error('File update lokal sudah ada: '+p);
 save(p,load(base,p));
}
console.log('Detail R4.1 siap: LAN Huawei, Summon target-only, channel update internal.');
