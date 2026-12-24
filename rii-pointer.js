// Rii mouse interception suspended: preserve all native pointer and keyboard events.
export function riiPointerEnabled(){return false;}
export function setRiiPointerEnabled(){try{localStorage.removeItem('gaia_rii_pointer_confirm');}catch{}}
export function initRiiPointer(){setRiiPointerEnabled();return {dispose(){}};}
