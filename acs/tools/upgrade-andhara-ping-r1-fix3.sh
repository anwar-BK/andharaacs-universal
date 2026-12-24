#!/usr/bin/env bash
# ANDHARAACS ICMP PING R1 FIX3 — safe, read-only patch for active R4 panel.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2; exit 1; }
script=$(realpath "$0");tmp=''
permission_changed=0; committed=0; sysctl_config=/etc/sysctl.d/99-andharaacs-ping-group.conf
cleanup(){ if (( permission_changed && !committed ));then restore_permission || echo 'PERHATIAN: periksa pengaturan ping_group_range.' >&2;fi;[[ -z $tmp ]] || rm -rf -- "$tmp"; }
trap cleanup EXIT
base=/var/backups/andharaacs-ping-r1-fix3
modified=(server.js ont-ping.mjs public/andhara-ping-ui.js public/index.html)
all=("${modified[@]}")
unpack(){
 tmp=$(mktemp -d)
 awk '/^__ANDHARA_PAYLOAD_BELOW__$/ {p=1;next} p' "$script" | base64 -d | tar -xz --no-same-owner -C "$tmp"
 (cd "$tmp" && sha256sum -c PAYLOAD.sha256)
}
usage(){ cat <<'TXT'
ANDHARAACS Ping R1 FIX3 (target TR-069 + izin ICMP akun panel)
  bash upgrade-andhara-ping-r1-fix3.sh --panel-url http://127.0.0.1:1997
  # Opsional: --cidrs 192.168.100.0/24 jika diketahui
  bash upgrade-andhara-ping-r1-fix3.sh --rollback /var/backups/andharaacs-ping-r1-fix3/BACKUP
TXT
}
check_source(){
 local app=$1 f
 [[ -d $app && -f $app/package.json && -d $app/public/assets && ! -L $app/public && ! -L $app/public/assets ]] || return 1
 for f in "${modified[@]}" server.js zak-v54-wan.mjs public/assets/index-BIwpXSQ6.js;do [[ -f $app/$f && ! -L $app/$f ]]||return 1;done
 node "$tmp/prepare-fix3.mjs" "$app" "$tmp/staged"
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
 new=$(mktemp "$(dirname "$to")/.andhara-ping.XXXXXX") || return 1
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
 [[ $code == 401 || $code == 403 ]]
}
start_panel(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75)) pid
 echo "Menunggu panel siap (maksimal 75 detik): $panel_url"
 while (( SECONDS < end ));do
  pid=$(systemctl show "$service" -p MainPID --value)
  if systemctl is-active --quiet "$service" && [[ $pid =~ ^[1-9][0-9]*$ ]] && verify_panel;then
   echo "Panel dan API Ping terverifikasi.";return 0
  fi
  sleep 2
 done
 echo "Panel/API belum siap: $panel_url" >&2
 journalctl -u "$service" -n 20 --no-pager >&2 || true
 return 1
}
read_range(){ sysctl -n net.ipv4.ping_group_range | awk '{print $1" "$2}'; }
restore_permission(){
 [[ -f $backup/ping-range-old && -f $backup/ping-range-new ]]||return 0
 local old new current
 old=$(cat "$backup/ping-range-old");new=$(cat "$backup/ping-range-new");current=$(read_range)||return 1
 if [[ $current != "$new" ]];then echo 'ping_group_range sudah berubah oleh admin lain; tidak ditimpa.' >&2;return 1;fi
 if [[ -e $sysctl_config ]];then
  [[ ! -L $sysctl_config && -f $backup/ping-sysctl.conf ]]&&cmp -s "$sysctl_config" "$backup/ping-sysctl.conf"||return 1
  rm -f -- "$sysctl_config"||return 1
 fi
 sysctl -w "net.ipv4.ping_group_range=$old" >/dev/null||return 1
 permission_changed=0
}
identity(){
 local p=$1
 [[ $p =~ ^[1-9][0-9]*$ && -r /proc/$p/status ]]||return 1
 [[ $(readlink "/proc/$p/ns/net") == "$(readlink /proc/self/ns/net)" ]]||{ echo 'Panel memakai network namespace terpisah; tidak mengubah sysctl host.' >&2;return 1; }
 panel_uid=$(awk '/^Uid:/{print $3}' "/proc/$p/status");panel_gid=$(awk '/^Gid:/{print $3}' "/proc/$p/status")
 local groups;groups=$(awk '/^Groups:/{for(i=2;i<=NF;i++)printf "%s%s",(i==2?"":","),$i}' "/proc/$p/status")
 [[ $panel_uid =~ ^[0-9]+$ && $panel_gid =~ ^[0-9]+$ ]]||return 1
 privilege=(setpriv "--reuid=$panel_uid" "--regid=$panel_gid" --no-new-privs --bounding-set=-all --inh-caps=-all --ambient-caps=-all)
 if [[ -n $groups ]];then privilege+=("--groups=$groups");else privilege+=(--clear-groups);fi
 echo "Akun service panel: UID=$panel_uid GID=$panel_gid"
}
probe_as_panel(){
 local ip=$1
 # Code is supplied on stdin, so the temporary root-only directory need not be opened to other users.
 { cat "$tmp/staged/ont-ping.mjs";printf '\nconsole.log(JSON.stringify(await icmp(process.argv[2])));\n'; } | "${privilege[@]}" node --input-type=module - "$ip"
}
probe_status(){
 node -e 'try{console.log(JSON.parse(process.argv[1]).status)}catch{process.exit(1)}' "$1"
}
ensure_permission(){
 local ip=$1 result status old lo hi new
 result=$(probe_as_panel "$ip")||return 1
 status=$(probe_status "$result")||return 1
 if [[ $status == permission ]];then
  old=$(read_range)||return 1
  read -r lo hi <<< "$old"
  [[ $lo =~ ^[0-9]+$ && $hi =~ ^[0-9]+$ ]]||return 1
  echo "ping_group_range sebelum: $old"
  if (( lo > hi ));then new="$panel_gid $panel_gid"
  elif (( panel_gid == lo-1 ));then new="$panel_gid $hi"
  elif (( panel_gid == hi+1 ));then new="$lo $panel_gid"
  else
   echo 'Izin ICMP masih ditolak. Range sudah aktif/tidak bersebelahan; tidak memperluas akses kelompok lain.' >&2
   systemctl show "$service" -p NoNewPrivileges -p PrivateNetwork -p RestrictAddressFamilies -p CapabilityBoundingSet >&2||true
   return 1
  fi
  [[ ! -e $sysctl_config && ! -L $sysctl_config ]]||{ echo 'File sysctl khusus sudah ada; tidak ditimpa.' >&2;return 1; }
  printf '%s\n' "$old" > "$backup/ping-range-old"
  printf '%s\n' "$new" > "$backup/ping-range-new"
  printf '# ANDHARAACS TR-069: izin ICMP datagram akun panel\nnet.ipv4.ping_group_range = %s\n' "$new" > "$backup/ping-sysctl.conf"
  sysctl -w "net.ipv4.ping_group_range=$new" >/dev/null||return 1
  permission_changed=1
  result=$(probe_as_panel "$ip")||return 1
  status=$(probe_status "$result")||return 1
  [[ $status != permission && $status != unavailable ]]||return 1
  install -m 0644 "$backup/ping-sysctl.conf" "$sysctl_config"||return 1
  echo "Izin ICMP khusus GID panel aktif: $new"
 fi
 [[ $status == ok || $status == timeout || $status == unreachable ]]||return 1
 echo "Uji ICMP UID panel $ip: $result"
}
restore(){
 local f
 for f in "${modified[@]}";do atomic_copy "$backup/original/$f" "$app/$f" "$backup/original/$f"||return 1;done
 (cd "$app" && sha256sum -c "$backup/original.sha256")
}
restart_original(){
 systemctl start "$service"||return 1
 local end=$((SECONDS+75))
 while (( SECONDS < end ));do
  if systemctl is-active --quiet "$service" && verify_asset "$panel_url" andhara-ping-ui.js "$app/public/andhara-ping-ui.js";then return 0;fi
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
for bin in systemctl curl flock cmp setpriv sysctl awk python3;do command -v "$bin" >/dev/null||die "Dependency: $bin";done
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
 if [[ -f $backup/ping-range-new ]];then restore_permission||echo 'Izin ICMP tidak dipulihkan otomatis karena konfigurasi berubah.' >&2;fi
 echo 'Rollback selesai.';exit 0
fi
[[ ($# == 2 || $# == 4) && $1 == --panel-url ]]||die 'Gunakan --panel-url URL [--cidrs SUBNET]'
requested_url=$(valid_url "$2")||die 'Panel URL harus berupa origin HTTP.'
explicit_cidrs="";if [[ $# == 4 ]];then [[ $3 == --cidrs && -n $4 ]]||die 'Format --cidrs SUBNET';explicit_cidrs=$4;fi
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
check_source "$app"||die 'Source berbeda atau Ping sudah terpasang. Tidak ada perubahan.'
discover_panel||die 'Tidak menemukan URL HTTP yang menyajikan bundle panel asli. Tidak ada restart/perubahan.'
# Validate the actual target inventory and a few real pings before any restart.
cp "$tmp/ont-ping.mjs" "$tmp/staged/ont-ping.mjs"
cp "$tmp/public/andhara-ping-ui.js" "$tmp/staged/public/andhara-ping-ui.js"
cp "$tmp/preflight.mjs" "$tmp/staged/preflight.mjs"
node --check "$tmp/staged/ont-ping.mjs"
node --check "$tmp/staged/public/andhara-ping-ui.js"
pid=$(systemctl show "$service" -p MainPID --value)
node "$tmp/staged/preflight.mjs" "$app" "$pid" "$explicit_cidrs"||die 'Target belum siap; panel tidak diubah.'
node --check "$tmp/staged/server.js"
identity "$pid"||die 'UID/GID service tidak dapat diverifikasi.'
install -d -m 0700 "$base";backup=$(mktemp -d "$base/backup-$(date +%Y%m%d-%H%M%S)-XXXXXX")
printf '%s\n' "$app" > "$backup/app";printf '%s\n' "$service" > "$backup/service";printf '%s\n' "$panel_url" > "$backup/panel-url"
for f in "${modified[@]}";do mkdir -p "$backup/original/$(dirname "$f")";cp -a "$app/$f" "$backup/original/$f";done
(cd "$backup/original" && sha256sum "${modified[@]}") > "$backup/original.sha256"
(cd "$tmp/staged" && sha256sum "${all[@]}") > "$backup/installed.sha256"
(cd "$app" && sha256sum -c "$backup/original.sha256")||die 'Source berubah selama persiapan.'
mapfile -t probe_ips < "$tmp/staged/probe-targets.txt"
(( ${#probe_ips[@]} > 0 ))||die 'Tidak ada target untuk uji ICMP.'
ensure_permission "${probe_ips[0]}"||die 'Izin ICMP belum berhasil. Panel belum diubah.'
for ip in "${probe_ips[@]:1}";do
 result=$(probe_as_panel "$ip")||die 'Uji ICMP akun panel gagal.'
 status=$(probe_status "$result")||die 'Output ICMP tidak valid.'
 [[ $status != permission && $status != unavailable ]]||die 'Uji ICMP akun panel gagal.'
 echo "Uji ICMP UID panel $ip: $result"
done

systemctl stop "$service"||die 'Gagal menghentikan panel.'
rollback_failure(){ trap - INT TERM;systemctl stop "$service"||true;restore && restart_original||die "Pemulihan gagal: $backup";die 'Upgrade gagal. Source asli sudah dipulihkan.'; }
trap rollback_failure INT TERM
for f in "${modified[@]}";do atomic_copy "$tmp/staged/$f" "$app/$f" "$app/$f"||rollback_failure;done
(cd "$app" && sha256sum -c "$backup/installed.sha256")||rollback_failure
start_panel||rollback_failure
trap - INT TERM
committed=1
echo 'PING R1 FIX3 AKTIF. Tekan Ctrl+F5 pada daftar / detail perangkat.'
echo 'Hanya panel direstart. Tidak ada task TR-069 dan tidak ada perubahan ONT.'
echo "Scope TR-069: $(cat "$tmp/staged/scope.txt")"
echo "Backup: $backup"
echo "Rollback: bash $script --rollback $backup"
exit 0
__ANDHARA_PAYLOAD_BELOW__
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
