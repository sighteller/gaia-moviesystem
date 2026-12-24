# Rii Mini i7 on Windows / Chrome

The official manual identifies OK as left mouse click: https://www.riitek.eu/IT/Supporto/RT-MWK07.html

Enable the opt-in Rii profile under Settings > Telecomando. It remains enabled even if the gyro moves. While enabled, left clicks anywhere on the document confirm the focused / preselected control; hover cannot steal category selection. Disable the profile to use a conventional mouse. Right clicks and modified clicks remain native. Text editing remains native. Enter remains supported.

Fallback targets include intro, categories, mode, movie stage, platform retry, first platform and viewing controls. No selection is finalized by testing this module.

Home / BrowserHome events received by the page activate Gaia's home button. Chrome may consume the hardware Browser Home command before JavaScript receives it. On Windows Chrome set Settings > Appearance > Show Home button > custom address to https://sighteller.github.io/gaia-moviesystem/ . This changes Chrome's own homepage, which the hardware button may use; it requires a real-device test and cannot be changed by this website. https://support.google.com/chrome/answer/95314

Verification: in-memory module tests cover fallback confirmation, focused target, hover isolation, profile off, and BrowserHome navigation. The physical remote must be verified on Windows.
