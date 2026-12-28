# Monitoring MikroTik — pilot RC12.5 / Detail R4.1.4

Open **Dasbor → Monitoring MikroTik → Tambah router**. Enter the router's
management IPv4 address and a dedicated RouterOS group with only the **read**
and **api** policies. Do not use a full-access administrator account. Restrict
the RouterOS service and firewall to the AndharaACS host or a trusted management
network. API SSL (8729) verifies the certificate using the system trust store or
an explicitly provided CA; the certificate must match the router IP. Ordinary
API (8728) is unencrypted and must only be used on a trusted management network.

## Pilot scope

- Up to 8 routers; local encrypted credential storage; no secret returned by
  monitoring endpoints. Admin-only, no arbitrary commands, no router writes.
- RouterOS resource, available sensors, non-dynamic interface counters and
  rate history (up to 24 samples in memory), PPPoE and Hotspot active session
  counts and up to 120 displayed rows, latest 120 log entries excluding
  debug/packet/raw and common secret-bearing messages.
- Router polling is serialized, nominally 30 seconds per router after collection;
  detailed lists are refreshed no more frequently than 60 seconds. Failed
  connections and CPU at or above 80% back off. Missing data is not claimed
  to be zero or live.
- No persistent traffic history, syslog receiver, queue monitoring, SFP
  diagnostics, subscriber correlation, or routing-protocol dashboard yet.
- Intended for RouterOS 6.43+ and 7, IPv4 and default API ports. Actual device
  compatibility and resource usage must be confirmed in the pilot.

These are signed deltas for the previous compatible versions, Universal
RC12.4 and existing internal Detail R4.1.3. Updating the panel does not change
GenieACS, MikroTik configuration, existing ONT data or licensing.

## Universal RC12.6

Port API can be entered manually (1–65535). The initial values are 8728 for
API and 8729 for API SSL; select the transport that matches RouterOS. For an
existing router, choose **Lihat detail → Edit koneksi**, enter the new port
and password, then **Uji koneksi & simpan**. The previous connection settings
are preserved if the test fails. Editing only changes the local monitoring
configuration, never the router configuration. Existing Detail R4.1.4
installations must complete their prior update before a new Detail R4 delta
is published.
