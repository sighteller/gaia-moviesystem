# Webcam response progress

The bottom feedback bar appears only in webcam mode. It reads CameraChoiceFlow.yesMs and elapsed directly; it does not run an independent decision timer. Sì remains 1.5 seconds of accumulated evidence within the existing 2.5-second window. No/Riposo uses the selected interval, 3 seconds by default.

Spoken questions, calibration, hidden tabs, stale frames and manual pauses show no accumulating response. Uncertain samples do not add Sì time, while the bar reflects the decision engine’s bounded evidence window. Only actual ask/choose/advance events, or a timed option offer, show 100% and the short acquired message. Turning the camera off hides and clears the feedback.

Validation: the 13 existing CameraChoiceFlow cases and 5 new progress cases passed in isolated Node modules. New cases cover the actual counters, uncertain frames, pause/reset behavior, configured No durations, no premature 100%, and acquisition/close lifecycle. Browser preview used simulated signals at 1280×720 and 390×844: readable bottom positioning, no horizontal overflow, acquired state at 100%, and hidden state after stop. The preview does not request camera or microphone access. No physical webcam recognition test was performed for this UI change.
