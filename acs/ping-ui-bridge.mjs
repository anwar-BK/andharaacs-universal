import {patchLanBundle} from './lan-ui-bridge.mjs';
import { patchSystemBundle } from './system-ui-bridge.mjs';
import { patchNotificationBundle } from './notification-ui-bridge.mjs';
import fs from 'node:fs';
import path from 'node:path';
const ASSET='index-BIwpXSQ6.js';
const marker='data-andhara-ping-r1';
const anchors=[
  ['zakWanCols.ip&&zakMobileField(zakUiT("IP Address"),zakIPView(J)),','zakMobileField("Ping (ms)",s.jsx("andhara-ping",{"data-id":J._id})),'],
  ['zakWanCols.ip&&s.jsx("th",{scope:"col",className:"px-2 py-3 font-medium whitespace-nowrap text-gray-900 dark:text-white bg-gray-100 dark:bg-gray-800",children:zakUiT("IP Address")}),','s.jsx("th",{scope:"col",className:"px-2 py-3 font-medium whitespace-nowrap text-gray-900 dark:text-white bg-gray-100 dark:bg-gray-800",children:"Ping (ms)"}),'],
  ['zakWanCols.ip&&s.jsx("td",{className:"px-2 py-3.5 text-sm align-middle text-gray-900 dark:text-white",children:zakIPView(J)}),','s.jsx("td",{className:"px-2 py-3.5 text-sm align-middle",children:s.jsx("andhara-ping",{"data-id":J._id})}),'],
  ['s.jsx("h1",{className:"text-2xl font-bold text-gray-900 dark:text-white",children:zakUiT("Device Details")}),','s.jsx("andhara-ping",{"data-id":e,"data-detail":"1","data-andhara-ping-r1":"1"}),']
];
export function patchPingBundle(source) {
  if(source.includes(marker))throw Error('Bundle already patched');
  for(const [anchor,addition] of anchors){
    if(source.split(anchor).length!==2)throw Error('Unsupported panel bundle: '+anchor.slice(0,70));
    source=source.replace(anchor,anchor+addition);
  }
  return source;
}
export function mountPingUi(app,dir){
  try{
    let content=patchPingBundle(fs.readFileSync(path.join(dir,'assets',ASSET),'utf8'));
    try{content=patchNotificationBundle(content)}catch(err){console.warn('[andhara-notification] UI skipped:',err.message);}
    try{content=patchSystemBundle(content)}catch(err){console.warn('[andhara-system] UI skipped:',err.message);}
    try{content=patchLanBundle(content)}catch(err){console.warn('[andhara-lan] UI skipped:',err.message);}
    app.get('/assets/'+ASSET,(_req,res)=>res.type('application/javascript').set('Cache-Control','no-cache').send(content));
    return true;
  }catch(err){console.warn('[andhara-ping] UI skipped:',err.message);return false;}
}
