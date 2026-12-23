import test from 'node:test';
import assert from 'node:assert/strict';
import {cachedMetrics,cachedXsfgRx,chooseGroup,XSFG_RX_PATH} from '../zak-v542-monitor.mjs';
import {getRxPowerDistribution} from '../dashboard-rxpower.js';
import {readFileSync} from 'node:fs';

const old='2026-01-01T00:00:00Z',fresh='2026-01-01T00:01:00Z';
const leaf=(value,time=old)=>({_value:value,_timestamp:time});
function fixture({rx=-14,rawTime=old,vp='N/A',vpTime=fresh,oui='001141',model='XSF609',optic='X_CT-COM_GponInterfaceConfig',temp=0,tx=500}={}){
 return {_id:oui+'-'+model+'-LAB',_deviceId:{_ProductClass:model},
  VirtualParameters:{RXPower:leaf(vp,vpTime),gettemp:leaf(temp,vpTime)},
  InternetGatewayDevice:{WANDevice:{1:{[optic]:{RXPower:leaf(rx,rawTime),TXPower:leaf(tx,rawTime),TransceiverTemperature:leaf(temp,rawTime)}}}}};
}
test('XSF609 native negative dBm bypasses newer N/A VP; no unverified TX/temperature',()=>{
 const d=fixture(),m=cachedMetrics(d,{rx:'N/A',temperature:'0'});
 assert.equal(m.rx,'-14');assert.equal(m.tx,null);assert.equal(m.temperature,null);
 assert.equal(m.estimated,false);assert.equal(m.opticalSource,XSFG_RX_PATH.replace(/RXPower$/,''));
});
test('XSF609 rejects invalid optical values, including positive scaled values and sentinel zero',()=>{
 for(const rx of [0,'0',500,'N/A',null,'',-999,-51,true,Infinity]){
  assert.equal(cachedMetrics(fixture({rx}),{rx:'N/A'}).rx,null,String(rx));
 }
});
test('XSF609 accepts signed numeric strings and falls back to valid newer VP',()=>{
 assert.equal(cachedMetrics(fixture({rx:'-14.25',rawTime:fresh}),{rx:'-20'}).rx,'-14.25');
 assert.equal(cachedMetrics(fixture({vp:'-20'}),{rx:'-20'}).rx,'-20');
 assert.equal(cachedMetrics(fixture({rx:null}),{rx:'-18'}).rx,'-18');
 const d=fixture();d.VirtualParameters.CustomRX=leaf('-23',fresh);
 assert.equal(cachedMetrics(d,{rx:'-23',rxPath:'VirtualParameters.CustomRX'}).rx,'-23');
});
test('XSF609 is cache-only and exact OUI/model scoped',()=>{
 const d=fixture();assert.equal(chooseGroup(d,Date.now()),null);
 for(const other of [fixture({oui:'FFFFFF'}),fixture({model:'XSF608'})]){
  assert.equal(cachedMetrics(other,{rx:'N/A'}).rx,'N/A');
  assert.equal(cachedXsfgRx(other,'-20'),'-20');
 }
});
test('GM219 positive CT-COM scaling and Huawei direct raw mapping remain unchanged',()=>{
 const gm=fixture({oui:'1C25E1',model:'GM219',rx:100,rawTime:fresh,temp:6400,tx:100, vpTime:old});
 const m=cachedMetrics(gm);assert.equal(m.rx,'-20');assert.equal(m.temperature,'25');assert.equal(m.estimated,true);
 const hw=fixture({oui:'00259E',model:'HG8145V5',optic:'X_GponInterafceConfig',rawTime:fresh,rx:-19,tx:2,temp:45});
 assert.equal(cachedMetrics(hw).rx,'-19');assert.equal(cachedMetrics(hw).temperature,'45');
});
test('dashboard uses the same mapping and preserves other vendor VP values',()=>{
 const d=fixture();
 const result=getRxPowerDistribution([{rxpower:cachedXsfgRx(d,'N/A')},{rxpower:cachedXsfgRx(fixture({rx:0}),'N/A')},{rxpower:cachedXsfgRx(fixture({oui:'FFFFFF'}),'-26')}]);
 assert.deepEqual(result.series,[1,0,1,1]);
 const source=readFileSync(new URL('../dashboard.js',import.meta.url),'utf8');
 assert.equal((source.match(/\$\{XSFG_RX_PATH\}/g)||[]).length,2);
 assert.equal((source.match(/cachedXsfgRx\(device,rxpower,vpRxPower\)/g)||[]).length,2);
});
