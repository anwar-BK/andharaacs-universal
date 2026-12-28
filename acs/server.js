import {installUpdateManager} from './update-manager.mjs';
import { installNotificationRead } from './notification-read.mjs';
import { mountPingUi } from './ping-ui-bridge.mjs';
import { installOntPing } from './ont-ping.mjs';
import {portalRoute,portalKeyFingerprint,portalKeyMatches,settingVisible} from './access-policy.mjs';
import {parsePanelAccess,panelAccessGuard} from './panel-access.mjs';
import {createPresetReview,installPresetReview} from './preset-review.mjs';
import {licenseGate} from './license.mjs';
import {createCenterLicense} from './center-license.mjs';
import {ensurePanelSchema} from './panel-schema.mjs';
import {configureEngine,engine,normalizeNbi,probeNbi,cwmpReachable,bindEngine} from './universal-engine.mjs';
import {loadEngineSettings,configEnv,createEngineSettings,installEngineSettings} from './engine-settings.mjs';
import express from 'express';
import {cachedWan} from './zak-v54-wan.mjs';
import { installSafety } from './zak-v53-safety.mjs';
import cors from 'cors';
import sqlite3 from 'sqlite3';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';
import getdeviceRouter from './getdevice.js';
import virtualparameterRouter from './virtualparameter.js';
import summonDeviceRouter from './summon-device.js';
import summonDetailDeviceRouter from './summon-detaildevice.js';
import { getDetailDevice } from './getdetaildevice.js';
import vendorManagementRouter from './vendor-management.js';
import dashboardRouter from './dashboard.js';
import deleteDeviceRouter from './delete-device.js';
import wifiSecurityConfigRouter from './wifi-security-config.js';
import ssidConfigRouter from './ssid-config.js';
import wanConfigRouter from './wan-config.js';
import credentialConfigRouter from './credential-config.js';
import rebootDeviceRouter from './reboot-device.js';
import securityConfigRouter from './security-config.js';
import mapSettingsRouter from './map-settings.js';
import mappingDataRouter from './mapping-data.js';
import checkWanRouter from './check-wan.js';
import checkGponEponRouter from './check-gponepon.js';
import addWanPPPRouter from './addwanppp.js';
import addWanBridgeRouter from './addwanbridge.js';
import deleteWanRouter from './delete-wan.js';
import tagManagementRouter from './tag-management.js';
import deleteFaultRouter from './delete-fault.js';
import publicRouter from './public.js';
import portalRouter from './portal.js';
import TelegramBotServer from './bot/server-bot.js';
import dockerRouter from './docker.js';

// Initialize Telegram Bot instance
const telegramBot = new TelegramBotServer();


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config();
const engineSettingsPath = path.join(__dirname, 'engine-settings.json');
configureEngine(configEnv(loadEngineSettings(process.env,engineSettingsPath)));
const engineSettingsStore = createEngineSettings({active:engine(),file:engineSettingsPath});

const panelAccess = parsePanelAccess(process.env);
const app = express();
app.use(panelAccessGuard(panelAccess));
const licenseStore = createCenterLicense(__dirname,{centerUrl:process.env.ACS_LICENSE_CENTER_URL||null,allowLocalHttp:process.env.ACS_LICENSE_LAB_HTTP==='1'});
// Use environment variable PORT or default to 1945 for production
const PORT = process.env.PORT || 1997;

// JWT Configuration
const JWT_SECRET = process.env.JWT_SECRET;
const initialAdminHash = process.env.ACS_ADMIN_PASSWORD_HASH;
if (!JWT_SECRET || (!process.env.ACS_LAB_PASSWORD && !initialAdminHash)) throw new Error('Initial admin credentials required');
if(initialAdminHash && !/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/.test(initialAdminHash)) throw new Error('Invalid initial admin hash');
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h';
const REFRESH_TOKEN_EXPIRES_IN = process.env.REFRESH_TOKEN_EXPIRES_IN || '7d';

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));


// Serve static files in production (when public folder exists)
const publicPath = path.join(__dirname, 'public');
mountPingUi(app, publicPath);
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(publicPath));
}

// Database setup
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// Initialize database with tables
async function initializeDatabase() {
  await zakNameSQL(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  const users=await zakNameAll('SELECT id FROM users WHERE username=?',['admin']);
  if(!users.length){const hash=initialAdminHash||await bcrypt.hash(process.env.ACS_LAB_PASSWORD,12);await zakNameSQL('INSERT INTO users (username,password,role) VALUES (?,?,?)',['admin',hash,'admin']);}
  await zakNameSQL(`CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, value TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
  await zakNameSQL('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)',['appName','AndharaACS']);
  await zakNameSQL('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)',['rxPowerThresholds',JSON.stringify({excellent:-21,fair:-25})]);
}

// Generate JWT tokens
function generateTokens(user) {
  // Create access token (short-lived)
  const accessToken = jwt.sign(
    {
      userId: user.id,
      username: user.username,
      role: user.role
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  // Create refresh token (long-lived)
  const refreshToken = jwt.sign(
    {
      userId: user.id,
      tokenType: 'refresh'
    },
    JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRES_IN }
  );

  return { accessToken, refreshToken };
}

// Verify JWT token
function verifyToken(token) {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded;
  } catch (error) {
    console.error('Token verification error:', error.message);
    return null;
  }
}

// Auth middleware
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Authentication token required' });
  }

  // Verify JWT token
  jwt.verify(token, JWT_SECRET, async (err, user) => {
    if (err) {
      // Handle different JWT errors
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
          message: 'Token expired',
          code: 'token_expired'
        });
      }

      return res.status(403).json({
        message: 'Invalid token',
        code: 'invalid_token'
      });
    }

    // A refresh token is never an access token. Portal token compatibility remains separate.
    if (user?.tokenType) return res.status(403).json({message:'Invalid access token type'});
    if(user?.portal===true){
      if(!portalRoute(req.originalUrl))return res.status(403).json({message:'Token portal hanya untuk API portal.'});
      try{const rows=await zakNameAll('SELECT value FROM settings WHERE key=?',['portalApiKey']);if(!portalKeyMatches(user.keyFingerprint,rows[0]?.value))return res.status(401).json({message:'Token portal kedaluwarsa atau key berubah; validasi ulang.'});}
      catch{return res.status(503).json({message:'Validasi portal tidak tersedia.'});}
    }else if(!Number.isInteger(user?.userId)){return res.status(403).json({message:'Invalid user token'});}
    // Add user data to request
    req.user = user;
    next();
  });
}

const verifiedAdmin=async id=>(await zakNameAll('SELECT role FROM users WHERE id=?',[id]))[0]?.role==='admin';
installUpdateManager(app,authenticateToken,verifiedAdmin,__dirname);
app.use(licenseGate(licenseStore));
// ZAKANDHRA V5.3.1 - lock legacy task and CPE mutation routes before routers.
const presetReview=createPresetReview(__dirname,engine());
installPresetReview(app,authenticateToken,verifiedAdmin,presetReview);
const safety = installSafety(app, authenticateToken, {licenseActive:()=>licenseStore.status().active,
  adminCheck:verifiedAdmin,configuredNbi:async()=>(await zakNameAll('SELECT value FROM settings WHERE key=?',['genieAcsUrl']))[0]?.value,
  presetApproval:async(presets,provisions)=>presetReview.approved(presets,provisions),autoCrDir:__dirname,autoCrDefault:process.env.ACS_AUTO_CR==='true'});

installOntPing(app, authenticateToken, {getNbi:()=>engine().root, managementCidrs:()=>engine().ranges, extraLocal:()=>engine().cwmp?[new URL(engine().cwmp).hostname]:[], adminCheck:verifiedAdmin});

// Register public routes (no authentication required)
app.use('/api/public', publicRouter);

// Register check-wan endpoint
app.use('/api/check-wan', authenticateToken, checkWanRouter);

// Register check-gponepon endpoint (X_CT-COM auto-detect GPON/EPON)
app.use('/api/check-gponepon', authenticateToken, checkGponEponRouter);

// Register add-wan-ppp endpoint
app.use('/api/add-wan-ppp', authenticateToken, addWanPPPRouter);

// Register add-wan-bridge endpoint
app.use('/api/add-wan-bridge', authenticateToken, addWanBridgeRouter);

// Register delete-wan endpoint
app.use('/api/delete-wan', authenticateToken, deleteWanRouter);

// Register tag management endpoints
app.use('/api/devices', authenticateToken, tagManagementRouter);

// Register portal endpoints
app.use('/api/portal', authenticateToken, (req,res,next)=>{res.set('Cache-Control','no-store, private');next();}, portalRouter);
// Docker Hub helpers (public)
app.use('/api/docker', dockerRouter);

// Register delete-fault endpoint
app.use('/api/delete-faults', authenticateToken, deleteFaultRouter);

// Routes
// Register getdevice router
app.use('/api/getdevice', authenticateToken, getdeviceRouter);

// Register virtualparameter router
app.use('/api/virtualparameters', authenticateToken, virtualparameterRouter);

// Register summon-device router
app.use('/api/summon-device', authenticateToken, summonDeviceRouter);

// Register summon-detaildevice router
app.use('/api/summon-detaildevice', authenticateToken, summonDetailDeviceRouter);

// Register vendor-management router
app.use('/api/vendor-management', authenticateToken, vendorManagementRouter);

// Register dashboard router
app.use('/api/dashboard', authenticateToken, dashboardRouter);

// Register delete-device router
app.use('/api/delete-device', authenticateToken, deleteDeviceRouter);

// Register wifi-security-config router
app.use('/api/wifi-security-config', authenticateToken, wifiSecurityConfigRouter);

// Register ssid-config router
app.use('/api/ssid-config', authenticateToken, ssidConfigRouter);

// Register wan-config router
app.use('/api/wan-config', authenticateToken, wanConfigRouter);

// Register credential-config router
app.use('/api/credential-config', authenticateToken, credentialConfigRouter);

// Register reboot-device router
app.use('/api/reboot-device', authenticateToken, rebootDeviceRouter);

// Register security-config router
app.use('/api/security-config', authenticateToken, securityConfigRouter);

// Register map-settings router
app.use('/api/map-settings', authenticateToken, mapSettingsRouter);

// Register mapping-data router
app.use('/api/mapping-data', authenticateToken, mappingDataRouter);

// Get detail device route
app.get('/api/getdetaildevice/:deviceId', authenticateToken, zakNameAdmin, async (req, res) => {
  try {
    // Express auto-decodes URL params
    // Use decoded device ID directly (same approach as summon-device)
    const { deviceId } = req.params;

    if (!deviceId) {
      return res.status(400).json({ error: 'Device ID parameter is required' });
    }

    const deviceDetail = await getDetailDevice(deviceId);
    res.json(deviceDetail);
  } catch (error) {
    console.error('Error fetching device detail:', error);

    if (error.message === 'Device not found') {
      return res.status(404).json({
        error: 'Device not found',
        deviceId: req.params.deviceId,
        message: 'Device ID not found in GenieACS. Please verify the device ID is correct.'
      });
    }

    res.status(500).json({ error: 'Failed to fetch device details', detail: error.message });
  }
});

// ZAKANDHRA V4B: read only one device's cached WiFi configuration.
function zakWifiCached(item) {
  const val = o => o && typeof o === 'object' ? o._value : undefined;
  const entries = o => Object.entries(o || {}).filter(([k,v]) => /^\d+$/.test(k) && v && typeof v === 'object');
  const valid = p => typeof p === 'string' && ((p.length >= 8 && p.length <= 63) || /^[a-f0-9]{64}$/i.test(p)) && !/^[*•]+$/.test(p) && !/^(?:not available|unavailable|undefined|null|password not available)$/i.test(p);
  const disabled = o => [false,0,'0','false'].includes(val(o));
  const out = [];
  const add = (ssid, candidates) => {
    if (typeof ssid !== 'string' || !ssid.trim()) return;
    const password = candidates.find(valid);
    if (password && !out.some(x => x.ssid === ssid && x.password === password) && out.length < 32) out.push({ssid,password});
  };
  for (const [,lan] of entries(item?.InternetGatewayDevice?.LANDevice)) {
    for (const [,w] of entries(lan.WLANConfiguration)) {
      if (disabled(w.Enable)) continue;
      const keys=entries(w.PreSharedKey).flatMap(([,k])=>[val(k.KeyPassphrase),val(k.PreSharedKey)]);
      add(val(w.SSID),[val(w.KeyPassphrase),...keys,val(w.PreSharedKey)]);
    }
  }
  const wifi=item?.Device?.WiFi;
  for (const [,ap] of entries(wifi?.AccessPoint)) {
    if (disabled(ap.Enable)) continue;
    const ref=val(ap.SSIDReference);
    const m=typeof ref==='string' && /^Device\.WiFi\.SSID\.(\d+)\.?$/.exec(ref);
    if (!m) continue;
    const ssid=wifi?.SSID?.[m[1]];
    if (!ssid || disabled(ssid.Enable)) continue;
    add(val(ssid.SSID),[val(ap.Security?.KeyPassphrase),val(ap.Security?.PreSharedKey)]);
  }
  return out;
}
app.get('/api/zak-wifi-password/:deviceId', authenticateToken, async (req,res) => {
  res.set('Cache-Control','no-store, private, max-age=0');
  res.set('Pragma','no-cache');
  if (req.user?.role !== 'admin' || req.user?.tokenType || !Number.isInteger(req.user?.userId)) return res.status(403).json({error:'Admin required'});
  try {
    const user=await new Promise((resolve,reject)=>db.get('SELECT role FROM users WHERE id = ?',[req.user.userId],(err,row)=>err?reject(err):resolve(row)));
    if (user?.role !== 'admin') return res.status(403).json({error:'Admin required'});
    const id=req.params.deviceId;
    if (typeof id!=='string'||!id.length||id.length>512) return res.status(400).json({error:'Invalid device ID'});
    const url=new URL(engine().devices);
    url.searchParams.set('query',JSON.stringify({_id:id}));
    url.searchParams.set('projection','InternetGatewayDevice.LANDevice.1.WLANConfiguration,Device.WiFi.SSID,Device.WiFi.AccessPoint');
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok) return res.status(502).json({error:'ACS unavailable'});
    const devices=await response.json();
    if (!Array.isArray(devices)||devices.length!==1) return res.status(404).json({error:'Device unavailable'});
    return res.json({wifi:zakWifiCached(devices[0])});
  }catch{ return res.status(502).json({error:'Unable to read cached WiFi information'}); }
});

// ZAKANDHRA V4.3: local customer labels; never writes to CPE.
const zakNameSQL = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function(err) { err ? reject(err) : resolve(this.changes); }));
const zakNameAll = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
async function zakNameAdmin(req,res,next) {
  res.set('Cache-Control','no-store, private, max-age=0');
  if(req.user?.role !== 'admin' || req.user?.portal || req.user?.tokenType || !Number.isInteger(req.user?.userId)) return res.status(403).json({error:'Admin required'});
  try {
    const users = await zakNameAll('SELECT role FROM users WHERE id=?',[req.user.userId]);
    if(users[0]?.role !== 'admin') return res.status(403).json({error:'Admin required'});
    await zakNameSQL('CREATE TABLE IF NOT EXISTS zak_customer_names (device_id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    next();
  } catch { return res.status(503).json({error:'Customer names unavailable'}); }
}
app.get('/api/license/status', authenticateToken, zakNameAdmin, (req,res)=>res.json(licenseStore.status()));
app.post('/api/license/activate', authenticateToken, zakNameAdmin, (req,res)=>{
  if(!req.is('application/json')||typeof req.body?.token!=='string'||req.body.token.length>4096)return res.status(400).json({message:'Format lisensi tidak valid.'});
  try{return res.json(licenseStore.activate(req.body.token,req.body.installationId));}catch{return res.status(400).json({message:'Aktivasi gagal. Periksa tanda tangan, ID instalasi, masa berlaku dan kunci penerbit.'});}
});
// Admin-only license recovery/payment routes, including when panel license expired.
app.post('/api/license/pair',authenticateToken,zakNameAdmin,async(req,res)=>{
  if(!req.is('application/json'))return res.status(415).json({message:'JSON required'});
  try{return res.json(await licenseStore.pair(req.body?.installationId,req.body?.clientToken));}catch{return res.status(400).json({message:'Pairing gagal. Periksa ID, token, produk dan kunci pusat.'});}
});
app.post('/api/license/sync',authenticateToken,zakNameAdmin,async(req,res)=>res.json(await licenseStore.sync()));
for(const action of ['plans','options','list','create','refresh'])app.post('/api/license/payments/'+action,authenticateToken,zakNameAdmin,async(req,res)=>{
  if(!req.is('application/json'))return res.status(415).json({message:'JSON required'});
  try{return res.json(await licenseStore.payments(action,req.body??{}));}catch{return res.status(400).json({message:'Pembayaran belum dapat diproses. Periksa invoice dan konfigurasi pusat sebelum mencoba kembali.'});}
});
app.get('/api/zak-customer-names', authenticateToken, zakNameAdmin, async (req,res)=>{
  res.set('Cache-Control','no-store, private');
  try { return res.json({names:await zakNameAll('SELECT device_id,name FROM zak_customer_names ORDER BY device_id')}); }
  catch { return res.status(503).json({error:'Customer names unavailable'}); }
});
app.put('/api/zak-customer-names/:deviceId', authenticateToken, zakNameAdmin, async (req,res)=>{
  res.set('Cache-Control','no-store, private');
  if(!req.is('application/json')) return res.status(415).json({error:'JSON required'});
  const id=req.params.deviceId, raw=req.body?.name;
  if(typeof id!=='string'||!id.length||id.length>512||/[\x00-\x1f\x7f]/.test(id)||typeof raw!=='string'||raw.length>120||/[\x00-\x1f\x7f]/.test(raw)) return res.status(400).json({error:'Invalid name or device ID'});
  const name=raw.trim();
  try {
    const url=new URL(engine().devices);
    url.searchParams.set('query',JSON.stringify({_id:id}));url.searchParams.set('projection','_id');
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!response.ok) return res.status(502).json({error:'ACS unavailable'});
    const items=await response.json();
    if(!Array.isArray(items)||items.length!==1||items[0]._id!==id) return res.status(404).json({error:'Device unavailable'});
    if(name) await zakNameSQL('INSERT INTO zak_customer_names(device_id,name) VALUES(?,?) ON CONFLICT(device_id) DO UPDATE SET name=excluded.name,updated_at=CURRENT_TIMESTAMP',[id,name]);
    else await zakNameSQL('DELETE FROM zak_customer_names WHERE device_id=?',[id]);
    return res.json({device_id:id,name});
  } catch { return res.status(503).json({error:'Unable to save name'}); }
});

// ZAKANDHRA NOC V5: read-only monitoring, no CWMP tasks or CPE writes.
const zakNocValue=(d,p)=>p.split('.').reduce((v,k)=>v?.[k],d)?._value??null;
const zakNocTime=v=>{if(v===null||v===undefined||v==='')return null;const n=new Date(v).getTime();return Number.isFinite(n)?n:null};
const zakNocNorm=v=>typeof v==='string'&&!/^(n\/a|unknown|null|undefined|-)$/i.test(v.trim())?v.trim():'';
function zakNocBuild(raw,nodes,edges,names,threshold,now,healthy,mappingOK){
 const namesBy=new Map(names.map(x=>[x.device_id,x.name]));
 const groups=new Map(nodes.filter(n=>n.type==='odp').map(n=>[n.node_id,{id:n.node_id,name:n.name,devices:[],unresolved:0,odc:null}]));
 const byId=new Map(nodes.map(n=>[n.node_id,n]));const parents=new Map();
 for(const e of edges){if(!byId.has(e.source)||!byId.has(e.target))continue;const p=parents.get(e.target)||new Set();p.add(e.source);parents.set(e.target,p)}
 function ancestors(id,type){const found=new Set(),seen=new Set([id]),q=[id];while(q.length){const k=q.pop();for(const p of parents.get(k)||[]){if(seen.has(p))continue;seen.add(p);const n=byId.get(p);if(n.type===type)found.add(p);else if(n.type!=='server')q.push(p)}}return [...found]}
 for(const g of groups.values()){const a=ancestors(g.id,'odc');if(a.length===1)g.odc={id:a[0],name:byId.get(a[0]).name}}
 const serials=new Map(),users=new Map();function add(m,k,v){if(k){const a=m.get(k)||[];a.push(v);m.set(k,a)}}
 const devs=raw.map(d=>{const cached=cachedWan(d,zakNocValue(d,'VirtualParameters.pppoeUsername'));const ip=cached.wan.filter(x=>x.verified&&x.ip).map(x=>x.ip).join(', ');
 const registered=zakNocTime(d._registered),last=zakNocTime(d._lastInform); const interval=Number(zakNocValue(d,'InternetGatewayDevice.ManagementServer.PeriodicInformInterval')||zakNocValue(d,'Device.ManagementServer.PeriodicInformInterval'));
 const grace=Math.max(threshold,Number.isFinite(interval)&&interval>0?interval*2000:0);
 const ssid=zakNocValue(d,'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID')||zakNocValue(d,'Device.WiFi.SSID.1.SSID')||'';
 const ppp=zakNocNorm(cached.ppp);const serial=zakNocNorm(d._deviceId?._SerialNumber);
 const row={id:d._id,name:namesBy.get(d._id)||'',serial,model:d._deviceId?._ProductClass||'—',ssid,ip,ppp,registered,last,grace,status:last===null||last>now+60000?'unknown':now-last<=grace?'online':'offline',odp:null,ambiguous:false};add(serials,serial.toUpperCase(),row);add(users,ppp,row);return row});
 const matches=new Map();
 for(const n of nodes.filter(n=>n.type==='ont')){const a=ancestors(n.node_id,'odp'); const sn=zakNocNorm(n.serialnumber).toUpperCase(),ppp=zakNocNorm(n.pppoe); const ss=sn?(serials.get(sn)||[]):[],us=ppp?(users.get(ppp)||[]):[];let candidates=sn?ss:us;
 if(sn&&ppp&&ss.length===1&&us.length&&!(us.length===1&&us[0]===ss[0]))candidates=[...new Set([...ss,...us])];
 if(a.length!==1||candidates.length!==1){for(const id of a)groups.get(id).unresolved++;for(const d of candidates)d.ambiguous=true;continue}
 const d=candidates[0];const m=matches.get(d.id)||[];m.push(a[0]);matches.set(d.id,m)}
 for(const d of devs){const m=matches.get(d.id)||[];if(m.length!==1||d.ambiguous){if(m.length){d.ambiguous=true;for(const id of new Set(m))groups.get(id).unresolved++}continue}const g=groups.get(m[0]);d.odp={id:g.id,name:g.name};g.devices.push(d)}
 const online=devs.filter(d=>d.status==='online').length;
 const ready=healthy&&online>0;
 for(const g of groups.values()){g.total=g.devices.length;g.online=g.devices.filter(d=>d.status==='online').length;g.offline=g.devices.filter(d=>d.status==='offline').length;g.unknown=g.total-g.online-g.offline;const last=g.devices.map(d=>d.last).filter(x=>x!==null);const spread=last.length?Math.max(...last)-Math.min(...last):Infinity;const grace=Math.max(threshold,...g.devices.map(d=>d.grace));
 g.status=!mappingOK||g.unresolved||g.unknown?'unknown':!g.total?'empty':!ready?'unknown':g.offline===0?'normal':g.online===0&&g.offline>=2&&spread<=grace?'suspect':g.online===0?'offline':'partial';
 g.last=Math.max(0,...last)||null;g.deviceIds=g.devices.map(d=>d.id);delete g.devices;}
 const odcs=new Map();for(const g of groups.values()){if(!g.odc)continue;const o=odcs.get(g.odc.id)||{...g.odc,total:0,suspect:0};if(g.total>0){o.total++;if(g.status==='suspect')o.suspect++}odcs.set(o.id,o)}
 return {now,threshold,ready,mappingOK,devices:devs,groups:[...groups.values()],odcs:[...odcs.values()].filter(o=>o.suspect>=2&&o.suspect===o.total),online};
}
let zakNocCache=null,zakNocPending=null;
async function zakNocSnapshot(){
 if(zakNocCache&&Date.now()-zakNocCache.now<15000)return zakNocCache;
 if(zakNocPending)return zakNocPending;
 zakNocPending=(async()=>{
 const settings=await zakNameAll("SELECT key,value FROM settings WHERE key='autoRefreshIntervals'");let threshold=600000;try{const v=Number(JSON.parse(settings[0]?.value||'{}').deviceOnlineThreshold);if(Number.isFinite(v)&&v>=60000&&v<=86400000)threshold=v}catch{}
 const url=new URL(engine().devices);url.searchParams.set('projection','_id,_registered,_lastInform,_deviceId._SerialNumber,_deviceId._ProductClass,VirtualParameters.pppoeUsername,VirtualParameters.ZakWanSummary,InternetGatewayDevice.WANDevice,InternetGatewayDevice.ManagementServer.PeriodicInformInterval,Device.ManagementServer.PeriodicInformInterval,InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID,Device.WiFi.SSID.1.SSID');
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('NBI unavailable');const raw=await response.json();if(!Array.isArray(raw))throw Error('Invalid data');
 const names=await zakNameAll('SELECT device_id,name FROM zak_customer_names');let nodes=[],edges=[],mappingOK=true;
 try{nodes=await zakNameAll('SELECT node_id,type,name,pppoe,serialnumber FROM mapping_nodes');edges=await zakNameAll('SELECT source,target FROM mapping_edges')}catch{mappingOK=false;nodes=[];edges=[]}
 let healthy=await cwmpReachable();
 healthy=healthy&&process.uptime()*1000>=threshold;
 return zakNocCache=zakNocBuild(raw,nodes,edges,names,threshold,Date.now(),healthy,mappingOK);
 })();try{return await zakNocPending}finally{zakNocPending=null}
}
installNotificationRead(app,authenticateToken,zakNameAdmin,{db,snapshot:zakNocSnapshot});

// Login route
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};

  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ message: 'Username and password are required' });
  }

  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err) {
      console.error('Database error during login', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!user) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    bcrypt.compare(password, user.password, (err, isMatch) => {
      if (err) {
        console.error('Password comparison error', err);
        return res.status(500).json({ message: 'Internal server error' });
      }

      if (!isMatch) {
        return res.status(401).json({ message: 'Invalid username or password' });
      }

      // Generate JWT tokens
      const { accessToken, refreshToken } = generateTokens(user);

      // Store refresh token in database (optional, implemented in future)

      res.json({
        user: {
          id: user.id,
          username: user.username,
          role: user.role,
          createdAt: user.created_at,
          updatedAt: user.updated_at
        },
        token: accessToken,
        refreshToken
      });
    });
  });
});

// Get current user
app.get('/api/auth/user', authenticateToken, (req, res) => {
  db.get('SELECT id, username, role, created_at, updated_at FROM users WHERE id = ?', [req.user.userId], (err, user) => {
    if (err) {
      console.error('Error getting user', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      id: user.id,
      username: user.username,
      role: user.role,
      createdAt: user.created_at,
      updatedAt: user.updated_at
    });
  });
});

// Logout endpoint
app.post('/api/auth/logout', authenticateToken, (req, res) => {
  res.json({ message: 'Logout successful' });
});

// Refresh token endpoint
app.post('/api/auth/refresh', (req, res) => {
  const { refreshToken } = req.body;

  if (!refreshToken) {
    return res.status(400).json({ message: 'Refresh token is required' });
  }

  try {
    // Verify the refresh token
    const decoded = jwt.verify(refreshToken, JWT_SECRET);

    // Check if token is a refresh token
    if (!decoded.tokenType || decoded.tokenType !== 'refresh') {
      return res.status(403).json({ message: 'Invalid token type' });
    }

    // Get user from database
    db.get('SELECT * FROM users WHERE id = ?', [decoded.userId], (err, user) => {
      if (err) {
        console.error('Database error during token refresh', err);
        return res.status(500).json({ message: 'Internal server error' });
      }

      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }

      // Generate new tokens
      const { accessToken, refreshToken: newRefreshToken } = generateTokens(user);

      // Return new tokens
      return res.json({
        token: accessToken,
        refreshToken: newRefreshToken
      });
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(403).json({ message: 'Refresh token expired' });
    }

    return res.status(403).json({ message: 'Invalid refresh token' });
  }
});

// Change password
// Change username endpoint
app.post('/api/auth/change-username', authenticateToken, (req, res) => {
  const { currentUsername, newUsername } = req.body;

  if (!currentUsername || !newUsername) {
    return res.status(400).json({ message: 'Current username and new username are required' });
  }

  db.get('SELECT * FROM users WHERE id = ?', [req.user.userId], (err, user) => {
    if (err) {
      console.error('Database error during username change', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Check if current username matches
    if (user.username !== currentUsername) {
      return res.status(401).json({ message: 'Current username is incorrect' });
    }

    // Check if new username already exists
    db.get('SELECT * FROM users WHERE username = ? AND id != ?', [newUsername, req.user.userId], (err, existingUser) => {
      if (err) {
        console.error('Database error checking existing username', err);
        return res.status(500).json({ message: 'Internal server error' });
      }

      if (existingUser) {
        return res.status(409).json({ message: 'Username already taken' });
      }

      db.run(
        'UPDATE users SET username = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [newUsername, req.user.userId],
        function (err) {
          if (err) {
            console.error('Error updating username', err);
            return res.status(500).json({ message: 'Internal server error' });
          }

          res.json({ message: 'Username updated successfully' });
        }
      );
    });
  });
});

app.post('/api/auth/change-password', authenticateToken, (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: 'Current password and new password are required' });
  }

  db.get('SELECT * FROM users WHERE id = ?', [req.user.userId], (err, user) => {
    if (err) {
      console.error('Database error during password change', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    bcrypt.compare(currentPassword, user.password, (err, isMatch) => {
      if (err) {
        console.error('Password comparison error', err);
        return res.status(500).json({ message: 'Internal server error' });
      }

      if (!isMatch) {
        return res.status(401).json({ message: 'Current password is incorrect' });
      }

      bcrypt.hash(newPassword, 12, (err, hash) => {
        if (err) {
          console.error('Error hashing password', err);
          return res.status(500).json({ message: 'Internal server error' });
        }

        db.run(
          'UPDATE users SET password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [hash, req.user.userId],
          function (err) {
            if (err) {
              console.error('Error updating password', err);
              return res.status(500).json({ message: 'Internal server error' });
            }

            res.json({ message: 'Password updated successfully' });
          }
        );
      });
    });
  });
});

// Settings endpoints
app.get('/api/settings', authenticateToken, async (req, res) => {
  res.set('Cache-Control','no-store, private');
  const admin=req.user?.role==='admin'&&await verifiedAdmin(req.user.userId).catch(()=>false);
  db.all('SELECT key, value FROM settings', [], (err, settings) => {
    if (err) {
      console.error('Error getting settings', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    // Convert to object format
    const settingsObj = settings.reduce((acc, setting) => {
      if(settingVisible(setting.key,admin))acc[setting.key] = setting.value;
      return acc;
    }, Object.create(null));

    // Add environment variables that should be exposed to frontend
    settingsObj.add_wan = process.env.add_wan || 'no';

    res.json(settingsObj);
  });
});

// Test GenieACS connection (must be before /:key route)
// RC2: only the pinned endpoint can be probed, by an authenticated administrator.
installEngineSettings(app,authenticateToken,zakNameAdmin,engineSettingsStore);
app.post('/api/settings/test-genieacs', authenticateToken, zakNameAdmin, async(req,res)=>{
 try{if(normalizeNbi(req.body?.url)!==engine().root)return res.status(409).json({success:false,message:'Engine lain memerlukan instalasi/database terpisah pada RC2.'});}
 catch{return res.status(400).json({success:false,message:'URL NBI tidak valid.'});}
 try{const p=await probeNbi();return res.json({...p,deviceCount:p.deviceSample,message:'Koneksi NBI berhasil (sampel maksimal 1 ONT).'});}
 catch{return res.status(502).json({success:false,message:'NBI tidak tersedia atau format respons tidak valid.'});}
});

app.get('/api/settings/:key', authenticateToken, async (req, res) => {
  res.set('Cache-Control','no-store, private');
  const { key } = req.params;
  const admin=req.user?.role==='admin'&&await verifiedAdmin(req.user.userId).catch(()=>false);
  if(!settingVisible(key,admin))return res.status(403).json({message:'Admin required'});

  db.get('SELECT value FROM settings WHERE key = ?', [key], (err, setting) => {
    if (err) {
      console.error(`Error getting setting ${key}`, err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!setting) {
      return res.status(404).json({ message: 'Setting not found' });
    }

    res.json({ [key]: setting.value });
  });
});

app.put('/api/settings/:key', authenticateToken, zakNameAdmin, (req, res) => {
  const { key } = req.params;
  const { value } = req.body;
  if(key==='genieAcsUrl'){
    try{if(normalizeNbi(value)===engine().root)return res.json({[key]:engine().devices});}catch{}
    return res.status(409).json({message:'URL engine dikunci pada RC2. Jangan campur database antar engine.'});
  }

  if (!value) {
    return res.status(400).json({ message: 'Value is required' });
  }

  db.get('SELECT * FROM settings WHERE key = ?', [key], (err, setting) => {
    if (err) {
      console.error(`Error checking setting ${key}`, err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!setting) {
      // Insert new setting
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?)',
        [key, value],
        function (err) {
          if (err) {
            console.error(`Error creating setting ${key}`, err);
            return res.status(500).json({ message: 'Internal server error' });
          }

          res.json({ [key]: value });
        }
      );
    } else {
      // Update existing setting
      db.run(
        'UPDATE settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = ?',
        [value, key],
        function (err) {
          if (err) {
            console.error(`Error updating setting ${key}`, err);
            return res.status(500).json({ message: 'Internal server error' });
          }

          res.json({ [key]: value });
        }
      );
    }
  });
});

// Validate Portal API Key
app.post('/api/auth/validate-api-key', (req, res) => {
  const { apiKey } = req.body;

  const keyFingerprint=portalKeyFingerprint(apiKey);
  if (!keyFingerprint) {
    return res.status(400).json({ message: 'API key is required' });
  }

  // Check API key against stored portalApiKey
  db.get('SELECT value FROM settings WHERE key = ?', ['portalApiKey'], (err, row) => {
    if (err) {
      console.error('Database error during API key validation', err);
      return res.status(500).json({ message: 'Internal server error' });
    }

    if (!row || row.value !== apiKey) {
      return res.status(401).json({ message: 'Invalid API key' });
    }

    // Generate JWT token for portal
    const token = jwt.sign(
      {
        portal: true,
        keyFingerprint
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      token: token,
      message: 'API key validated successfully'
    });
  });
});

// Telegram Bot API endpoints

// Get bot settings
app.get('/api/telegram-bot/settings', authenticateToken, zakNameAdmin, (req, res) => {
  db.all('SELECT key, value FROM settings WHERE key IN (?, ?, ?)',
    ['telegramBotToken', 'telegramChatIds', 'telegramBotEnabled'],
    (err, rows) => {
      if (err) {
        console.error('Error getting telegram bot settings', err);
        return res.status(500).json({ message: 'Internal server error' });
      }

      const settings = {
        botToken: '',
        chatIds: '',
        enabled: false
      };

      rows.forEach(row => {
        if (row.key === 'telegramBotToken') settings.botToken = row.value;
        else if (row.key === 'telegramChatIds') settings.chatIds = row.value;
        else if (row.key === 'telegramBotEnabled') settings.enabled = row.value === 'true';
      });

      res.json(settings);
    }
  );
});

// Get bot status
app.get('/api/telegram-bot/status', authenticateToken, (req, res) => {
  const isRunning = telegramBot.bot !== null;
  res.json({
    isRunning: isRunning,
    hasBot: !!telegramBot.botToken
  });
});

// Test bot token
app.post('/api/telegram-bot/test', authenticateToken, async (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ success: false, message: 'Token is required' });
  }

  try {
    // Import dynamically to avoid require issues if package not installed
    const TelegramBot = (await import('node-telegram-bot-api')).default;
    const testBot = new TelegramBot(token, { polling: false });
    const botInfo = await testBot.getMe();

    res.json({
      success: true,
      message: 'Bot connected successfully',
      botInfo: {
        id: botInfo.id,
        username: botInfo.username,
        first_name: botInfo.first_name
      }
    });
  } catch (error) {
    console.error('Error testing bot token:', error);
    res.status(400).json({
      success: false,
      message: error.message || 'Invalid bot token or connection failed'
    });
  }
});

// Save bot settings
app.post('/api/telegram-bot/save-settings', authenticateToken, async (req, res) => {
  const { botToken, chatIds, enabled } = req.body;

  try {
    // Get current settings before saving
    const currentSettings = await new Promise((resolve, reject) => {
      db.all(
        'SELECT key, value FROM settings WHERE key IN (?, ?, ?)',
        ['telegramBotToken', 'telegramChatIds', 'telegramBotEnabled'],
        (err, rows) => {
          if (err) reject(err);
          else {
            const settings = { enabled: false };
            rows.forEach(row => {
              if (row.key === 'telegramBotToken') settings.botToken = row.value;
              else if (row.key === 'telegramChatIds') settings.chatIds = row.value;
              else if (row.key === 'telegramBotEnabled') settings.enabled = row.value === 'true';
            });
            resolve(settings);
          }
        }
      );
    });

    // Save settings to database
    const savePromises = [];

    if (botToken !== undefined) {
      savePromises.push(new Promise((resolve, reject) => {
        db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
          ['telegramBotToken', botToken], (err) => err ? reject(err) : resolve());
      }));
    }

    if (chatIds !== undefined) {
      savePromises.push(new Promise((resolve, reject) => {
        db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
          ['telegramChatIds', chatIds], (err) => err ? reject(err) : resolve());
      }));
    }

    if (enabled !== undefined) {
      savePromises.push(new Promise((resolve, reject) => {
        db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
          ['telegramBotEnabled', enabled ? 'true' : 'false'], (err) => err ? reject(err) : resolve());
      }));
    }

    await Promise.all(savePromises);

    // Determine if we need to restart or just update
    const tokenChanged = botToken !== undefined && botToken !== currentSettings.botToken;
    const enabledChanged = enabled !== undefined && enabled !== currentSettings.enabled;
    const chatIdsChanged = chatIds !== undefined && chatIds !== currentSettings.chatIds;

    if (enabledChanged && !enabled) {
      // Bot is being disabled
      await telegramBot.stop();
      res.json({ success: true, message: 'Settings saved and bot stopped' });
    } else if (enabledChanged && enabled) {
      // Bot is being enabled (potentially after being disabled)
      console.log('🔄 Re-enabling bot after disable, waiting for cleanup...');
      await new Promise(resolve => setTimeout(resolve, 5000)); // 5 second wait
      const success = await telegramBot.initialize();
      res.json({ success: true, message: success ? 'Settings saved and bot started' : 'Settings saved but bot failed to start' });
    } else if (tokenChanged) {
      // Token changed, need full restart
      const success = await telegramBot.initialize();
      res.json({ success: true, message: success ? 'Settings saved and bot restarted' : 'Settings saved but bot failed to restart' });
    } else if (chatIdsChanged && telegramBot.bot && currentSettings.enabled) {
      // Only chat IDs changed and bot is running, update without restart
      telegramBot.chatIds = chatIds ? chatIds.split(',').map(id => id.trim()) : [];
      console.log(`📝 Updated chat IDs to ${telegramBot.chatIds.length} ID(s) without restarting bot`);
      res.json({ success: true, message: 'Settings saved and chat IDs updated' });
    } else {
      // No changes that affect bot operation
      res.json({ success: true, message: 'Settings saved' });
    }
  } catch (error) {
    console.error('Error saving telegram bot settings:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

// Restart bot manually
app.post('/api/telegram-bot/restart', authenticateToken, async (req, res) => {
  try {
    console.log('🔄 Restarting Telegram bot...');

    // First ensure any existing bot is stopped
    await telegramBot.stop();

    // Wait additional time before restart
    await new Promise(resolve => setTimeout(resolve, 5000));

    const success = await telegramBot.initialize();

    if (success) {
      console.log('✅ Bot restarted successfully');
      res.json({ success: true, message: 'Bot restarted successfully' });
    } else {
      console.log('❌ Bot restart failed');
      res.status(500).json({ success: false, message: 'Failed to restart bot. Check logs.' });
    }
  } catch (error) {
    console.error('❌ Bot restart error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Serve frontend in production - catch all routes for SPA
if (process.env.NODE_ENV === 'production') {
  app.use((req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
  });
}


// Start server

await bindEngine({all:zakNameAll,run:zakNameSQL});
await initializeDatabase();
await ensurePanelSchema({all:zakNameAll,run:zakNameSQL});
app.listen(PORT, panelAccess.host, async () => {
  console.log(`======================================`);
  console.log(`Server running on ${panelAccess.host}:${PORT}; panel access ${panelAccess.mode}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  if (process.env.NODE_ENV === 'production') {
    console.log(`Frontend: http://localhost:${PORT}`);
    console.log(`API: http://localhost:${PORT}/api`);
  }
  console.log(`======================================`);

  // V5.3.1: bot disabled to prevent background task creation.
  console.log('ZAKANDHRA V5.3.1: Telegram ACS bot locked');
  licenseStore.startSync();
  void safety.autoCr?.tick();
});
