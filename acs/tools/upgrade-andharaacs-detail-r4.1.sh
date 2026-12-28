#!/usr/bin/env bash
# ANDHARAACS INTERNAL DETAIL R4.1: upgrade installed R4 only; no license/engine changes.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2;exit 1; }
mode=apply
service=''
requested=''
case "${1:-}" in
 --preflight) [[ $# == 3 && $2 == --service && $3 =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||die 'Gunakan --preflight --service nama.service';mode=preflight;service=$3;;
 --validate-source) [[ $# == 2 ]]||die 'Gunakan --validate-source DIR';mode=validate;requested=$(realpath "$2");;
 --service) [[ $# == 2 && $2 =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||die 'Gunakan --service nama.service';service=$2;;
 '') :;;
 *) die 'Gunakan tanpa argumen atau --service nama.service';;
esac
tmp=$(mktemp -d)
files=(zak-v53-safety.mjs public/index.html public/assets/index-BIwpXSQ6.js andhara-r4-engine.mjs andhara-r4-lan-layer3.mjs server.js update-manager.mjs update-version.json updater/protocol.mjs public/update-link.js public/update.html public/update-ui.js public/update.css)
backup=''
stopped=0
touched=0
copy_atomic(){
 local f=$1 dest=$2 ref=$3 staged
 [[ -f $f && ! -L $f && ! -L $dest && -f $ref && ! -L $ref ]]||return 1
 staged=$(mktemp "$(dirname "$dest")/.andhara-rc12.XXXXXXXX")||return 1
 if ! cp -- "$f" "$staged"||! chmod --reference="$ref" "$staged"||! chown --reference="$ref" "$staged"||! mv -T -- "$staged" "$dest";then rm -f -- "$staged";return 1;fi
}
restore(){
 local p
 for p in "${files[@]}";do
  if [[ -f $backup/$p ]];then copy_atomic "$backup/$p" "$app/$p" "$backup/$p"||return 1
  else rm -f -- "$app/$p"||return 1;fi
 done
 rmdir "$app/updater" 2>/dev/null || true
}
cleanup(){
 local rc=$?
 trap - EXIT
 if ((stopped));then
  if ((touched));then
   echo 'Upgrade gagal; memulihkan source panel dari backup.' >&2
   systemctl stop "$service" || true
   restore || { printf 'Rollback belum berhasil. Backup: %s\n' "$backup" >&2;rm -rf "$tmp";exit 1; }
  fi
  systemctl start "$service" || printf 'Panel sebelumnya belum berhasil dimulai. Backup: %s\n' "$backup" >&2
 fi
 rm -rf "$tmp";exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
base64 -d <<'ANDHARA_RC12_PAYLOAD' | tar -xz --no-same-owner -C "$tmp"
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
PL/fPt8+3z7fPt8+3z7/OJ//C45yJmIA8AAA
ANDHARA_RC12_PAYLOAD
(cd "$tmp" && sha256sum -c SHA256SUMS)
source_dir(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value) || return 1
 [[ $wd == /* && $wd != / && -d $wd && -f $wd/zak-v53-safety.mjs && -f $wd/server.js && -f $wd/andhara-detail-management.mjs && -f $wd/zak-v542-monitor.mjs && -f $wd/public/assets/index-BIwpXSQ6.js ]]||return 1
 realpath "$wd"
}
prepare(){
 mkdir -p "$tmp/staged"
 "$nodebin" "$tmp/prepare-r4.mjs" "$app" "$tmp/staged"
 for p in "${files[@]}";do
  if [[ $p == *.js || $p == *.mjs ]];then "$nodebin" --check "$tmp/staged/$p";fi
 done
}
if [[ $mode == validate ]];then
 app=$requested;nodebin=$(command -v node)||die 'Node tidak ditemukan'
 prepare
 echo 'Validasi berhasil. Tidak ada perubahan.'
 exit 0
fi
[[ $EUID == 0 ]]||die 'Jalankan dengan sudo bash.'
exec 9>/run/lock/andharaacs-rc12.lock
flock -n 9||die 'Upgrade panel lain sedang berlangsung.'
if [[ -z $service ]];then
 candidates=()
 while read -r unit _;do
  [[ $unit =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||continue
  if source_dir "$unit" >/dev/null 2>&1;then candidates+=("$unit");fi
 done < <(systemctl list-units --type=service --state=running --no-legend --plain)
 ((${#candidates[@]}==1))||die "Tidak ditemukan tepat satu panel aktif. Pilih --service nama.service. Kandidat: ${candidates[*]}"
 service=${candidates[0]}
fi
systemctl is-active --quiet "$service"||die 'Panel tidak aktif.'
app=$(source_dir "$service")||die 'Service bukan panel AndharaACS yang didukung.'
pid=$(systemctl show "$service" -p MainPID --value)
[[ $pid =~ ^[1-9][0-9]*$ ]]||die 'PID panel tidak valid.'
nodebin=$(readlink -f "/proc/$pid/exe")
[[ -x $nodebin && $(basename "$nodebin") == node* ]]||die 'Runtime Node panel tidak dikenali.'
# R4 predates the Universal wizard. An active panel may obtain its
# environment from the service; never require, read, or create a .env.
prepare
for p in "${files[@]}";do
 [[ ! -L $app/$p ]]||die "Symlink tidak diizinkan: $p"
done
# Verify the live local service matches this panel; do not restart/reconfigure its engine.
mapfile -t ports < <(ss -H -ltnp 2>/dev/null | awk -v needle="pid=$pid," 'index($0,needle){a=$4;sub(/^.*:/,"",a);if(a~/^[0-9]+$/)print a}' | sort -u)
panel=''
for port in "${ports[@]}";do
 for host in 127.0.0.1 '[::1]';do
  u="http://$host:$port"
  if curl --noproxy '*' -fsS --max-time 4 "$u/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'Aurora Teal • Detail R4' "$tmp/served";then panel=$u;break 2;fi
 done
done
[[ -n $panel ]]||die 'Panel lokal tidak dapat diverifikasi. Tidak ada perubahan.'
account=$(systemctl show "$service" -p User --value)
[[ -n $account && $(id -u "$account") != 0 ]]||die 'Updater hanya mendukung panel systemd non-root.'
[[ $panel =~ ^http://127\.0\.0\.1:([0-9]+)$ ]]||die 'Updater perlu listener IPv4 lokal.'
port=${BASH_REMATCH[1]}
[[ ! -e $app/updater && ! -L $app/updater && ! -e $app/.andhara-update ]]||die 'Updater sudah ada atau direktori konflik.'
runuser -u "$account" -- test -w "$app" || die 'Direktori panel tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -w "$app/public" || die 'Direktori public tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -w "$app/public/assets" || die 'Direktori assets tidak dapat ditulis oleh akun service.'
runuser -u "$account" -- test -r "$app/package-lock.json" || die 'Lockfile tidak dapat dibaca oleh akun service.'
echo "Panel: $service ($panel)"
bash "$tmp/updater/bootstrap.sh" "$app" "$service" "$account" "$nodebin" "$port" --preflight || die 'Runtime atau izin Update Manager belum cocok; panel tidak diubah.'
if [[ $mode == preflight ]];then
 echo 'PREFLIGHT R4.1 BERHASIL. Panel tetap berjalan; tidak ada perubahan.'
 exit 0
fi
install -d -m 0700 /var/backups/andharaacs-detail-r4.1
backup=$(mktemp -d /var/backups/andharaacs-detail-r4.1/backup-XXXXXXXX)
echo 'Source panel saja yang diubah; database, lisensi, konfigurasi engine dan ONT tetap utuh.'
stopped=1
systemctl stop "$service"
# Re-check the files under the same installed version, after service stop.
prepare
for p in "${files[@]}";do
 if [[ -e $app/$p ]];then mkdir -p "$backup/$(dirname "$p")";cp -a -- "$app/$p" "$backup/$p";fi
done
touched=1
install -d -m 0700 -o "$account" "$app/updater"
for p in "${files[@]}";do
 ref="$app/server.js";[[ ! -f $app/$p ]]||ref="$app/$p"
 copy_atomic "$tmp/staged/$p" "$app/$p" "$ref"||die "Gagal memperbarui $p"
done
systemctl start "$service"
ready=0
for ((i=0;i<50;i++));do
 if systemctl is-active --quiet "$service" && curl --noproxy '*' -fsS --max-time 4 "$panel/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'function andharaLanLayer3RC12(' "$tmp/served" && grep -qF 'Aurora Teal • Detail R4.1' "$tmp/served";then
  http=$(curl --noproxy '*' -sS --max-time 4 -o "$tmp/health.json" -w '%{http_code}' "$panel/api/andhara-lan/rc12-health-no-auth" 2>/dev/null||true)
  if [[ $http == 401 || $http == 402 || $http == 403 ]] && curl --noproxy '*' -fsS --max-time 4 "$panel/index.html?verify=$RANDOM" -o "$tmp/index" 2>/dev/null && grep -qF 'v=detail-r4.1-update' "$tmp/index";then ready=1;break;fi
 fi
 sleep 1
done
((ready))||die 'Panel hasil upgrade belum sehat; rollback otomatis.'
curl --noproxy '*' -fsS --max-time 5 "$panel/api/andhara-update/health" | "$nodebin" -e 'let s="";process.stdin.on("data",c=>s+=c);process.stdin.on("end",()=>{const d=JSON.parse(s);if(!d.ok||d.version!=="detail-r4.1.0")process.exit(1)})' || die 'Endpoint updater belum sehat.' 
# Enable the narrowly scoped restart broker only after the updated panel passes health.
bash "$tmp/updater/bootstrap.sh" "$app" "$service" "$account" "$nodebin" "$port" || die 'Bootstrap updater gagal; source panel dipulihkan.'
stopped=0
echo 'ANDHARAACS DETAIL R4.1 BERHASIL. Ctrl+F5, buka Pembaruan di kiri bawah.' 
echo "Backup source: $backup"
