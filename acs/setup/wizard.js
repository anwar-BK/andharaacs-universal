'use strict';
const $=id=>document.getElementById(id),form=$('setup'),status=$('status');
function payload(save){const data={mode:new FormData(form).get('mode'),nbiUrl:$('nbi').value,cwmpUrl:$('cwmp').value};if(save){data.password=$('password').value;data.confirmPassword=$('confirm').value;}return data;}
function message(value,error=false){status.textContent=value;status.dataset.error=String(error);}
async function send(save){if(!$('nbi').checkValidity()||!$('cwmp').checkValidity()){$('connection').open=true;form.reportValidity();return;}if(!$('token').reportValidity())return;if(save&&!form.reportValidity())return;if(save&&$('password').value!==$('confirm').value){message('Konfirmasi password berbeda.',true);return;}$('save').disabled=true;let finished=false;message('Memeriksa koneksi…');try{const response=await fetch('/api/setup/'+(save?'complete':'test'),{method:'POST',headers:{'Content-Type':'application/json','X-Setup-Token':$('token').value},body:JSON.stringify(payload(save))});const result=await response.json();if(!response.ok)throw Error(result.message);message(result.message);if(save){finished=true;const adminPassword=$('password').value;form.reset();for(const el of form.elements)el.disabled=true;$('login').hidden=false;waitForPanel(adminPassword);}}catch(e){message(e.message||'Setup gagal.',true);}finally{if(!finished)$('save').disabled=licenseRequired&&!licenseActive;}}
const licenseRequired=!$('licenseSetup').hidden;let licenseActive=false,licenseBusy=false,licensePolling=false;
async function licenseRequest(start=false,manual=true){
 if(!licenseRequired||licenseBusy||licenseActive)return;
 if(!$('token').value){if(manual)$('token').reportValidity();return;}
 licenseBusy=true;$('licenseStart').disabled=true;$('licenseCheck').disabled=true;
 try{const r=await fetch('/api/setup/license/'+(start?'start':'status'),{method:'POST',headers:{'Content-Type':'application/json','X-Setup-Token':$('token').value},body:'{}',signal:AbortSignal.timeout(25000)});const v=await r.json();if(!r.ok)throw Error(v.message||'Aktivasi belum berhasil.');if(v.portalUrl){$('licenseLink').href=v.portalUrl;$('licenseLink').hidden=false;licensePolling=true;}
 if(v.active===true){licenseActive=true;licensePolling=false;$('licenseStatus').textContent='Lisensi aktif · '+v.plan+(v.expiresAt?' · sampai '+new Date(v.expiresAt).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}):'');$('licenseLink').hidden=true;$('licenseStart').disabled=true;$('licenseCheck').disabled=true;$('save').disabled=false;}
 else{$('licenseStatus').textContent=({new:'Klik Mulai aktivasi.',waiting:'Buka License Center dan hubungkan akun.',claimed:'Akun terhubung. Pilih trial 30 hari atau selesaikan pembayaran QRIS.',expired:'Tautan kedaluwarsa. Klik Mulai aktivasi lagi.'})[v.state]||'Menunggu aktivasi.';if(v.state==='expired'){licensePolling=false;$('licenseLink').hidden=true;}}
 }catch(e){if(manual)$('licenseStatus').textContent=e.message||'Gagal memeriksa lisensi.';}finally{licenseBusy=false;if(!licenseActive){$('licenseStart').disabled=false;$('licenseCheck').disabled=false;}}
}
$('licenseStart').onclick=()=>licenseRequest(true);
$('licenseCheck').onclick=()=>licenseRequest(false);
if(licenseRequired){$('token').addEventListener('change',()=>{licenseRequest(false,false)});setInterval(()=>{if(licensePolling)licenseRequest(false,false)},8000);}
form.noValidate=true;form.addEventListener('submit',e=>{e.preventDefault();send(true);});
form.addEventListener('change',e=>{if(e.target.name==='mode'){const local=e.target.value==='existing-local';$('engine-summary').textContent=local?'Sumber: GenieACS lokal.':'Sumber: GenieACS eksternal. Masukkan alamat NBI.';$('nbi').value=local?'http://127.0.0.1:7557':'';$('cwmp').value='';message('');}});

async function waitForPanel(adminPassword){
 for(let i=0;i<45;i++){
  await new Promise(resolve=>setTimeout(resolve,1000));
  try{const r=await fetch('/',{cache:'no-store',signal:AbortSignal.timeout(2500)});if(r.ok&&(await r.text()).includes('AndharaACS | Aurora Teal')){
   // Same browser, just-created administrator; no password saved to storage.
   try{const login=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'admin',password:adminPassword}),cache:'no-store',signal:AbortSignal.timeout(8000)});if(login.ok){const auth=await login.json();if(typeof auth.token==='string'&&typeof auth.refreshToken==='string'){sessionStorage.setItem('auth_token',auth.token);sessionStorage.setItem('refresh_token',auth.refreshToken);}}}catch{}
   adminPassword='';location.replace('/');return;
  }}catch{}
 }
 adminPassword='';message('Setup tersimpan. Jika panel belum terbuka, gunakan tautan Buka panel.');
}
