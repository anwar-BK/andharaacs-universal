#!/usr/bin/env bash
# RC12.1 LAB installer. Never modifies an existing GenieACS installation.
set -Eeuo pipefail
umask 077
SRC=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source "$SRC/installer/hardware-lib.sh"
source "$SRC/installer/native-stb.sh"
source "$SRC/installer/bootstrap-lib.sh"
source "$SRC/installer/ping-permission.sh"
APP=/opt/andharaacs-v57-lab
ENGINE=/opt/andharaacs-v57-lab-engine
SERVICE=andharaacs-v57-lab
ACCOUNT=andharaacs-v57-lab
PROJECT=andharaacs-v57-lab
UNIT=/etc/systemd/system/$SERVICE.service
MODE=auto; PORT=2997; BIND=127.0.0.1; PANEL_ACCESS=lan; PANEL_CIDRS=; PING_CIDRS=; PLAN=0; PROFILE=auto; LEGACY=0; PANEL_HEAP=0
usage(){ cat <<'HELP'
AndharaACS Universal RC12.1 — LAB ONLY
Usage: sudo bash install.sh [--mode auto|local|external|full] [--panel-port 2997] [--panel-access lan|loopback] [--panel-cidrs CIDR,CIDR] [--ping-cidrs CIDR,CIDR] [--cwmp-bind 127.0.0.1] [--plan]
  auto: read-only detect local NBI; otherwise suggest external in web wizard.
  local/external: install panel only; existing engine remains untouched.
  full: isolated engine (Standard 2 GB, STB ARM64 1 GB + swap).
  --profile auto|standard|stb  automatic by hardware or explicit Full profile
  --allow-legacy-stb  EOL MongoDB 4.4.18 only after explicit LAB acceptance
  --panel-access: default lan (all IPv4 interfaces; private client networks); loopback optional.
  --panel-cidrs: additional trusted IPv4 networks, e.g. 20.20.10.0/24.
  --ping-cidrs: optional explicit routed ONT TR-069 subnets; not panel login ACL.
  --cwmp-bind: local IPv4 address for NEW managed CWMP; default loopback.
  --plan: display proposed paths and mode without changing anything.
Requires Linux Debian/Ubuntu/Armbian, Node 22.13+ (22.x), npm, systemd.
Full also requires compatible hardware, Docker Engine + Compose v2; use isolated LAB.
HELP
}
die(){ echo "BATAL: $*" >&2; exit 1; }
while (($#)); do case "$1" in
 --profile) (($#>=2)) || die 'profil diperlukan'; PROFILE=$2; shift 2;;
 --allow-legacy-stb) LEGACY=1; shift;;
 --mode) (($#>=2)) || die 'mode diperlukan'; MODE=$2; shift 2;;
 --panel-port) (($#>=2)) || die 'port diperlukan'; PORT=$2; shift 2;;
 --panel-access) (($#>=2)) || die 'mode akses panel diperlukan'; PANEL_ACCESS=$2; shift 2;;
 --panel-cidrs) (($#>=2)) || die 'CIDR panel diperlukan'; PANEL_CIDRS=$2; [[ -n $PANEL_CIDRS ]] || die 'CIDR kosong'; shift 2;;
 --ping-cidrs) (($#>=2)) || die 'CIDR TR-069 diperlukan'; PING_CIDRS=$2; [[ -n $PING_CIDRS ]] || die 'CIDR TR-069 kosong'; shift 2;;
 --cwmp-bind) (($#>=2)) || die 'IP diperlukan'; BIND=$2; shift 2;;
 --plan) PLAN=1; shift;;
 -h|--help) usage; exit 0;;
 *) die "opsi tidak dikenal: $1";;
 esac; done
[[ $MODE =~ ^(auto|local|external|full)$ ]] || die 'mode tidak valid'
[[ $PROFILE =~ ^(auto|standard|stb)$ ]] || die 'profil tidak valid'
if [[ $MODE != full && ( $PROFILE != auto || $LEGACY == 1 ) ]]; then die 'profil hanya untuk Full'; fi
if [[ $PROFILE == standard && $LEGACY == 1 ]]; then die 'Standard tidak boleh memakai legacy'; fi
[[ $PORT =~ ^[1-9][0-9]{3,4}$ ]] && ((PORT>=1024 && PORT<=65535)) || die 'port panel harus 1024–65535'
is_ipv4 "$BIND" || die 'CWMP bind harus IPv4 lokal'
if [[ $MODE != full && $BIND != 127.0.0.1 ]]; then die '--cwmp-bind hanya untuk mode full'; fi
[[ $PANEL_ACCESS =~ ^(lan|loopback)$ ]] || die 'mode akses panel tidak valid'
[[ -z $PANEL_CIDRS || ($PANEL_ACCESS == lan && ${#PANEL_CIDRS} -le 1024 && $PANEL_CIDRS =~ ^[0-9./,]+$) ]] || die 'CIDR panel tidak valid'
if [[ $PANEL_ACCESS == lan ]]; then PANEL_HOST=0.0.0.0; else PANEL_HOST=127.0.0.1; fi
if [[ -n $PANEL_CIDRS ]]; then
 # Strict numeric validation before even the dry plan; no shell/systemd escapes.
 IFS=',' read -r -a CIDRS <<<"$PANEL_CIDRS"
 [[ $PANEL_CIDRS != ,* && $PANEL_CIDRS != *, && $PANEL_CIDRS != *,,* ]] || die 'CIDR panel tidak valid'
 for cidr in "${CIDRS[@]}"; do
  [[ $cidr =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})/(8|9|[12][0-9]|3[0-2])$ ]] || die 'CIDR panel harus IPv4 /8–/32'
  a=${BASH_REMATCH[1]}; b=${BASH_REMATCH[2]}; c=${BASH_REMATCH[3]}; d=${BASH_REMATCH[4]}; prefix=${BASH_REMATCH[5]}
  ((a<=255 && b<=255 && c<=255 && d<=255)) || die 'IP CIDR tidak valid'
  value=$((a*16777216+b*65536+c*256+d)); mask=$(( (0xffffffff << (32-prefix)) & 0xffffffff ))
  (( (value & mask) == value )) || die 'CIDR harus alamat network'
 done
fi
if [[ -n $PING_CIDRS ]]; then
 [[ ${#PING_CIDRS} -le 1024 && $PING_CIDRS =~ ^[0-9./,]+$ && $PING_CIDRS != ,* && $PING_CIDRS != *, && $PING_CIDRS != *,,* ]]||die 'Scope ping TR-069 tidak valid'
 IFS=',' read -r -a PCIDRS <<<"$PING_CIDRS"
 for cidr in "${PCIDRS[@]}";do
  [[ $cidr =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})/(8|9|[12][0-9]|3[0-2])$ ]]||die 'Scope ping harus IPv4 /8–/32'
  a=${BASH_REMATCH[1]};b=${BASH_REMATCH[2]};c=${BASH_REMATCH[3]};d=${BASH_REMATCH[4]};prefix=${BASH_REMATCH[5]}
  ((a>0 && a<224 && a!=127 && b<=255 && c<=255 && d<=255))||die 'Scope ping mengandung IP terlarang'
  value=$((a*16777216+b*65536+c*256+d));mask=$(((0xffffffff << (32-prefix)) & 0xffffffff))
  (((value & mask)==value))||die 'Scope ping harus alamat network'
 done
fi
if ((PLAN)); then printf 'LAB mode=%s panel=%s:%s akses=%s cwmp-bind=%s profil=%s ping-scope=%s\nPanel: %s\nEngine baru (full saja): %s\nTidak ada perubahan.\n' "$MODE" "$PANEL_HOST" "$PORT" "$PANEL_ACCESS" "$BIND" "$PROFILE" "${PING_CIDRS:-all registered ONT networks}" "$APP" "$ENGINE"; exit 0; fi
[[ $EUID == 0 ]] || die 'jalankan sebagai root'
[[ -d /run/systemd/system ]] || die 'systemd diperlukan'
[[ -f /etc/os-release ]] || die 'OS tidak dikenal'
# OS ID comes from trusted host OS, not package input.
. /etc/os-release
[[ ${ID:-} =~ ^(debian|ubuntu|armbian)$ || ${ID_LIKE:-} == *debian* ]] || die 'gunakan Debian/Ubuntu/Armbian'
for c in node npm systemctl runuser useradd ss tar flock realpath getent pgrep; do command -v "$c" >/dev/null || die "dependency belum ada: $c"; done
NODE=$(realpath "$(command -v node)"); NPM=$(realpath "$(command -v npm)")
[[ $NODE =~ ^/[a-zA-Z0-9_./-]+$ && $NPM =~ ^/[a-zA-Z0-9_./-]+$ ]] || die 'path Node/npm tidak aman'
[[ $NODE != /root/* && $NODE != /home/* && $NPM != /root/* && $NPM != /home/* ]] || die 'gunakan Node/npm sistem, bukan NVM di direktori home'
"$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==22||b<13)process.exit(1)' || die 'Node.js 22.13+ (22.x) diperlukan'
[[ $(uname -m) =~ ^(aarch64|x86_64)$ ]] || die 'arsitektur tidak didukung'
[[ -f $SRC/launcher.mjs && -f $SRC/package-lock.json && -f $SRC/installer/profile.mjs ]] || die 'ekstrak ZIP lengkap dahulu'
exec 9>/run/lock/andharaacs-v57-lab-install.lock
flock -n 9 || die 'installer lain sedang berjalan'
for p in "$APP" "$ENGINE" "$UNIT"; do [[ ! -e $p && ! -L $p ]] || die "lokasi sudah ada, tidak ditimpa: $p"; done
! getent passwd "$ACCOUNT" >/dev/null || die 'akun service sudah ada; periksa instalasi sebelumnya'
[[ $(systemctl show "$SERVICE.service" -p LoadState --value) == not-found ]] || die 'service sudah terdaftar'
port_free(){ local listeners; listeners=$(ss -H -ltn "sport = :$1") || return 1; [[ -z $listeners ]]; }
port_free "$PORT" || die "port panel $PORT sudah digunakan"
probe_nbi(){ "$NODE" --input-type=module - "$1" <<'JS'
try{const r=await fetch(process.argv[2]+'/devices?limit=1&projection=_id',{signal:AbortSignal.timeout(3000),redirect:'error'});if(!r.ok)process.exit(1);const a=await r.json();if(!Array.isArray(a)||a.some(x=>typeof x?._id!=='string'))process.exit(1);}catch{process.exit(1);}
JS
}
LOCAL=0; if probe_nbi http://127.0.0.1:7557; then LOCAL=1; fi
if [[ $MODE == auto ]]; then if ((LOCAL)); then MODE=local; else MODE=external; fi; fi
if [[ $MODE == local && $LOCAL == 0 ]]; then echo 'NBI lokal standar belum merespons; isi URL/port lokal yang benar di wizard.'; fi
if [[ $MODE == full ]]; then
 hardware=$(read_full_hardware "$PROFILE") || die "$hardware"
 read -r RESOLVED_PROFILE MONGO_KIND MONGO_CACHE ENGINE_HEAP PANEL_HEAP <<< "$hardware"
 if [[ $MONGO_KIND == legacy ]]; then
  ((LEGACY)) || die 'MongoDB 4.4.18 EOL hanya LAB, memerlukan --allow-legacy-stb.'
  if [[ $BIND != 127.0.0.1 ]] && ! is_private_ipv4 "$BIND"; then die 'Legacy STB hanya untuk CWMP privat lokal.'; fi
  echo 'PERINGATAN: STB Legacy MongoDB 4.4.18 EOL, LAB lokal saja.'
 fi
 if [[ $RESOLVED_PROFILE == stb ]]; then native_stb_preflight || die 'Akun atau service native STB sudah ada; tidak ditimpa.'; fi
 ((LOCAL==0)) || die 'NBI GenieACS lokal terdeteksi; gunakan mode local'
 for p in 7547 7557 7567 27017; do [[ $PORT != "$p" ]] && port_free "$p" || die "port engine $p konflik"; done
 # Conservative: reject existing service registrations even if stopped.
 units=$(systemctl list-unit-files --type=service --no-legend --no-pager) || die 'gagal memeriksa systemd'
 if grep -iEq '(^|[-_])(genieacs|mongod|mongodb|zakandhra-acs|andhara-acs)' <<< "$units"; then die 'service ACS/MongoDB lain terdeteksi; gunakan VM baru atau Panel Only'; fi
 if pgrep -f '(^|/)(genieacs-(cwmp|nbi|fs|ui)|mongod)( |$)' >/dev/null; then die 'proses ACS/MongoDB lain terdeteksi'; fi
 command -v docker >/dev/null || die 'Docker Engine + Compose v2 belum terpasang'
 docker_local_safe || die 'Docker daemon lokal versi 28+ diperlukan'
 docker info >/dev/null 2>&1 || die 'Docker daemon tidak tersedia'
 docker compose version >/dev/null || die 'Docker Compose v2 diperlukan'
 inventory=$(docker ps -a --format '{{.Names}} {{.Image}}') || die 'gagal memeriksa container'
 if grep -iEq 'genieacs|mongo|andharaacs-v57-lab' <<< "$inventory"; then die 'container ACS/MongoDB lain terdeteksi; gunakan VM baru'; fi
 volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT") || die 'gagal memeriksa volume'
 [[ -z $volumes ]] || die 'volume proyek sudah ada; tidak boleh diadopsi otomatis'
 networks=$(docker network ls -q --filter "label=com.docker.compose.project=$PROJECT") || die 'gagal memeriksa network'
 [[ -z $networks ]] || die 'network proyek sudah ada'
 ! docker image inspect andharaacs-v57-lab-genieacs:1.2.16 >/dev/null 2>&1 || die 'image proyek sudah ada; gunakan LAB bersih'
 "$NODE" --input-type=module - "$BIND" <<'JS' || die 'CWMP bind bukan IP server aktual'
import {networkInterfaces} from 'node:os';import {isIP} from 'node:net';
const bind=process.argv[2];if(isIP(bind)!==4||!Object.values(networkInterfaces()).flat().some(x=>x.address===bind)){console.error('CWMP bind harus IP lokal aktual.');process.exit(1);}
JS
 echo 'Full LAB: NBI dan FS hanya loopback. CWMP akan dibuka pada IP lokal yang dipilih; batasi jaringan dengan firewall/VPN sebelum ONT nyata.'
fi
# All writes below are to new, dedicated locations only.
service_created=0; compose_started=0; account_created=0; NATIVE_UNITS=()
compose(){
 # Never let inherited shell env override freshly generated DB credentials,
 # image selection, local binding, or memory profile.
 env -u ACS_MONGO_ROOT_PASSWORD -u ACS_MONGO_APP_PASSWORD -u ACS_CWMP_BIND -u ACS_MONGO_CACHE_GB -u ACS_ENGINE_HEAP_MB -u ACS_MONGO_IMAGE -u ACS_MONGO_SHELL -u COMPOSE_PROFILES \
 docker compose --project-name "$PROJECT" --project-directory "$ENGINE" --env-file "$ENGINE/.env" -f "$ENGINE/compose.yaml" "$@"
}
failed(){ local rc=$?; trap - EXIT; if ((rc)); then
 if ((service_created)); then systemctl disable --now "$SERVICE.service" >/dev/null 2>&1 || true; fi
 if ((${#NATIVE_UNITS[@]})); then systemctl disable --now "${NATIVE_UNITS[@]}" >/dev/null 2>&1 || true; fi
 if ((compose_started)); then compose stop >/dev/null 2>&1 || true; fi
 ping_restore_install_permission || echo 'Izin ICMP berubah di luar installer; tidak ditimpa otomatis.' >&2
 echo 'Instalasi gagal. Service/proyek BARU dihentikan jika sempat dimulai. File/volume baru disimpan untuk diagnosis; instalasi lama tidak dihapus.' >&2
 fi; exit "$rc"; }
trap failed EXIT
install -d -m 0700 "$APP"
# Copy only source; never adopt state or credentials from extraction directory.
tar -C "$SRC" --exclude='./node_modules' --exclude='./.git' --exclude='./.env*' --exclude='*.sqlite*' --exclude='*.db*' --exclude='*.log' --exclude='*.pem' --exclude='*.key' --exclude='./device-management-review.json' --exclude='./device-management-review.json.tmp-*' --exclude='./auto-cr-state.json' --exclude='./auto-cr-state.json.tmp-*' --exclude='./engine-settings.json' --exclude='./installer-profile.json' --exclude='./license-v2-state' --exclude='./license-setup.pending.json' --exclude='./license-setup.pending.json.*' --exclude='./license-installation.id' --exclude='./license.token' --exclude='./license-*.tmp-*' --exclude='./logs' --exclude='./uploads' --exclude='./backups' -cf - . | tar -C "$APP" --no-same-owner --no-same-permissions -xf -
# Source archive must not introduce symlinks (including out-of-tree state).
[[ -z $(find "$APP" -type l -print -quit) ]] || die 'symlink source tidak diizinkan'
useradd --system --user-group --no-create-home --home-dir "$APP" --shell /usr/sbin/nologin "$ACCOUNT"; account_created=1
chown -R "$ACCOUNT:$ACCOUNT" "$APP"
# npm native addons run without root; use private HOME/cache.
(cd "$APP"; runuser -u "$ACCOUNT" -- env HOME="$APP" PATH="$(dirname "$NODE"):/usr/bin:/bin" "$NODE" "$NPM" ci --omit=dev --no-audit --no-fund)
if [[ $MODE == full ]]; then
 install -d -m 0700 "$ENGINE"
 if [[ $RESOLVED_PROFILE == stb ]]; then
  install -m 0600 "$SRC/installer/engine/compose-stb.yaml" "$ENGINE/compose.yaml"
 else
  install -m 0600 "$SRC/installer/engine/compose.yaml" "$SRC/installer/engine/Dockerfile" "$ENGINE/"
 fi
 install -m 0644 "$SRC/installer/engine/init-mongo.js" "$ENGINE/"
 # No legacy library is installed on the host. Legacy ARM image is pinned to the
 # official Docker Hub architecture-specific manifest digest.
 MONGO_IMAGE=mongo:7.0; MONGO_SHELL=mongosh
 if [[ $MONGO_KIND == legacy ]]; then MONGO_IMAGE=arm64v8/mongo@sha256:766daf21cc3bdcd2f9cf0265473ce1d81c3712e4e625fd1ea72e626ed1378d72; MONGO_SHELL=mongo; fi
 "$NODE" -e 'const c=require("node:crypto");console.log("ACS_MONGO_ROOT_PASSWORD="+c.randomBytes(32).toString("hex"));console.log("ACS_MONGO_APP_PASSWORD="+c.randomBytes(32).toString("hex"));console.log("ACS_CWMP_BIND="+process.argv[1]);' "$BIND" > "$ENGINE/.env"
 printf 'ACS_MONGO_CACHE_GB=%s\nACS_ENGINE_HEAP_MB=%s\nACS_MONGO_IMAGE=%s\nACS_MONGO_SHELL=%s\n' "$MONGO_CACHE" "$ENGINE_HEAP" "$MONGO_IMAGE" "$MONGO_SHELL" >> "$ENGINE/.env"
 compose config --quiet
 if [[ $RESOLVED_PROFILE == stb ]]; then
  # Install native engine before starting DB; avoid npm/DB memory overlap.
  install_native_stb
  compose pull mongo
  compose_started=1; compose up -d --no-build mongo
  mongo_id=$(compose ps -q mongo)
  [[ -n $mongo_id && $mongo_id =~ ^[a-f0-9]+$ ]] || die 'Container MongoDB STB tidak mulai.'
  mongo_ready=0
  for ((i=0;i<90;i++)); do
   if [[ $(docker inspect -f '{{.State.Health.Status}}' "$mongo_id" 2>/dev/null || true) == healthy ]]; then mongo_ready=1; break; fi
   sleep 2
  done
  ((mongo_ready)) || die 'MongoDB STB belum sehat; cek log proyek LAB.'
  for native_unit in "${NATIVE_UNITS[@]}"; do systemctl enable --now "$native_unit"; done
 else
  compose build cwmp
  compose_started=1; compose up -d --no-build
 fi
 ready=0; for ((i=0;i<60;i++)); do if probe_nbi http://127.0.0.1:7557; then ready=1; break; fi; sleep 2; done
 ((ready)) || die 'NBI engine baru belum siap; periksa log Compose'
 tcp_ready(){ "$NODE" -e 'const net=require("node:net");const s=net.connect({host:process.argv[1],port:Number(process.argv[2])});s.setTimeout(2000);s.once("connect",()=>{s.destroy()});s.once("error",()=>process.exit(1));s.once("timeout",()=>process.exit(1));' "$1" "$2"; }
 ready=0; for ((i=0;i<30;i++)); do if tcp_ready "$BIND" 7547 && tcp_ready 127.0.0.1 7567; then ready=1; break; fi; sleep 2; done
 ((ready)) || die 'CWMP atau FS engine baru belum siap'
 printf '{"mode":"managed-local","nbiUrl":"http://127.0.0.1:7557","cwmpUrl":"http://%s:7547"}\n' "$BIND" > "$APP/installer-profile.json"
elif [[ $MODE == local ]]; then printf '{"mode":"existing-local"}\n' > "$APP/installer-profile.json"
else printf '{"mode":"external"}\n' > "$APP/installer-profile.json"; fi
chown root:"$ACCOUNT" "$APP/installer-profile.json"; chmod 0640 "$APP/installer-profile.json"
if command -v setpriv >/dev/null && command -v python3 >/dev/null && command -v sysctl >/dev/null; then
 ping_provision_install_permission "$ACCOUNT" || echo 'PERINGATAN: izin ICMP panel belum dapat disiapkan secara terbatas. Fitur lain tetap berjalan; periksa Ping R1.' >&2
else echo 'PERINGATAN: setpriv/python3/sysctl belum tersedia; izin ICMP belum diverifikasi.' >&2;fi
panel_ping_env='';if [[ -n $PING_CIDRS ]];then panel_ping_env="Environment=ACS_PING_CIDRS=$PING_CIDRS";fi
panel_node_env=''; if ((PANEL_HEAP)); then panel_node_env="Environment=NODE_OPTIONS=--max-old-space-size=$PANEL_HEAP"; fi
cat > "$UNIT" <<UNIT
[Unit]
Description=AndharaACS Universal V5.7 RC12.1 LAB panel
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=$ACCOUNT
Group=$ACCOUNT
WorkingDirectory=$APP
Environment=HOME=$APP
Environment=PORT=$PORT
$panel_node_env
$panel_ping_env
Environment=ACS_PANEL_ACCESS=$PANEL_ACCESS
Environment=ACS_PANEL_EXTRA_CIDRS=$PANEL_CIDRS
ExecStart=$NODE $APP/launcher.mjs
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$APP
[Install]
WantedBy=multi-user.target
UNIT
chmod 0644 "$UNIT"; service_created=1
systemctl daemon-reload; systemctl enable --now "$SERVICE.service"
ready=0; for ((i=0;i<20;i++)); do
 if "$NODE" -e 'fetch("http://127.0.0.1:"+process.argv[1]+"/setup",{signal:AbortSignal.timeout(1500)}).then(async r=>{if(!r.ok||!(await r.text()).includes("Hubungkan GenieACS"))process.exit(1)}).catch(()=>process.exit(1))' "$PORT"; then ready=1; break; fi; sleep 1; done
((ready)) || die 'wizard belum merespons; periksa journalctl'
# Install update broker from trusted source, without granting sudo to panel.
if ! bash "$SRC/updater/bootstrap.sh" "$APP" "$SERVICE.service" "$ACCOUNT" "$NODE" "$PORT";then echo "PERINGATAN: Update Manager belum aktif; wizard tetap tersedia." >&2;fi
if [[ $MODE == full ]]; then echo "Full profile: $RESOLVED_PROFILE — MongoDB $MONGO_KIND"; fi
echo "RC12.1 LAB: mode $MODE; wizard http://127.0.0.1:$PORT/setup"
# Print the single-use token only to the interactive administrator, not automation logs.
if [[ -t 1 ]]; then
 invocation=$(systemctl show "$SERVICE.service" -p InvocationID --value || true)
 if [[ $invocation =~ ^[a-f0-9]{32}$ ]]; then
  setup_code=$(journalctl -u "$SERVICE.service" "_SYSTEMD_INVOCATION_ID=$invocation" -o cat --no-pager 2>/dev/null | sed -n 's/^Kode setup sekali pakai: \([a-f0-9]\{48\}\)$/\1/p' | tail -n 1 || true)
  if [[ $setup_code =~ ^[a-f0-9]{48}$ ]]; then printf 'Kode setup sekali pakai: %s\n' "$setup_code"; unset setup_code; fi
 fi
fi
echo "Jika kode tidak tampil: sudo journalctl -u $SERVICE -b -n 40 --no-pager"
if [[ $PANEL_ACCESS == lan ]]; then
 echo "Buka browser dari jaringan lokal: http://IP_SERVER:$PORT/setup"
 for address in $(hostname -I 2>/dev/null || true); do
  if [[ $address =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then printf 'Alamat: http://%s:%s/setup\n' "$address" "$PORT"; fi
 done
 echo 'Gunakan jaringan admin tepercaya; HTTP tidak terenkripsi. Atur firewall dan hindari port-forward internet.'
else
 echo "Dari PC: ssh -L $PORT:127.0.0.1:$PORT USER@IP_SERVER_LAB (lalu buka URL di browser PC)."
fi
echo 'Jangan expose wizard/NBI ke internet. Tidak ada konfigurasi ONT yang diubah.'
