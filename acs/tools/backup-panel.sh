#!/usr/bin/env bash
# Backup this candidate PANEL only, not GenieACS or customer devices.
set -Eeuo pipefail
umask 077
[[ $EUID == 0 ]] || { echo 'Jalankan sebagai root.' >&2; exit 1; }
ROOT=/opt/andharaacs-v57-lab
SERVICE=andharaacs-v57-lab.service
DEST=${1:-/var/backups/andharaacs-panel}
[[ -d "$ROOT" && ! -L "$ROOT" && "$DEST" = /* ]] || { echo 'Panel kandidat tidak ditemukan atau path backup tidak valid.' >&2; exit 1; }
[[ $(systemctl show "$SERVICE" -p WorkingDirectory --value) == "$ROOT" ]] || { echo 'Service bukan instalasi ini; dibatalkan.' >&2; exit 1; }
mkdir -p -m 700 "$DEST"
[[ ! -L "$DEST" && $(stat -c '%u:%a' "$DEST") == 0:700 ]] || { echo 'Direktori backup harus root:0700 dan bukan symlink.' >&2; exit 1; }
exec 9>/run/lock/andharaacs-v57-lab-backup.lock
flock -n 9 || { echo 'Backup lain sedang berlangsung.' >&2; exit 1; }
active=0; tmp=''
cleanup(){ local rc=$?; trap - EXIT; if [[ -n "$tmp" ]]; then rm -f -- "$tmp"; fi; if ((active)); then systemctl start "$SERVICE" || rc=1; fi; exit "$rc"; }
trap cleanup EXIT
if systemctl is-active --quiet "$SERVICE"; then active=1; systemctl stop "$SERVICE"; fi
files=()
for name in .env database.sqlite database.sqlite-wal database.sqlite-shm engine-settings.json auto-cr-state.json installer-profile.json device-management-review.json license-installation.id license.token license-public.pem license-center-public.pem license-v2-state; do
 if [[ -e "$ROOT/$name" ]]; then [[ ! -L "$ROOT/$name" ]] || { echo "State symlink terlarang: $name" >&2; exit 1; }; files+=("$name"); fi
done
((${#files[@]})) || { echo 'Belum ada state untuk dicadangkan.'; exit 1; }
tmp=$(mktemp "$DEST/.backup-XXXXXXXX")
tar -C "$ROOT" -czf "$tmp" "${files[@]}"
tar -tzf "$tmp" >/dev/null
out="$DEST/andharaacs-panel-$(date +%Y%m%d-%H%M%S)-$(basename "$tmp" | cut -d- -f2).tar.gz"
mv -T -- "$tmp" "$out"; tmp=''
echo "Backup privat: $out"
echo 'Simpan dengan aman. Isinya dapat mengandung password, token dan konfigurasi pelanggan.'
