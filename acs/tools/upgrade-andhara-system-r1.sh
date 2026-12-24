#!/usr/bin/env bash
# ANDHARAACS System Control R1 — preserve Ping and Notification R1.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2; exit 1; }
script=$(realpath "$0");tmp=''
trap '[[ -z $tmp ]] || rm -rf -- "$tmp"' EXIT
base=/var/backups/andharaacs-system-r1
modified=(server.js zak-v53-safety.mjs public/index.html public/assets/index-BIwpXSQ6.js)
added=(andhara-system-control.mjs)
all=("${modified[@]}" "${added[@]}")
unpack(){
 tmp=$(mktemp -d)
 awk '/^__ANDHARA_PAYLOAD_BELOW__$/ {p=1;next} p' "$script" | base64 -d | tar -xz --no-same-owner -C "$tmp"
 (cd "$tmp" && sha256sum -c PAYLOAD.sha256)
}
usage(){ cat <<'TXT'
ANDHARAACS System Control R1 (R4 + Ping FIX3 + Notification R1)
  bash upgrade-andhara-system-r1.sh --panel-url http://IP-PANEL:1998
  bash upgrade-andhara-system-r1.sh --rollback /var/backups/andharaacs-system-r1/BACKUP
TXT
}
check_source(){
 local app=$1 f
 [[ -d $app && -f $app/package.json && -d $app/public/assets && ! -L $app/public && ! -L $app/public/assets ]] || return 1
 for f in "${modified[@]}" ont-ping.mjs notification-read.mjs zak-v542-monitor.mjs public/andhara-ping-ui.js public/andhara-ping-ui.css;do [[ -f $app/$f && ! -L $app/$f ]]||return 1;done
 node "$tmp/prepare-system.mjs" "$app" "$tmp/staged"
}
valid_service(){
 [[ $1 =~ ^[a-zA-Z0-9_.@-]+\.service$ && $1 =~ [Aa][Cc][Ss] && $1 =~ [Pp][Aa][Nn][Ee][Ll] && ! $1 =~ (cwmp|mongo|nbi|genieacs-fs) ]] || die 'Bukan service panel.'
 [[ $(systemctl show "$1" -p LoadState --value) == loaded ]] || die 'Service tidak ditemukan.'
}
resolve_app(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value)
 [[ $wd == /* && $wd != / && -d $wd ]] || return 1
 realpath "$wd"
}
atomic_copy(){
 local from=$1 to=$2 ref=$3 new
 [[ -f $from && ! -L $from && ! -L $to && -f $ref && ! -L $ref ]] || return 1
 new=$(mktemp "$(dirname "$to")/.andhara-system.XXXXXX") || return 1
 if ! cat "$from" > "$new" || ! chmod --reference="$ref" "$new" || ! chown --reference="$ref" "$new" || ! mv -f -- "$new" "$to";then rm -f -- "$new";return 1;fi
}
# Select a working HTTP origin BEFORE changing the source. Its bundle must match
# the active panel's physical asset, so a different site/port cannot pass.
fetch_asset(){
 local url=$1 asset=$2 target=$3
 curl --noproxy '*' -fsS --compressed --max-time 4 -H 'Cache-Control: no-cache' "$url/$asset?andhara_health=$$-$RANDOM" -o "$target"
}
valid_url(){
 node -e 'try{let u=new URL(process.argv[1]);if(u.protocol!=="http:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash)process.exit(1);console.log(u.origin)}catch{process.exit(1)}' "$1"
}
verify_asset(){
 fetch_asset "$1" "$2" "$tmp/served" 2>/dev/null && cmp -s "$tmp/served" "$3"
}
discover_panel(){
 local pid port addr url
 local -a candidates=()
 if [[ -n ${requested_url:-} ]];then candidates+=("$(valid_url "$requested_url")")||return 1;fi
 pid=$(systemctl show "$service" -p MainPID --value)
 if command -v ss >/dev/null && [[ $pid =~ ^[1-9][0-9]*$ ]];then
  while read -r addr;do
   port=${addr##*:};[[ $port =~ ^[0-9]+$ ]]||continue
   candidates+=("http://127.0.0.1:$port" "http://[::1]:$port")
  done < <(ss -H -ltnp 2>/dev/null | awk -v needle="pid=$pid," 'index($0,needle){print $4}')
 fi
 port=$(node -e 'const fs=require("fs");try{const m=fs.readFileSync(process.argv[1]+"/.env","utf8").match(/^PORT\s*=\s*["\x27]?(\d+)/m);if(m)console.log(m[1]);}catch{}' "$app")
 if [[ $port =~ ^[0-9]+$ ]];then candidates+=("http://127.0.0.1:$port");fi
 candidates+=("http://127.0.0.1:1997" "http://127.0.0.1:1998" "http://127.0.0.1:1945")
 local -A tried=()
 for url in "${candidates[@]}";do
  [[ -n $url && ! ${tried[$url]+set} ]]||continue
  tried[$url]=1
  if verify_asset "$url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js";then panel_url=$url;echo "Panel terverifikasi sebelum upgrade: $panel_url";return 0;fi
 done
 return 1
}
verify_panel(){
 local code
 verify_asset "$panel_url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js"||return 1
 verify_asset "$panel_url" andhara-ping-ui.js "$app/public/andhara-ping-ui.js"||return 1
 verify_asset "$panel_url" andhara-ping-ui.css "$app/public/andhara-ping-ui.css"||return 1
 verify_asset "$panel_url" index.html "$app/public/index.html"||return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/ping-api-health.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST --data '{"ids":["test-health-no-auth"]}' "$panel_url/api/andhara-ping/batch" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]] || return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/notification-api-health.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST --data '{"events":[]}' "$panel_url/api/andhara-notifications/read" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]] || return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/system-api-health.json" -w '%{http_code}' "$panel_url/api/andhara-system/test-health-no-auth" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]] || return 1
 code=$(curl --noproxy '*' --max-time 4 -sS -o "$tmp/system-reboot-health.json" -w '%{http_code}' -H 'Content-Type: application/json' -X POST --data '{"confirmed":false}' "$panel_url/api/andhara-system/test-health-no-auth/reboot" 2>/dev/null)||return 1
 [[ $code == 401 || $code == 403 ]]
}
start_panel(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75)) pid
 echo "Menunggu panel siap (maksimal 75 detik): $panel_url"
 while (( SECONDS < end ));do
  pid=$(systemctl show "$service" -p MainPID --value)
  if systemctl is-active --quiet "$service" && [[ $pid =~ ^[1-9][0-9]*$ ]] && verify_panel;then
   echo "Panel, API Ping, Notifikasi, dan autentikasi System R1 terverifikasi.";return 0
  fi
  sleep 2
 done
 echo "Panel/API belum siap: $panel_url" >&2
 journalctl -u "$service" -n 20 --no-pager >&2 || true
 return 1
}
restore(){
 local f
 for f in "${modified[@]}";do atomic_copy "$backup/original/$f" "$app/$f" "$backup/original/$f"||return 1;done
 for f in "${added[@]}";do [[ ! -L $app/$f ]]||return 1;rm -f -- "$app/$f"||return 1;done
 (cd "$app" && sha256sum -c "$backup/original.sha256")
}
restart_original(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75))
 while (( SECONDS < end ));do
  if systemctl is-active --quiet "$service" && verify_asset "$panel_url" assets/index-BIwpXSQ6.js "$app/public/assets/index-BIwpXSQ6.js" && verify_asset "$panel_url" index.html "$app/public/index.html";then return 0;fi
  sleep 2
 done
 return 1
}
[[ $# -gt 0 ]] || { usage;exit 1; }
if [[ $1 == --help ]];then usage;exit 0;fi
for bin in node sha256sum tar base64 realpath;do command -v "$bin" >/dev/null||die "Dependency: $bin";done
node -e 'if(Number(process.versions.node.split(".")[0])<18)process.exit(1)'||die 'Node.js >=18 diperlukan.'
unpack
if [[ $1 == --validate-source ]];then
 [[ $# == 2 ]]||die 'Format --validate-source PATH';check_source "$(realpath "$2")"||die 'Panel tidak kompatibel.';exit 0
fi
[[ $EUID -eq 0 ]]||die 'Jalankan sebagai root.'
for bin in systemctl curl flock cmp;do command -v "$bin" >/dev/null||die "Dependency: $bin";done
exec 9>/run/lock/andharaacs-detail-pilot.lock;flock -n 9||die 'Installer lain sedang berjalan.'
if [[ $1 == --rollback ]];then
 [[ $# == 2 ]]||die 'Tentukan path backup.'
 backup=$(realpath "$2")
 [[ $backup == "$base/"* && -f $backup/app && -f $backup/service && -f $backup/panel-url ]]||die 'Backup tidak valid.'
 app=$(cat "$backup/app");service=$(cat "$backup/service");panel_url=$(valid_url "$(cat "$backup/panel-url")")||die 'Backup URL tidak valid.'
 valid_service "$service";[[ $(resolve_app "$service") == "$app" ]]||die 'Path panel berbeda.'
 (cd "$app" && sha256sum -c "$backup/installed.sha256")||die 'File telah diubah; rollback otomatis ditolak.'
 (cd "$backup/original" && sha256sum -c "$backup/original.sha256")||die 'Backup tidak utuh.'
 systemctl stop "$service"||die 'Panel tidak dapat dihentikan.'
 restore && restart_original||die "Pemulihan belum selesai: $backup"
 echo 'Rollback selesai.';exit 0
fi
[[ $# == 2 && $1 == --panel-url ]]||die 'Gunakan --panel-url URL'
requested_url=$(valid_url "$2")||die 'Panel URL harus berupa origin HTTP.'
service=zakandhra-acs-test2-panel.service
if ! systemctl is-active --quiet "$service";then
 candidates=()
 while read -r unit _;do
  [[ $unit =~ ^[a-zA-Z0-9_.@-]+\.service$ && $unit =~ [Aa][Cc][Ss] && $unit =~ [Pp][Aa][Nn][Ee][Ll] && ! $unit =~ (cwmp|mongo|nbi|genieacs-fs) ]]||continue
  wd=$(resolve_app "$unit")||continue
  if check_source "$wd" >/dev/null 2>&1;then candidates+=("$unit");fi
 done < <(systemctl list-units --type=service --state=running --plain --no-legend --no-pager)
 [[ ${#candidates[@]} == 1 ]]||die 'Tidak ditemukan tepat satu panel R4 aktif. Tidak ada perubahan.'
 service=${candidates[0]}
fi
valid_service "$service";app=$(resolve_app "$service")||die 'WorkingDirectory tidak valid.'
check_source "$app"||die 'Source berbeda atau Sistem R1 sudah terpasang. Tidak ada perubahan.'
discover_panel||die 'Tidak menemukan URL HTTP yang menyajikan bundle panel asli. Tidak ada restart/perubahan.'
install -d -m 0700 "$base";backup=$(mktemp -d "$base/backup-$(date +%Y%m%d-%H%M%S)-XXXXXX")
printf '%s\n' "$app" > "$backup/app";printf '%s\n' "$service" > "$backup/service";printf '%s\n' "$panel_url" > "$backup/panel-url"
for f in "${modified[@]}";do mkdir -p "$backup/original/$(dirname "$f")";cp -a "$app/$f" "$backup/original/$f";done
(cd "$backup/original" && sha256sum "${modified[@]}") > "$backup/original.sha256"
(cd "$tmp/staged" && sha256sum "${all[@]}") > "$backup/installed.sha256"
(cd "$app" && sha256sum -c "$backup/original.sha256")||die 'Source berubah selama persiapan.'
[[ ! -e $app/andhara-system-control.mjs && ! -L $app/andhara-system-control.mjs ]]||die 'Modul sudah ada. Tidak ada perubahan.'
systemctl stop "$service"||die 'Gagal menghentikan panel.'
rollback_failure(){ trap - INT TERM;systemctl stop "$service"||true;restore && restart_original||die "Pemulihan gagal: $backup";die 'Upgrade gagal. Source asli sudah dipulihkan.'; }
trap rollback_failure INT TERM
for f in "${modified[@]}";do atomic_copy "$tmp/staged/$f" "$app/$f" "$app/$f"||rollback_failure;done
for f in "${added[@]}";do atomic_copy "$tmp/staged/$f" "$app/$f" "$app/server.js"||rollback_failure;done
(cd "$app" && sha256sum -c "$backup/installed.sha256")||rollback_failure
start_panel||rollback_failure
trap - INT TERM
echo 'SYSTEM R1 AKTIF. Tekan Ctrl+F5, lalu buka tab Sistem pada detail ONT.'
echo 'Hanya panel direstart. Tidak ada task TR-069 dan tidak ada perubahan ONT.'
echo "Scope ping, notifikasi, firewall, kredensial, dan database GenieACS tidak diubah. Akses web dan reboot hanya melalui tindakan admin individual."
echo "Backup: $backup"
echo "Rollback: bash $script --rollback $backup"
exit 0
__ANDHARA_PAYLOAD_BELOW__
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
qQIf/gB4AAA=
