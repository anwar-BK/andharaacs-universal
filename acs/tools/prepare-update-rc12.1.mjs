import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const [app,stage]=process.argv.slice(2),base=path.dirname(fileURLToPath(import.meta.url)),source=path.join(base,'..');
function load(root,p){const f=path.join(root,p);if(!fs.lstatSync(f).isFile()||fs.realpathSync(f)!==f)throw Error('Source tidak aman: '+p);return fs.readFileSync(f,'utf8')}
function save(p,s){const f=path.join(stage,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s)}
let server=load(app,'server.js');
if(server.includes('installUpdateManager'))throw Error('Update manager sudah ada; jangan jalankan ulang bootstrap.');
const admin="const verifiedAdmin=async id=>(await zakNameAll('SELECT role FROM users WHERE id=?',[id]))[0]?.role==='admin';",gate='app.use(licenseGate(licenseStore));';
if(server.split(admin).length!==2||server.split(gate).length!==2||!server.includes('function authenticateToken('))throw Error('Server RC11/RC12 tidak dikenali.');
server="import {installUpdateManager} from './update-manager.mjs';\n"+server.replace(admin,'').replace(gate,admin+'\ninstallUpdateManager(app,authenticateToken,verifiedAdmin,__dirname);\n'+gate);
save('server.js',server);
let html=load(stage,'public/index.html');if(html.split('</body>').length!==2)throw Error('Index tidak dikenali');
save('public/index.html',html.replace('</body>','  <script src="/update-link.js?v=rc12.1" defer></script>\n</body>').replace('v=5.7-rc12-lan-layer3','v=5.7-rc12.1-update'));
for(const p of ['update-manager.mjs','update-version.json','updater/protocol.mjs','public/update-link.js','public/update.html','public/update-ui.js','public/update.css']){
 if(fs.existsSync(path.join(app,p)))throw Error('File updater lokal sudah ada: '+p);
 save(p,load(source,p));
}
console.log('Update Manager RC12.1 siap disalin.');
