# Private camera session recordings

## Status and activation
The client, recording queue and protected gaia-recordings Edge Function are implemented. Recording stays OFF until a device is paired successfully with the private Drive bridge. Updating code in this repository does not update the Google Apps Script deployment. Google consent and the new device key still need to be configured by the account owner.

## One-time setup
1. Open the existing Gaia Notifiche Apps Script project using the sender account. Preserve its existing script properties.
2. Replace Code.gs with integrations/gmail/Code.gs and appsscript.json with integrations/gmail/appsscript.json. The mail bridge continues to accept the existing version 1 and version 2 notifications.
3. Add GAIA_RECORDINGS_FOLDER_ID to Script Properties using the private recordings folder ID supplied by the owner. Never commit the folder ID, Google deployment URL, device key or existing bridge secret.
4. Run initialiseGaiaRecordings and complete Google's Drive and trigger authorization. This creates a separate GAIA_RECORDINGS_DEVICE_KEY property and an hourly cleanup trigger. Do not publish or send the key in chat.
5. Update the existing web-app deployment to the new version, keeping its URL and owner unchanged. The existing GMAIL_BRIDGE_URL and GMAIL_BRIDGE_SECRET in Supabase remain unchanged.
6. In Supabase Edge Function Secrets add GAIA_RECORDINGS_DEVICE_KEY with the value generated in Script Properties.
7. On Gaia's PC open Settings > Registrazioni webcam, paste the same device key and click Collega e verifica Drive. Only a successful private-folder and cleanup check enables recording.
8. Test a short real webcam session, then verify its video and JSON sidecar in Drive. This final private upload requires the owner setup; it has not been claimed as tested before activation.

Google's Apps Script Drive service requires the drive scope for the chosen account. Code confines creation and cleanup to the configured private folder. The browser never receives the Gmail bridge signing secret, a Google OAuth token or Supabase service-role credentials. The separate device key is stored in this site's browser data and sent over HTTPS only to gaia-recordings. Clearing site data removes pairing.

## Behavior
When paired and enabled, switching on webcam mode requests both video and microphone. A denied microphone prevents recording; ordinary webcam selection can continue without an audio recording. An indicator shows when recording is active. Switching off webcam, confirming the final film, a disconnected microphone, disabling recording or leaving the page stops the recorder.

Each session is stored as independently playable video blocks of about one minute to limit memory use and avoid losing the entire session on interruption. MediaRecorder uses VP8/Opus WebM when available, with MP4 fallback. Existing recognition frames and selection timing are unchanged. Each block has a JSON sidecar with timestamps, offered options, spoken questions, recognized signal samples and decisions. No auto-training or facial identification is performed.

A temporary IndexedDB queue stores chunks while recording and pending upload. Confirmed Drive uploads remove their local chunks. Failed uploads remain queued and retry on the next launch, when the network returns, or from Settings. Capture stops if queued data exceeds 120 MiB or a block exceeds the 8 MiB upload cap. Unexpected page closure can lose the last uncommitted second; previously persisted chunks are recovered and explicitly marked incomplete. Recoverability and playback of a truncated container are browser dependent.

## Retention and deletion
The Drive bridge checks every hour for expired Gaia files, ten days after the session began. It permanently deletes only tagged Gaia video blocks and sidecars inside the configured folder. Unrelated files are preserved. An expired session folder is removed only when empty. Google scheduling, authorization, quotas and connectivity can delay a cleanup run; failures must be monitored in Apps Script executions. No deletion trigger is active merely because this repository was published.

Local queue expiry is checked on app startup and upload attempts. Browser data cannot be physically purged while the browser is closed; local recovery data is discarded at the next access after expiry. This is separate from the server-side Drive cleanup.

## Verification
Eleven Node tests cover video+audio requirements, final-block flush, timestamps, short-block rotation, rapid restart, authentication, origin checks, HMAC compatibility, validation, expiry, failed upload retention, concurrent queue arrival, legacy email compatibility and scoped cleanup. A real browser MediaRecorder test used a synthetic canvas and a silent audio track: a 119378-byte WebM played to its end without error, and persisted chunks recovered after simulated interruption. Expired test clips were removed. Test data was cleared. No physical camera, private speech or live Drive video was captured for these tests.

References: https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder ; https://developers.google.com/apps-script/reference/drive/folder ; https://developers.google.com/drive/api/reference/rest/v3/files/delete ; https://developers.google.com/apps-script/guides/triggers/installable .
