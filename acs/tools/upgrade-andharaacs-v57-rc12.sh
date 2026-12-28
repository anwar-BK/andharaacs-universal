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
