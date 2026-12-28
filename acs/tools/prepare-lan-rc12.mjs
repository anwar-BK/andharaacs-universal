// Surgical migration for installed RC11 variants. No DB/state/config writes.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {patchLanBundle} from '../lan-ui-bridge.mjs';
const [app,stage]=process.argv.slice(2);
if(!app||!stage)throw Error('Usage: prepare-lan-rc12.mjs APP STAGE');
const base=path.dirname(fileURLToPath(import.meta.url)),asset='public/assets/index-BIwpXSQ6.js';
function load(p){const f=path.join(app,p),st=fs.lstatSync(f);if(!st.isFile()||st.isSymbolicLink()||fs.realpathSync(f)!==f)throw Error('Source tidak aman: '+p);return fs.readFileSync(f,'utf8')}
function save(p,s){const f=path.join(stage,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s)}
function replace(s,a,b){if(s.split(a).length!==2)throw Error('Source tidak dikenali: '+a.slice(0,95));return s.replace(a,b)}
for(const p of ['server.js','universal-engine.mjs','package.json'])load(p);
let safety=load('zak-v53-safety.mjs');
if(!safety.includes("from './andhara-lan-layer3.mjs'")){
 const legacy=safety.includes('Ada Task di luar pembacaan aman; audit dahulu.');
 if(legacy){
  safety=replace(safety,"const [presets,tasks]=await Promise.all(['/presets','/tasks'].map(read));","const [presets,tasks]=await Promise.all([read('/presets'),read('/tasks?'+new URLSearchParams({query:JSON.stringify({device:id})}))]);");
  const first=safety.indexOf("   if(tasks.some(t=>t.name!=='getParameterValues'");
  const end=safety.indexOf('   const q=new URLSearchParams',first);
  if(first<0||end<0||!safety.slice(first,end).includes('Antrean penuh (3 Task)'))throw Error('Pemeriksaan antrean lama tidak dikenali.');
  safety=safety.slice(0,first)+
   "   const existing=activeDeviceTasks(tasks,id,now());\n"+
   "   if(existing.some(t=>t.name!=='getParameterValues'||!Array.isArray(t.parameterNames)||!t.parameterNames.length||t.parameterNames.length>48||t.parameterNames.some(p=>!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p))))return result(409,'ONT ini memiliki Task konfigurasi aktif. Tunggu task selesai.');\n"+
   safety.slice(end);
 }else{
  safety=replace(safety,"const existing=tasks.filter(t=>t.device===id&&(!Number.isFinite(Date.parse(t.expiry))||Date.parse(t.expiry)>now()));","const existing=activeDeviceTasks(tasks,id,now());");
 }
 const mount="  installDetailManagement(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi,presetApproval});";
 safety=replace(safety,mount,"  installLanLayer3(app,authenticateToken,{tryLock,unlock,adminCheck,configuredNbi,licenseActive"+(legacy?",presetApproval":"")+"});\n"+mount);
 safety=safety.replace('!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p))))return result(409,','!isManualPath(p)&&!isAutoPath(p)&&!isDetailPath(p)&&!isLanLayer3Path(p))))return result(409,');
 safety="import {activeDeviceTasks,installLanLayer3,isLanLayer3Path} from './andhara-lan-layer3.mjs';\n"+safety;
}
if(!safety.includes('activeDeviceTasks(tasks,id,now())')||!safety.includes('installLanLayer3(app,authenticateToken')||safety.includes('Ada Task di luar pembacaan aman; audit dahulu.'))throw Error('Pemeriksaan versi gagal.');
save('zak-v53-safety.mjs',safety);
save(asset,patchLanBundle(load(asset)));
const html=load('public/index.html'),match=html.match(/src="\/assets\/index-BIwpXSQ6\.js(?:\?[^"]*)?"/g);
if(match?.length!==1)throw Error('Index panel tidak dikenali.');
save('public/index.html',html.replace(match[0],'src="/assets/index-BIwpXSQ6.js?v=5.7-rc12-lan-layer3"'));
for(const p of ['andhara-lan-layer3.mjs','lan-ui-bridge.mjs']){
 const content=fs.readFileSync(path.join(base,'..',p),'utf8'),target=path.join(app,p);
 if(fs.existsSync(target)&&load(p)!==content)throw Error('File RC12 lokal berbeda; periksa versi: '+p);
 save(p,content);
}
console.log('Source valid, cache-buster RC12, kontrol LAN dan Summon per ONT siap.');
