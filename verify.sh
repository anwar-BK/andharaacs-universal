#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
(cd "$root/acs"; node --test tests/*.test.mjs tests/*.test.cjs)
for f in "$root/install.sh" "$root/acs/install.sh" "$root/acs/installer/bootstrap-lib.sh" "$root/acs/installer/hardware-lib.sh" "$root/acs/installer/native-stb.sh" "$root/acs/installer/ping-permission.sh" "$root/acs/tools/upgrade-andhara-ping-r1-fix3.sh" "$root/acs/tools/upgrade-andhara-notifikasi-r1.sh" "$root/acs/tools/upgrade-andhara-system-r1.sh" "$root/acs/tools/upgrade-andhara-full-akses-r1.sh" "$root/acs/tools/upgrade-andhara-easy-install-r1.sh" "$root/acs/tools/backup-panel.sh"; do bash -n "$f"; done

for f in "$root/acs/tools/upgrade-andharaacs-v57-rc12.1.sh" "$root/acs/updater/bootstrap.sh" "$root/acs/updater/supervisor.sh"; do bash -n "$f"; done
