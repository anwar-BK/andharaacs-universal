# AndharaACS ICMP Ping R1

- Desktop table and mobile cards display Ping (ms); device detail shows ACS-to-ONT latency with target IP and sample age.
- Visible list rows refresh approximately every 5 seconds; a visible detail approximately every 2 seconds. No active-tab requirement on ACS Inform; however probes require a valid recent Inform (within 10 minutes). Hidden tabs and unmounted rows stop requesting new probes.
- Read-only administration API, uses only the configured NBI inventory and literal IPv4 ConnectionRequestURL as the target. Does not create any CWMP tasks, change the ONT, or restart GenieACS. Ping timeout does not mean the device is offline.
- A shared cache, maximum four simultaneous ICMP probes and bounded pending queue prevent per-browser multiplication of ping processes. NBI inventory caches for 15 seconds, max 5,000 devices per inventory; large inventories fail closed instead of assuming unique IPs.
- No fabricated latency; timeout, unreachable, missing IP, ambiguous/duplicate management IP, stale Inform, permission and unavailable states are distinguished. No IPv6/hostname probing in R1.
- Scope: set `ACS_PING_CIDRS` as comma-separated network ranges for known routed ONT management IPs. Without it, explicit ACS management ranges are used; if ACS permits all, the default is RFC1918 and CGNAT only. Do not configure public ranges unless they are the operator's own ONT management network. The current server/NBI/CWMP literal addresses and special-use addresses are excluded. Management URL IP can differ from the WAN IP displayed in the list.
- Requires Linux iputils-ping and permission for the panel user to send ICMP. No automatic capability or sysctl changes. If ICMP is restricted, show "Izin ping"; if ONT ignores ICMP, show timeout.
- The UI bridge checks exact compiled bundle anchors; an unfamiliar UI is not patched. The native R4 updater is separate from the full installer.
- Automated verification uses simulated ICMP outputs and mock inventories; actual production routing/permissions and browser rendering must be checked on the live installation.
