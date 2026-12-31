# Universal RC12.7 — FiberHome HG6145D2 PPPoE

The model's observed WANPPPConnection.ConnectionType is PPPoE_Routed, with
PossibleConnectionTypes empty. The panel now recognizes this case for the
exact FiberHome profile and model, using the observed type without speculative
fallback for other firmware or explicitly incompatible advertised modes.

A unique already allocated PPP slot can be completed during Add WAN only
after refreshing and proving it is disabled, has an empty service, name,
username and LAN binding, VLAN zero, no active IP and no sibling connection.
Ambiguous or populated slots are refused rather than duplicated or deleted.
The existing TR-069/VoIP WAN is never selected for configuration or removal.
Mode is verified before writing the WAN configuration; enable is the last step.
After activation, readable PPPoE settings are verified; the write-only
password and real Internet connectivity cannot be confirmed by cache alone.

This signed delta is for Universal RC12.6. Detail R4 releases are unchanged.
