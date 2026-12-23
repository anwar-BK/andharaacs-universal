import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {configureEngine,parseEngine,bindEngine,probeNbi} from '../universal-engine.mjs';
import {ensurePanelSchema} from '../panel-schema.mjs';
import {queueSnapshot,makeManual} from '../zak-v53-safety.mjs';
test('RC5 integration: external origin over real HTTP, DB bootstrap, queue, no task mutation',async t=>{
 const hits=[];const http=createServer((q,r)=>{hits.push([q.method,q.url]);const path=new URL(q.url,'http://localhost').pathname;r.setHeader('Content-Type','application/json');if(q.method!=='GET'){r.statusCode=405;return r.end('{}');}if(path==='/devices')return r.end(JSON.stringify([{_id:'LAB-ONT-1'}]));if(path==='/tasks')return r.end('[]');r.statusCode=404;r.end('{}');});
 http.listen(0,'127.0.0.1');await once(http,'listening');t.after(()=>new Promise(r=>{http.close(r);http.closeAllConnections();}));
 const cfg=configureEngine({ACS_NBI_URL:'http://127.0.0.1:'+http.address().port,ACS_ENGINE_MODE:'external'});
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());const a={all:async(q,p=[])=>db.prepare(q).all(...p),run:async(q,p=[])=>db.prepare(q).run(...p)};
 await bindEngine(a,cfg);await ensurePanelSchema(a);assert.equal((await a.all('SELECT value FROM settings WHERE key=?',['genieAcsUrl']))[0].value,cfg.devices);assert.equal((await a.all('SELECT * FROM wifi_security_config')).length,0);
 assert.deepEqual(await probeNbi(cfg),{success:true,deviceSample:1});assert.equal((await queueSnapshot()).active,0);assert.equal((await makeManual()('LAB-ONT-1')).status,409);
 await assert.rejects(bindEngine(a,parseEngine({ACS_NBI_URL:'http://127.0.0.1:7557'})),/terikat/);assert.deepEqual(hits,[['GET','/devices?limit=1&projection=_id'],['GET','/tasks']]);
});
