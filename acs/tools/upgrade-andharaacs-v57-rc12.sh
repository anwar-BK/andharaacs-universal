#!/usr/bin/env bash
# ANDHARAACS RC12: LAN Layer 3 + scoped Summon; update panel files only.
set -Eeuo pipefail
umask 077
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"
die(){ printf 'BATAL: %s\n' "$*" >&2;exit 1; }
mode=apply
service=''
requested=''
case "${1:-}" in
 --validate-source) [[ $# == 2 ]]||die 'Gunakan --validate-source DIR';mode=validate;requested=$(realpath "$2");;
 --service) [[ $# == 2 && $2 =~ ^[a-zA-Z0-9_.@-]+\.service$ ]]||die 'Gunakan --service nama.service';service=$2;;
 '') :;;
 *) die 'Gunakan tanpa argumen atau --service nama.service';;
esac
tmp=$(mktemp -d)
files=(zak-v53-safety.mjs public/index.html public/assets/index-BIwpXSQ6.js andhara-lan-layer3.mjs lan-ui-bridge.mjs)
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
ANDHARA_RC12_PAYLOAD
(cd "$tmp" && sha256sum -c SHA256SUMS)
source_dir(){
 local wd
 wd=$(systemctl show "$1" -p WorkingDirectory --value) || return 1
 [[ $wd == /* && $wd != / && -d $wd && -f $wd/zak-v53-safety.mjs && -f $wd/server.js && -f $wd/universal-engine.mjs && -f $wd/public/assets/index-BIwpXSQ6.js ]]||return 1
 realpath "$wd"
}
prepare(){
 mkdir -p "$tmp/staged"
 "$nodebin" "$tmp/tools/prepare-lan-rc12.mjs" "$app" "$tmp/staged"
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
flock -n 9||die 'Upgrade RC12 lain sedang berlangsung.'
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
[[ -f $app/.env && ! -L $app/.env ]]||die 'Setup panel belum selesai.'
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
  if curl --noproxy '*' -fsS --max-time 4 "$u/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'Aurora Teal • V5.7 RC' "$tmp/served";then panel=$u;break 2;fi
 done
done
[[ -n $panel ]]||die 'Panel lokal tidak dapat diverifikasi. Tidak ada perubahan.'
echo "Panel: $service ($panel)"
install -d -m 0700 /var/backups/andharaacs-rc12
backup=$(mktemp -d /var/backups/andharaacs-rc12/backup-XXXXXXXX)
echo 'Source panel saja yang diubah; database, lisensi, konfigurasi engine dan ONT tetap utuh.'
stopped=1
systemctl stop "$service"
# Re-check the files under the same installed version, after service stop.
prepare
for p in "${files[@]}";do
 if [[ -e $app/$p ]];then mkdir -p "$backup/$(dirname "$p")";cp -a -- "$app/$p" "$backup/$p";fi
done
touched=1
for p in "${files[@]}";do
 ref="$app/server.js";[[ ! -f $app/$p ]]||ref="$app/$p"
 copy_atomic "$tmp/staged/$p" "$app/$p" "$ref"||die "Gagal memperbarui $p"
done
systemctl start "$service"
ready=0
for ((i=0;i<50;i++));do
 if systemctl is-active --quiet "$service" && curl --noproxy '*' -fsS --max-time 4 "$panel/assets/index-BIwpXSQ6.js?verify=$RANDOM" -o "$tmp/served" 2>/dev/null && grep -qF 'function andharaLanLayer3RC12(' "$tmp/served" && grep -qF 'Aurora Teal • V5.7 RC12' "$tmp/served";then
  http=$(curl --noproxy '*' -sS --max-time 4 -o "$tmp/health.json" -w '%{http_code}' "$panel/api/andhara-lan/rc12-health-no-auth" 2>/dev/null||true)
  if [[ $http == 401 || $http == 402 || $http == 403 ]] && curl --noproxy '*' -fsS --max-time 4 "$panel/index.html?verify=$RANDOM" -o "$tmp/index" 2>/dev/null && grep -qF 'v=5.7-rc12-lan-layer3' "$tmp/index";then ready=1;break;fi
 fi
 sleep 1
done
((ready))||die 'Panel hasil upgrade belum sehat; rollback otomatis.'
stopped=0
echo 'ANDHARAACS V5.7 RC12 BERHASIL. Buka Detail perangkat, lalu Ctrl+F5.'
echo "Backup source: $backup"
