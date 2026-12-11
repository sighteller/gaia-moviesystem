# Selection upgrades
- Daniel Tiger (TMDb TV 40050) and Peppa Pig (TMDb TV 12225) each allow two selections per Europe/Rome calendar day. Counts include interrupted selections, are shared across a recommendation subject's devices and survive recommendation epoch changes. Episodes count under their parent series.
- Catalog editing and history remain unchanged. The public selection catalog exposes only blocked title IDs; the count RPC is service-only. Recommendations, Scopri, search and final inserts enforce eligibility. A transaction lock protects concurrent limited selections.
- Full duration persistently dismisses viewing; 80% still marks presumed completion without dismissing early. Explicit interruption keeps the prior 50% wrong-choice rule.
- Manual Guarda skips Sei sicura and keeps the existing limited/unlimited choice. Video retains confirmation and unlimited choice. Multiple platforms remain manual.
- Remote Enter, Select, Accept, OK and recognized DPAD-center codes explicitly activate focused controls once; native default activation is prevented.
- Validation: rollback-only SQL tests for both devices, subject separation, third rejection, day rollover and expiry; recommendation tests and in-memory UI tests. No real Gaia selections are added.
