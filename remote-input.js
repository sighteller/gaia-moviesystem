// Browser Enter and TV remote DPAD-center/OK, without treating ordinary letter keys as confirmations.
export function isConfirmKey(event){
 return ['Enter','Select','Accept','OK'].includes(event.key)||event.code==='NumpadEnter'||
  (['Unidentified','',undefined].includes(event.key)&&[13,23,66].includes(event.keyCode))||event.keyCode===23;
}
