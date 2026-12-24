import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {installNotificationRead,todayEvents,eventKey,dayStart} from '../notification-read.mjs';
import {patchNotificationBundle} from '../notification-ui-bridge.mjs';
const now=Date.now(),day=dayStart(now);
const a={id:'test-ont-a',model:'HG8145V5',registered:day},b={id:'test-ont-b',model:'F609',registered:day};
const fakeApp=()=>{const routes=new Map();return {routes,get(p,...h){routes.set('GET '+p,h)},post(p,...h){routes.set('POST '+p,h)}}};
const pass=(q,s,next)=>next();
function setup(sql,snap){
 const db={run(q,args,cb){try{sql.prepare(q).run(...args);cb(null)}catch(e){cb(e)}},all(q,args,cb){try{cb(null,sql.prepare(q).all(...args))}catch(e){cb(e)}}};
 const app=fakeApp();
 installNotificationRead(app,pass,pass,{db,snapshot:async()=>snap});
 return async (method,userId,events,role='admin',tokenType)=>new Promise(resolve=>{
  let code=200;const req={user:{userId,role,tokenType},is:t=>t==='application/json',body:{events}},res={set(){return this},status(c){code=c;return this},json(data){resolve({code,data});return this}};
  const handlers=app.routes.get(method+(method==='GET'?' /api/zak-noc-v5':' /api/andhara-notifications/read'));
  let i=0;const next=()=>{handlers[i++](req,res,next)};next();
 });
}
test('WIB boundary, exclusions and deduplication',()=>{
 const old={...a,registered:day-1}, discovery={...b,id:'discovery',model:'DiscoveryService'}, future={...b,id:'future',registered:now+1};
 assert.deepEqual(todayEvents({now,devices:[old,a,a,b,discovery,future]}),[a,b]);
 assert.equal(dayStart(Date.parse('2026-12-24T16:59:59Z')),Date.parse('2026-12-23T17:00:00Z'));
 assert.equal(dayStart(Date.parse('2026-12-24T17:00:00Z')),Date.parse('2026-12-24T17:00:00Z'));
});
test('persistent per-admin receipts; daily stats and history intact; future new ONT unread',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'andhara-read-')),file=path.join(dir,'state.db');let sql=new DatabaseSync(file);
 const snap={now,devices:[a,b],online:2};try{
 let call=setup(sql,snap);
 assert.deepEqual((await call('GET',1)).data.notificationRead.keys,[]);
 assert.deepEqual((await call('POST',1,[a,a])).data.keys,[eventKey(a)]);
 assert.deepEqual((await call('GET',2)).data.notificationRead.keys,[]);
 sql.close();sql=new DatabaseSync(file);call=setup(sql,snap);
 const {data}=await call('GET',1);
 assert.deepEqual(data.devices,[a,b]);assert.equal(data.online,2);assert.deepEqual(data.notificationRead.keys,[eventKey(a)]);
 assert.deepEqual((await call('POST',1,[b])).data.keys.sort(),[eventKey(a),eventKey(b)].sort());
 }finally{sql.close();rmSync(dir,{recursive:true,force:true})}
});
test('invalid event, stale registration and non-admin cannot write',async()=>{
 const sql=new DatabaseSync(':memory:');try{
 const call=setup(sql,{now,devices:[a,b]});
 assert.equal((await call('POST',1,[{...a,id:'unknown'}])).code,409);
 assert.equal((await call('POST',1,[{...a,registered:day-1}])).code,409);
 assert.equal((await call('POST',1,[])).code,400);
 assert.equal((await call('POST',1,[a],'user')).code,403);
 assert.equal((await call('POST',1,[a],'admin','portal')).code,403);
 assert.deepEqual((await call('GET',1)).data.notificationRead.keys,[]);
 }finally{sql.close()}
});
test('read storage failure preserves dashboard, write fails closed',async()=>{
 const sql=new DatabaseSync(':memory:');const call=setup(sql,{now,devices:[a]});sql.close();
 assert.equal((await call('GET',1)).data.notificationRead,null);
 assert.equal((await call('POST',1,[a])).code,503);
});
test('compiled bundle separates unread badge from daily history and retains ping',()=>{
 const paths=process.env.ANDHARA_NOTIFICATION_FIXTURES?.split(path.delimiter)||[new URL('../public/assets/index-BIwpXSQ6.js',import.meta.url)];
 for(const fixture of paths){
 const original=readFileSync(fixture,'utf8'), patched=patchNotificationBundle(original);
 execFileSync(process.execPath,['--input-type=module','--check'],{input:patched});
 assert.match(patched,/\+andharaUnread\.length;async function andharaMarkRead/);
 assert.match(patched,/children:\(r\|\|andhara569Count>0/);
 assert.match(patched,/andhara569Count\+" ONT baru terdaftar hari ini"/);
 assert.match(patched,/if\(d&&document.visibilityState!=="hidden"&&andharaRead.ready/);
 assert.match(patched,/Tandai semua dibaca/);
 if(original.includes('data-andhara-ping-r1'))assert.match(patched,/data-andhara-ping-r1/);
 assert.throws(()=>patchNotificationBundle(patched));assert.throws(()=>patchNotificationBundle('unsupported'));
 }
});
