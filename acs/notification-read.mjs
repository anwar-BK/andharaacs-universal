// AndharaACS notification receipts. Never writes to GenieACS or the ONT.
const DAY=86400000, WIB=25200000, MAX=100;
export const dayStart=ms=>Math.floor((ms+WIB)/DAY)*DAY-WIB;
export const eventKey=row=>JSON.stringify([row.id,row.registered]);
const validId=id=>typeof id==='string'&&id.length>0&&id.length<=512&&!/[\x00-\x1f\x7f]/.test(id);
export function todayEvents(snap){
  const rows=new Map(), day=dayStart(snap.now);
  for(const r of snap.devices||[]){
    if(!r||!validId(r.id)||String(r.model||'').trim().toUpperCase()==='DISCOVERYSERVICE'||!Number.isSafeInteger(r.registered)||r.registered<day||r.registered>snap.now)continue;
    if(!rows.has(r.id)||rows.get(r.id).registered<r.registered)rows.set(r.id,r);
  }
  return [...rows.values()];
}
export function installNotificationRead(app,authenticate,admin,{db,snapshot}){
  const run=(sql,params=[])=>new Promise((resolve,reject)=>db.run(sql,params,e=>e?reject(e):resolve()));
  const all=(sql,params=[])=>new Promise((resolve,reject)=>db.all(sql,params,(e,rows)=>e?reject(e):resolve(rows)));
  let schema;
  const ensure=()=>schema||(schema=run('CREATE TABLE IF NOT EXISTS andhara_notification_reads (user_id INTEGER NOT NULL,device_id TEXT NOT NULL,registered INTEGER NOT NULL,read_at INTEGER NOT NULL,PRIMARY KEY(user_id,device_id,registered))').catch(e=>{schema=null;throw e}));
  const guard=(req,res,next)=>{
    res.set('Cache-Control','no-store, private, max-age=0');
    if(!Number.isSafeInteger(req.user?.userId)||req.user?.role!=='admin'||req.user?.tokenType||req.user?.portal)return res.status(403).json({error:'Admin required'});
    next();
  };
  async function receipts(userId,day){
    await ensure();
    const rows=await all('SELECT device_id,registered FROM andhara_notification_reads WHERE user_id=? AND registered>=? AND registered<?',[userId,day,day+DAY]);
    return {day,keys:rows.map(r=>eventKey({id:r.device_id,registered:r.registered}))};
  }
  app.get('/api/zak-noc-v5',authenticate,admin,guard,async(req,res)=>{
    let data;try{data=await snapshot()}catch{return res.status(503).json({error:'NOC data unavailable'})}
    let notificationRead=null;
    try{notificationRead=await receipts(req.user.userId,dayStart(data.now))}catch{}
    return res.json({...data,notificationRead});
  });
  app.post('/api/andhara-notifications/read',authenticate,admin,guard,async(req,res)=>{
    if(!req.is('application/json'))return res.status(415).json({error:'JSON required'});
    const events=req.body?.events;
    if(!Array.isArray(events)||events.length<1||events.length>MAX||events.some(e=>!e||!validId(e.id)||!Number.isSafeInteger(e.registered)))return res.status(400).json({error:'Invalid registration events'});
    try{
      const data=await snapshot(), day=dayStart(data.now), eligible=new Set(todayEvents(data).map(eventKey));
      if(day!==dayStart(Date.now()))return res.status(409).json({error:'Registration day changed; refresh'});
      // Fail closed: only actual current-day ONT events, never arbitrary IDs/timestamps.
      if(events.some(e=>!eligible.has(eventKey(e))))return res.status(409).json({error:'Registration changed; refresh'});
      const unique=[...new Map(events.map(e=>[eventKey(e),e])).values()], now=Date.now();
      await ensure();
      await run('INSERT OR IGNORE INTO andhara_notification_reads (user_id,device_id,registered,read_at) VALUES '+unique.map(()=>'(?,?,?,?)').join(','),unique.flatMap(e=>[req.user.userId,e.id,e.registered,now]));
      // Bounded retention; no device data or registration records are removed.
      try{await run('DELETE FROM andhara_notification_reads WHERE registered<?',[day-7*DAY])}catch{}
      return res.json(await receipts(req.user.userId,day));
    }catch{return res.status(503).json({error:'Could not save notification receipts'})}
  });
}
