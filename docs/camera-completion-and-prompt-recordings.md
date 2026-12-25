# Camera completion and pending Jellyfin availability

Camera activation calls onActivate before model/camera setup. The app enables audio only when muted, persists gaia_muted=0 and updates the topbar. It does not call manualPrompt, so no extra greeting overlaps camera instructions. Audio remains available after camera completion, but users can mute it again.

After a camera title is confirmed, finishTitleChoice stops the camera before rendering platform choices. For series this occurs after season confirmation, so the existing yes/no season choice remains usable. Stop releases tracks, the browser recognizer, pending animation and prompt audio, hides the panel and resets evidence. The choiceByCamera flag preserves unlimited mode after stopping; manual choices still ask limited/unlimited. A single platform retains the existing auto-open attempt, multiple platforms require a caregiver. No change to browser autoplay/popup restrictions.

Il castello nel cielo had a valid active Jellyfin link and fulfilled Jellyfin request but active=false and a pending generic request. The link trigger now activates only inactive pending generic requests (excluding rejected Jellyfin requests), while resolving pending Jellyfin requests. The existing title trigger resolves the generic request. A one-off repair activated 17 matched/present titles in this precise state. IDs, manual covers, quotes, history and voluntary archives are unchanged. Archived/no-request and rejected fixtures stay inactive in rollback tests.

Recordings still needed for the new selection screens:
- Musical (suggested recording: Vuoi vedere un musical?)
- Film lungo (Vuoi vedere un film lungo?)
- Episodi (Vuoi vedere degli episodi?)
- Stagione 1 through Stagione 11, one file each, for the currently cached season options; other series may require higher numbers later.
- Speciali
- Raccolta completa

Cartoni now reuses the existing animation recording in both manual and camera paths. A new Vuoi vedere cartoni? recording is optional if the wording should match the new label. The generic Quale stagione vuoi vedere? introduction is optional for future use; the current flow voices individual options. Existing greetings, start, confirmation, platform, watch, repeat/wait, good viewing and four caregiver alerts are already mapped. No missing recording is represented as uploaded: new options fall back to speech synthesis until user files are supplied.

Verification: VM tests cover audio enable/persistence/icon update, no duplicate enable, completion preserving unlimited mode, single-vs-multiple platforms, and real stop resource cleanup using fake tracks. SQL rollback tests cover pending activation and archive/rejection preservation. Confirm public catalog/search for repaired titles after publication.
