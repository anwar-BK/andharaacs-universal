// Keep customer portal authorization separate from panel/operator credentials.
import {createHash,timingSafeEqual} from 'node:crypto';
const validCode=x=>typeof x==='string'&&x.length>=1&&x.length<=128&&x.trim()===x&&!/[\x00-\x1f\x7f]/.test(x);
const validDevice=x=>typeof x==='string'&&/^[A-Za-z0-9_.%\-]{1,200}$/.test(x);
export const portalRoute=path=>typeof path==='string'&&/^\/api\/portal(?:\/|$|\?)/i.test(path);
export function portalKeyFingerprint(key){return typeof key==='string'&&key.length>0&&key.length<=4096?createHash('sha256').update(key).digest('hex'):null;}
export function portalKeyMatches(fingerprint,key){
 const actual=portalKeyFingerprint(key);
 return actual!==null&&typeof fingerprint==='string'&&/^[a-f0-9]{64}$/.test(fingerprint)&&timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(fingerprint,'hex'));
}
export function portalQuery(accesscode,deviceId){
 if(!validCode(accesscode)||(deviceId!==undefined&&!validDevice(deviceId)))return null;
 return {...(deviceId!==undefined?{_id:deviceId}:{}),_tags:'portal:'+accesscode};
}
export function portalMatch(rows,query){
 if(!query||!Array.isArray(rows)||rows.length!==1)return null;
 const d=rows[0];return d&&validDevice(d._id)&&(!query._id||d._id===query._id)&&Array.isArray(d._tags)&&d._tags.includes(query._tags)?d:null;
}
// Unknown settings are private by default; non-admins need only presentation/monitoring settings.
const readOnlySettings=new Set(['appName','rxPowerThresholds','autoRefreshIntervals','vpPppoeUsername','vpWanBridge','vpRxPower','vpTemperature','vpActiveDevices','add_wan']);
export const settingVisible=(key,admin)=>admin===true||readOnlySettings.has(key);
