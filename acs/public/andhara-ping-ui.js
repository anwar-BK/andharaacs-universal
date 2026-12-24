(()=>{
  if(customElements.get('andhara-ping'))return;
  const elements=new Set(), visible=new Set(), results=new Map();
  const statuses={pending:'Mengukur…',timeout:'Timeout',unreachable:'Tidak terjangkau',unavailable:'N/A',permission:'Izin ping',excluded:'Di luar scope','no-ip':'Belum ada IP',ambiguous:'IP ambigu','stale-inform':'Inform lama',unknown:'N/A',stale:'Data lama',error:'N/A'};
  const descriptions={timeout:'Tidak ada balasan ICMP; belum tentu ONT offline.',unreachable:'Server ACS tidak memiliki jalur ICMP yang berhasil.',excluded:'IP target di luar subnet pemantauan yang diizinkan.',ambiguous:'Beberapa IP TR-069 atau IP dipakai bersama ONT lain.',permission:'Proses panel tidak diizinkan menjalankan ICMP.',unavailable:'Ping server tidak tersedia.','no-ip':'Tidak ada IP TR-069 atau Connection Request IPv4 yang valid.','stale-inform':'Inform terakhir lebih dari 10 menit.',error:'API ping tidak tersedia.',stale:'Sampel ping sudah terlalu lama.'};
  let timer, busy=false, cursor=0, tokenSeen='';
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries) {if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);}
    wake();
  }):null;
  const isVisible=e=>observer?visible.has(e):e.getClientRects().length>0&&e.getBoundingClientRect().bottom>0&&e.getBoundingClientRect().top<innerHeight;
  function paint(el,row){
    const detail=el.hasAttribute('data-detail');
    let status=row?.status||'pending';
    const age=row?.checkedAt?Math.max(0,(row.ageMs||0)+performance.now()-(row.receivedAt||performance.now())):0;
    if(row?.checkedAt&&age>(detail?8000:15000))status='stale';
    el.dataset.state=status;
    const value=document.createElement('span');value.className='ap-value';
    if(status==='ok'&&Number.isFinite(row?.ms)){
      value.textContent=(row.lessThan?'<':'')+Number(row.ms.toFixed(2))+' ms';el.dataset.level=row.ms<10?'good':row.ms<50?'medium':'high';
    }else{value.textContent=statuses[status]||'N/A';delete el.dataset.level;}
    const target=row?.source==='tr069'?'IP TR-069 ONT':row?.source==='management'?'IP Connection Request ONT':'IP TR-069 ONT';
    const info='ICMP server ACS → '+target+(row?.ip?' · '+row.ip:'')+(row?.checkedAt?' · '+Math.floor(age/1000)+' dtk lalu':'')+(descriptions[status]?' · '+descriptions[status]:'');
    el.title=info;el.setAttribute('aria-label',value.textContent+'; '+info);
    if(detail){
      const label=document.createElement('span');label.className='ap-label';label.textContent='Ping ACS → TR-069';
      const meta=document.createElement('span');meta.className='ap-meta';meta.textContent=(row?.ip?target+' · '+row.ip:target)+(row?.checkedAt?' · '+Math.floor(age/1000)+' dtk lalu':'');
      el.replaceChildren(label,value,meta);
    }else el.replaceChildren(value);
  }
  function wake(delay=100){if(timer||busy||document.hidden||!elements.size)return;timer=setTimeout(()=>{timer=null;poll();},delay);}
  async function poll(){
    if(busy||document.hidden||!elements.size)return;
    const token=sessionStorage.getItem('auth_token')||'';
    if(token!==tokenSeen){results.clear();tokenSeen=token;}
    if(!token)return;
    const candidates=[...elements].filter(e=>isVisible(e)&&e.dataset.id);
    const detail=candidates.find(e=>e.hasAttribute('data-detail'))?.dataset.id||null;
    const all=[...new Set(candidates.map(e=>e.dataset.id))];
    if(!all.length)return wake(1000);
    const ids=detail?[detail]:Array.from({length:Math.min(24,all.length)},(_,i)=>all[(cursor+i)%all.length]);
    cursor=(cursor+ids.length)%all.length;
    for(const e of candidates)paint(e,results.get(e.dataset.id));
    busy=true;
    try{
      const response=await fetch('/api/andhara-ping/batch',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({ids,detail}),signal:AbortSignal.timeout(7000)});
      if(!response.ok)throw Error('HTTP '+response.status);
      const data=await response.json();
      if(!Array.isArray(data.rows))throw Error('Invalid response');
      if(token!==sessionStorage.getItem('auth_token'))return;
      for(const row of data.rows)if(ids.includes(row.id))results.set(row.id,{...row,receivedAt:performance.now()});
    }catch{for(const id of ids)results.set(id,{id,status:'error'});}
    finally{
      busy=false;
      const mounted=new Set([...elements].map(e=>e.dataset.id));
      for(const id of results.keys())if(!mounted.has(id))results.delete(id);
      for(const e of elements)if(isVisible(e))paint(e,results.get(e.dataset.id));
      wake(detail?1900:4800);
    }
  }
  class PingElement extends HTMLElement{
    static observedAttributes=['data-id','data-detail'];
    connectedCallback(){elements.add(this);observer?.observe(this);paint(this,results.get(this.dataset.id));wake();}
    disconnectedCallback(){elements.delete(this);visible.delete(this);observer?.unobserve(this);if(!elements.size){clearTimeout(timer);timer=null;results.clear();}}
    attributeChangedCallback(){if(this.isConnected){paint(this,results.get(this.dataset.id));wake();}}
  }
  customElements.define('andhara-ping',PingElement);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(timer);timer=null;}else wake();});
  window.addEventListener('scroll',()=>{if(!observer)wake();},{passive:true});
})();
