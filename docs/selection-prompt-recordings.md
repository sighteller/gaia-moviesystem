# Selection prompt recordings

26 user-provided recordings: Cartoni, Musical, Film lungo, Episodi, Speciali, Raccolta completa, and Stagione 1–20. Uploaded to assets/audio/prompts as M4A files, preserving AAC audio packets without re-encoding. An initial codec-configuration packet, when present, is stored as decoder configuration rather than treated as an audio frame.

Manual keyboard prompts and webcam offers use the same mapping. Existing greetings, confirmations and title recordings remain unchanged. The catalog checks a series root's audio only: individual seasons and episodes do not require title recordings.

Run tests/prompt-recordings.test.mjs and tests/series-catalog.test.mjs with Node. Validate browser media loading and playback before publishing.
