#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
(cd "$root/acs"; node --test tests/*.test.mjs tests/*.test.cjs)
for f in "$root/install.sh" "$root/acs/install.sh" "$root/acs/installer/bootstrap-lib.sh" "$root/acs/installer/hardware-lib.sh" "$root/acs/installer/native-stb.sh" "$root/acs/tools/backup-panel.sh"; do bash -n "$f"; done
