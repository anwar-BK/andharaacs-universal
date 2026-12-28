#!/usr/bin/env bash
# ANDHARAACS Universal RC12: one entrypoint, two fully provisioned installation modes.
# Run on a new Linux server/VM; never upgrades or removes an existing ACS.
set -Eeuo pipefail
umask 022
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
source "$ROOT/acs/installer/bootstrap-lib.sh"
source "$ROOT/acs/installer/hardware-lib.sh"
CORE="$ROOT/acs/install.sh"
MODE=''; PORT=2997; CWMP=''; ACCESS=lan; EXTRA=''; PING_CIDRS=''; PLAN=0; PROFILE=auto; LEGACY=0
help(){
 cat <<'HELP'
AndharaACS Universal V5.7 RC12.1 (kandidat LAB)
  sudo bash install.sh                   # otomatis Panel Only jika GenieACS lokal terdeteksi
  sudo bash install.sh --mode full       # auto pilih IP CWMP jika satu IP LAN
  sudo bash install.sh --mode panel-only # hanya panel, tanpa Docker/engine baru
Tambahan:
  --profile auto|stb|standard   Full: STB 1 GB / Standard 2 GB
  --allow-legacy-stb     persetujuan eksplisit MongoDB 4.4 EOL (LAB saja)
  --cwmp-bind IP_SERVER   Full: IP lokal untuk ONT, jika perlu pilih manual
  --panel-port 2997       ubah port panel
  --panel-access lan|loopback
  --panel-cidrs CIDR,CIDR  subnet admin tambahan, bukan 0.0.0.0/0
  --ping-cidrs CIDR,CIDR   subnet TR-069 yang boleh dipantau (opsional)
  --plan                 cek konfigurasi tanpa mengubah server
Dependency otomatis untuk server baru Ubuntu/Debian/Armbian x86_64/aarch64.
STB 1 GB perlu swap aktif; Standard minimal 2 GB. Profil masih kandidat LAB.
License Center di server terpisah; setup admin dan lisensi tetap diperlukan.
HELP
}
while (($#)); do
 case "$1" in
  --profile) (($#>=2))||die 'profil diperlukan'; PROFILE=$2; shift 2;;
  --allow-legacy-stb) LEGACY=1; shift;;
  --mode) (($#>=2))||die 'mode diperlukan'; MODE=$2; shift 2;;
  --panel-port) (($#>=2))||die 'port diperlukan'; PORT=$2; shift 2;;
  --cwmp-bind) (($#>=2))||die 'IP CWMP diperlukan'; CWMP=$2; [[ -n $CWMP ]]||die 'IP kosong'; shift 2;;
  --panel-access) (($#>=2))||die 'akses panel diperlukan'; ACCESS=$2; shift 2;;
  --panel-cidrs) (($#>=2))||die 'CIDR diperlukan'; EXTRA=$2; [[ -n $EXTRA ]]||die 'CIDR kosong'; shift 2;;
  --ping-cidrs) (($#>=2))||die 'CIDR TR-069 diperlukan'; PING_CIDRS=$2; [[ -n $PING_CIDRS ]]||die 'CIDR TR-069 kosong'; shift 2;;
  --plan) PLAN=1; shift;;
  --help|-h) help; exit 0;;
  *) die "Opsi tidak diketahui: $1";;
 esac
done
if [[ -z $MODE ]]; then
 if ((PLAN)); then MODE=panel-only
 elif command -v curl >/dev/null && command -v python3 >/dev/null &&
      curl --noproxy '*' -fsS --max-time 3 'http://127.0.0.1:7557/devices?limit=1&projection=_id' |
        python3 -c 'import json,sys; a=json.load(sys.stdin); sys.exit(not (isinstance(a,list) and len(a)<=1 and all(isinstance(x,dict) and isinstance(x.get("_id"),str) for x in a)))' 2>/dev/null;then
  MODE=panel-only
  echo 'GenieACS lokal terdeteksi. Memasang Panel Only otomatis; engine dan ONT existing tidak diubah.'
 elif [[ -t 0 ]]; then
  printf '\n==========================================\n  ANDHARAACS UNIVERSAL — V5.7 RC12.1\n==========================================\n  1. Full Installation (STB 1 GB / Server 2 GB; otomatis)\n  2. Panel Only (GenieACS existing)\n  0. Batal\n'
  read -r -p 'Pilih mode [1/2/0]: ' choice
  case $choice in 1) MODE=full;; 2) MODE=panel-only;; 0) exit 0;; *) die 'Pilihan tidak valid.';; esac
 else
  die 'Pilih --mode full atau --mode panel-only pada instalasi noninteraktif.'
 fi
fi
case $MODE in panel-only|auto) CORE_MODE=auto;; local|external|full) CORE_MODE=$MODE;; *) die 'Mode tidak valid.';; esac
if [[ -n $CWMP ]] && ! is_ipv4 "$CWMP"; then die "IP CWMP tidak valid."; fi
[[ $PROFILE =~ ^(auto|stb|standard)$ ]] || die 'Profil tidak valid.'
if [[ $CORE_MODE != full && ( $PROFILE != auto || $LEGACY == 1 ) ]]; then die 'Profil hanya berlaku pada Full Installation.'; fi
if [[ $PROFILE == standard && $LEGACY == 1 ]]; then die 'Standard tidak boleh memakai MongoDB legacy.'; fi
if [[ $CORE_MODE != full && -n $CWMP ]]; then die '--cwmp-bind hanya untuk Full Installation.'; fi
args=(--mode "$CORE_MODE" --panel-port "$PORT" --panel-access "$ACCESS")
[[ -z $EXTRA ]] || args+=(--panel-cidrs "$EXTRA")
[[ -z $PING_CIDRS ]] || args+=(--ping-cidrs "$PING_CIDRS")
[[ -z $CWMP ]] || args+=(--cwmp-bind "$CWMP")
if [[ $CORE_MODE == full ]]; then args+=(--profile "$PROFILE"); fi
if ((LEGACY)); then args+=(--allow-legacy-stb); fi
# Validate every underlying option before apt, filesystem, or service operations.
preview=$(bash "$CORE" "${args[@]}" --plan) || die 'Parameter installer tidak valid.'
if ((PLAN)); then
 if [[ $CORE_MODE == full && -z $CWMP ]]; then preview=${preview/cwmp-bind=127.0.0.1/cwmp-bind=auto-LAN}; fi
 printf '%s\n' "$preview"
 if [[ $CORE_MODE == full ]]; then echo 'Dependency: Node 22, paket dasar, Docker/Compose, GenieACS + MongoDB (jika belum tersedia).'; echo 'Profil: Standard 2 GB; STB ARM64 1 GB dengan swap aktif. Legacy EOL hanya LAB.'; else echo 'Dependency: Node 22, paket dasar, panel npm; Docker tidak dipasang.'; fi
 exit 0
fi
for f in acs/package-lock.json acs/launcher.mjs acs/installer/engine/compose.yaml acs/installer/engine/compose-stb.yaml acs/installer/native-stb.sh; do [[ -f "$ROOT/$f" ]] || die "Paket tidak lengkap: $f"; done
[[ $EUID == 0 ]] || die 'Jalankan sudo bash install.sh'
[[ -d /run/systemd/system ]] || die 'Jalankan pada Linux dengan systemd, bukan container tanpa systemd.'
[[ -f /etc/os-release ]] || die 'OS tidak dikenal.'
. /etc/os-release
OS_SUITE=${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}
OS_NAME=$(docker_os_base "${ID:-}" "${ID_LIKE:-}" "$OS_SUITE") || die 'Gunakan Ubuntu/Debian atau Armbian berbasis Debian/Ubuntu yang dikenal.'
[[ $OS_SUITE =~ ^[a-z][a-z0-9-]+$ ]] || die 'Codename sistem tidak valid.'
ARCH=$(node_dist_arch "$(uname -m)") || die 'Arsitektur harus x86_64 atau aarch64.'
APP=/opt/andharaacs-v57-lab
ENGINE=/opt/andharaacs-v57-lab-engine
SERVICE=andharaacs-v57-lab.service
ACCOUNT=andharaacs-v57-lab
RUNTIME=/opt/andharaacs-runtime/node22
command -v flock >/dev/null || die 'flock tidak tersedia; pastikan menggunakan instalasi Linux standar.'
exec 8>/run/lock/andharaacs-v57-bootstrap.lock
flock -n 8 || die 'Ada installer ANDHARAACS lain berjalan.'
for p in "$APP" "$ENGINE" "/etc/systemd/system/$SERVICE"; do [[ ! -e $p && ! -L $p ]] || die "Instalasi sudah ada ($p); tidak ditimpa. RC12 bukan updater."; done
! getent passwd "$ACCOUNT" >/dev/null || die 'Akun service sudah ada; periksa instalasi sebelumnya.'
[[ $(systemctl show "$SERVICE" -p LoadState --value) == not-found ]] || die 'Service ANDHARAACS sudah terdaftar.'
early_ports(){
 local p listeners
 command -v ss >/dev/null || return 0
 for p in "$PORT" "$@"; do
  listeners=$(ss -H -ltn "sport = :$p") || die 'Gagal membaca listener TCP.'
  [[ -z $listeners ]] || die "Port $p sudah dipakai; tidak menghentikan aplikasi lain."
 done
}
early_full(){
 [[ $PORT != 7547 && $PORT != 7557 && $PORT != 7567 && $PORT != 27017 ]] || die 'Port panel konflik dengan engine.'
 early_ports 7547 7557 7567 27017
 local hardware units
 hardware=$(read_full_hardware "$PROFILE") || die "$hardware"
 read -r RESOLVED_PROFILE MONGO_KIND CACHE_GB ENGINE_HEAP PANEL_HEAP <<< "$hardware"
 if [[ $RESOLVED_PROFILE == stb ]]; then
  for unit in cwmp nbi fs; do
   [[ $(systemctl show "andharaacs-v57-lab-$unit.service" -p LoadState --value) == not-found && ! -e /etc/systemd/system/andharaacs-v57-lab-$unit.service && ! -L /etc/systemd/system/andharaacs-v57-lab-$unit.service ]] || die "Service native STB sudah ada ($unit)."
  done
  ! getent passwd andharaacs-v57-lab-acs >/dev/null || die 'Akun engine STB sudah ada.'
  ! getent group andharaacs-v57-lab-acs >/dev/null || die 'Grup engine STB sudah ada.'
 fi
 units=$(systemctl list-unit-files --type=service --no-legend --no-pager) || die 'Gagal membaca service.'
 if grep -iEq '(^|[-_])(genieacs|mongod|mongodb|zakandhra-acs|andhara-acs)' <<<"$units"; then die 'GenieACS/MongoDB lain terdeteksi; gunakan Panel Only atau server baru.'; fi
 if command -v pgrep >/dev/null && pgrep -f '(^|/)(genieacs-(cwmp|nbi|fs|ui)|mongod)( |$)' >/dev/null; then die 'Proses ACS/MongoDB lain terdeteksi.'; fi
 if command -v docker >/dev/null; then
  docker_local_safe || die 'Docker harus daemon lokal versi 28+; Docker existing tidak diganti otomatis.'
  docker info >/dev/null 2>&1 || die 'Docker existing tidak aktif/bermasalah; tidak distart otomatis agar tidak mengubah container lain.'
  local containers
  containers=$(docker ps -a --format '{{.Names}} {{.Image}}') || die 'Gagal memeriksa container.'
  if grep -iEq 'genieacs|mongo|andharaacs-v57-lab' <<<"$containers"; then die 'Container ACS/MongoDB existing terdeteksi; pilih Panel Only.'; fi
  docker compose version >/dev/null 2>&1 || die 'Docker existing belum mempunyai Compose v2; perbaiki tanpa mengganti engine existing.'
 else
  local pkg
  for pkg in docker.io docker-ce docker-ce-cli containerd containerd.io runc podman-docker moby-engine; do
   if pkg_present "$pkg"; then die "Paket container existing ($pkg) terdeteksi. Tidak akan dihapus atau diganti."; fi
  done
  for p in /var/lib/docker /var/lib/containerd /etc/docker /etc/containerd; do
   [[ ! -e $p ]] || die "State container existing ($p) terdeteksi. Tidak akan diadopsi."
  done
 fi
}
if [[ $CORE_MODE == full ]]; then
 early_full
 say "Profil terdeteksi: $RESOLVED_PROFILE (MongoDB $MONGO_KIND, cache $CACHE_GB GB)."
 if [[ $MONGO_KIND == legacy ]]; then
  echo 'PERINGATAN: ARM lama menggunakan MongoDB 4.4.18 yang EOL, hanya untuk LAB lokal. Tidak untuk produksi/Internet.'
  if ((!LEGACY)); then
   [[ -t 0 ]] || die 'Legacy STB memerlukan persetujuan eksplisit --allow-legacy-stb.'
   read -r -p 'Lanjutkan LAB legacy? [y/N]: ' answer
   [[ $answer == y || $answer == Y ]] || die 'Legacy STB dibatalkan.'
   LEGACY=1; args+=(--allow-legacy-stb)
  fi
 fi
else early_ports; fi
say 'Memeriksa dependency dasar. Tidak menjalankan apt upgrade atau menghapus paket.'
mapfile -t missing < <(missing_packages ca-certificates curl xz-utils tar coreutils util-linux iproute2 iputils-ping procps passwd libc-bin build-essential python3 unzip)
if ((${#missing[@]})); then
 export DEBIAN_FRONTEND=noninteractive
 apt-get update
 apt-get install -y --no-install-recommends --no-remove "${missing[@]}"
fi
# Recheck after iproute2 installation and before downloading runtime/engine.
if [[ $CORE_MODE == full ]]; then
 early_full
 if [[ -z $CWMP ]]; then
  iplist=$(ip -4 -o addr show scope global)
  mapfile -t candidates < <(printf '%s\n' "$iplist" | cwmp_candidates)
  if ((${#candidates[@]}==1)); then CWMP=${candidates[0]}; say "IP CWMP otomatis: $CWMP."
  else
   mapfile -t allips < <(printf '%s\n' "$iplist" | all_global_addresses)
   ((${#allips[@]})) || die 'Tidak ada IP IPv4 lokal aktif.'
   if [[ ! -t 0 ]]; then die "IP CWMP ambigu. Gunakan --cwmp-bind salah satu IP server: ${allips[*]}"; fi
   echo 'Pilih IP lokal server untuk CWMP (yang dapat dijangkau ONT):'
   select addr in "${allips[@]}"; do [[ -n $addr ]] || die 'Pilihan IP tidak valid.'; CWMP=$addr; break; done
  fi
  args+=(--cwmp-bind "$CWMP")
 fi
 if [[ $MONGO_KIND == legacy && $CWMP != 127.0.0.1 ]] && ! is_private_ipv4 "$CWMP"; then die 'Legacy STB hanya boleh memakai IP privat lokal untuk CWMP.'; fi
 # Never use a guessed address or a wildcard for CWMP.
 if [[ $CWMP != 127.0.0.1 ]]; then
  ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1 | grep -Fx -- "$CWMP" >/dev/null || die "CWMP bind bukan IP aktual server: $CWMP"
 fi
else early_ports; fi
select_runtime "$RUNTIME" "$ARCH"
if [[ $CORE_MODE == full ]]; then
 if command -v docker >/dev/null; then
  say 'Docker Engine + Compose v2 existing kompatibel; dipakai tanpa perubahan.'
 else
  say 'Menyiapkan Docker Engine dan Compose v2 dari repository resmi Docker.'
  # Refuse to overwrite another Docker repository or conflicting key. Own previous
  # attempt is accepted only if its config contents match exactly.
  SOURCE=/etc/apt/sources.list.d/andhara-docker.sources
  KEY=/etc/apt/keyrings/andhara-docker.asc
  [[ ! -L $SOURCE && ! -L $KEY ]] || die 'Sumber atau key Docker berupa symlink.'
  for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do
   [[ -f $f && $f != "$SOURCE" ]] || continue
   if grep -Fq 'download.docker.com/linux/' "$f"; then die "Repo Docker lain terdeteksi ($f); tidak mengubahnya."; fi
  done
  install -d -m 0755 /etc/apt/keyrings
  tempkey=$(mktemp /etc/apt/keyrings/.andhara-key-XXXXXXXX)
  if ! fetch_https "https://download.docker.com/linux/$OS_NAME/gpg" "$tempkey"; then rm -f -- "$tempkey"; die 'Download public key Docker gagal.'; fi
  if ! grep -q '^-----BEGIN PGP PUBLIC KEY BLOCK-----' "$tempkey"; then rm -f -- "$tempkey"; die 'Public key Docker bukan format yang diharapkan.'; fi
  if [[ -e $KEY ]]; then cmp -s "$KEY" "$tempkey" || { rm -f -- "$tempkey"; die 'Public key Docker sebelumnya berbeda; review sebelum mengganti.'; }; rm -f -- "$tempkey"
  else chmod 0644 "$tempkey"; mv -T -n "$tempkey" "$KEY"; [[ ! -e $tempkey ]] || die 'Key Docker muncul saat instalasi.'; fi
  expected=$(printf 'Types: deb\nURIs: https://download.docker.com/linux/%s\nSuites: %s\nComponents: stable\nArchitectures: %s\nSigned-By: %s\n' "$OS_NAME" "$OS_SUITE" "$(dpkg --print-architecture)" "$KEY")
  if [[ -e $SOURCE ]]; then [[ $(cat "$SOURCE") == "$expected" ]] || die 'Konfigurasi repository tidak sesuai; tidak ditimpa.'
  else (set -o noclobber; printf '%s\n' "$expected" > "$SOURCE"); fi
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y --no-install-recommends --no-remove docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker.service
  ready=0
  for ((i=0;i<20;i++)); do if docker info >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
  ((ready)) || die 'Docker belum siap. Periksa journal Docker.'
  docker compose version
  docker_local_safe || die 'Docker lokal versi 28+ diperlukan.'
 fi
fi
say 'Dependency siap. Memulai pemasangan AndharaACS (tidak ada konfigurasi ONT yang dikirim).'
exec bash "$CORE" "${args[@]}"
