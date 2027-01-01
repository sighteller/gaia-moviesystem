// Settings navigation: keep existing editors mounted while their detail panels are hidden.
import {isConfirmKey,cancelRemoteLearning} from './remote-input.js?v=settings1';

const icons={
 camera:'<rect x="3" y="6" width="12" height="12" rx="3"/><path d="m15 10 6-4v12l-6-4"/>',
 remote:'<path d="M7 6h10c3 0 4 3 5 9 .5 4-2 5-4 3l-3-3H9l-3 3c-2 2-4.5 1-4-3 1-6 2-9 5-9Z"/><path d="M7 9v5m-2.5-2.5h5m5-1.5h.01m3 3h.01"/>',
 catalog:'<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="4" height="18" rx="1"/><path d="m15 4 4-1 4 17-4 1z"/>',
 stats:'<rect x="3" y="10" width="4" height="11" rx="1" fill="currentColor" stroke="none"/><rect x="10" y="3" width="4" height="18" rx="1" fill="currentColor" stroke="none"/><rect x="17" y="7" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
 model:'<path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M8 10h.01m8-.01h.01M8 15q4 4 8 0"/>',
 history:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v6l4 2"/>',
 play:'<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m10 8 6 4-6 4z" fill="var(--gaia-surface)" stroke="none"/>',
 quote:'<path d="M4 5h7v7H7q0 4-3 6m10-13h7v7h-4q0 4-3 6"/>',
 sync:'<path d="M20 7a9 9 0 0 0-15-2L2 8m0-5v5h5m-3 9a9 9 0 0 0 15 2l3-3m0 5v-5h-5"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',back:'<path d="m15 5-7 7 7 7"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>'
};
const svg=name=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';

export const SETTINGS_SECTIONS=[
 {id:'camera',title:'Videocamera',icon:'camera',items:[
  {id:'model',title:'Modello di riconoscimento',description:'Gestisci il modello attivo',icon:'model'},
  {id:'recordings',title:'Registrazioni',description:'Configurazione e collegamento Drive',icon:'camera'},
  {id:'review',title:'Revisione sessioni',description:'Rivedi e annota le risposte',icon:'history',href:'sessioni.html'},
  {id:'test',title:'Test riconoscimento',description:'Verifica il modello con un video',icon:'play',href:'camera-test.html'}
 ]},
 {id:'remote',title:'Telecomando',icon:'remote',items:[
  {id:'binding',title:'Pulsante di conferma',description:'Associa o ripristina il comando di conferma',icon:'remote'}
 ]},
 {id:'catalog',title:'Catalogo',icon:'catalog',items:[
  {id:'titles',title:'Catalogo completo',description:'Gestisci titoli, copertine e piattaforme',icon:'catalog',href:'disponibilita.html'},
  {id:'quotes',title:'Citazioni dei film',description:'Gestisci le frasi dei titoli',icon:'quote',href:'citazioni.html'},
  {id:'jellyfin',title:'Catalogo Jellyfin',description:'Controlla e aggiorna la sincronizzazione',icon:'sync'}
 ]},
 {id:'stats',title:'Statistiche',icon:'stats',items:[
  {id:'algorithm',title:'Classifica algoritmo',description:'Punteggi e andamento dei titoli',icon:'stats'},
  {id:'favorites',title:'Film più scelti',description:'Le preferenze nei diversi periodi',icon:'history'}
 ]}
];
const sectionFor=id=>SETTINGS_SECTIONS.find(section=>section.items.some(item=>item.id===id));
const itemMarkup=item=>{
 const content=svg(item.icon)+'<span class="settings-card-copy"><strong>'+item.title+'</strong><span>'+item.description+'</span></span>'+svg('chevron');
 return item.href?'<a class="settings-card" href="'+item.href+'">'+content+'</a>':'<button type="button" class="settings-card" data-settings-item="'+item.id+'">'+content+'</button>';
};
const isVisible=el=>!el.disabled&&!el.closest('[hidden],[inert]')&&el.getClientRects().length>0;
const focusable=root=>[...root.querySelectorAll('button,a[href],input,select,textarea,summary,[tabindex="0"]')].filter(isVisible);
const focus=el=>{if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'nearest',inline:'nearest'});}};

export function mountSettingsUI(app,{initial='',mountDetail={},onClose=()=>{}}={}){
 if(app.querySelector('[data-overlay]'))return;
 const previousFocus=document.activeElement;
 const background=[...app.children].filter(el=>!el.inert);
 app.insertAdjacentHTML('beforeend',`<div class="platform-panel settings-overlay" data-overlay="settings"><section class="settings-box" role="dialog" aria-modal="true" aria-labelledby="settings-heading">
 <header class="settings-header"><span class="settings-brand">Gaia.</span><button type="button" class="settings-close" data-action="close-settings" aria-label="Chiudi impostazioni">${svg('close')}</button></header>
 <h2 id="settings-heading">Impostazioni</h2><div class="settings-layout">
 <nav class="settings-nav" aria-label="Sezioni impostazioni">${SETTINGS_SECTIONS.map(s=>`<button type="button" class="settings-nav-item" data-settings-section="${s.id}" aria-controls="settings-list-${s.id}" aria-pressed="false">${svg(s.icon)}<span>${s.title}</span></button>`).join('')}</nav>
 <div class="settings-content">${SETTINGS_SECTIONS.map(s=>`<section class="settings-section" id="settings-list-${s.id}" data-settings-list="${s.id}" hidden><h3>${s.title}</h3><div class="settings-cards">${s.items.map(itemMarkup).join('')}</div></section>`).join('')}
 ${SETTINGS_SECTIONS.flatMap(s=>s.items.filter(item=>!item.href).map(item=>`<section class="settings-detail" data-settings-detail="${item.id}" hidden><button type="button" class="settings-back" data-settings-back>${svg('back')}<span>${s.title}</span></button><h3>${item.title}</h3><div class="settings-detail-body"></div></section>`)).join('')}</div>
 </div></section></div>`);
 const overlay=app.querySelector('[data-overlay="settings"]');
 background.forEach(el=>el.inert=true);
 const box=overlay.querySelector('.settings-box');
 const nav=id=>overlay.querySelector('[data-settings-section="'+id+'"]');
 const list=id=>overlay.querySelector('[data-settings-list="'+id+'"]');
 const detail=id=>overlay.querySelector('[data-settings-detail="'+id+'"]');
 const mounted=new Set();let selected='camera',opened='';
 function showSection(id,moveFocus=true){
  if(!nav(id))return;
  if(opened==='binding')cancelRemoteLearning(detail('binding'));
  selected=id;opened='';
  overlay.querySelectorAll('[data-settings-section]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.settingsSection===id)));
  overlay.querySelectorAll('[data-settings-list]').forEach(p=>p.hidden=p.dataset.settingsList!==id);
  overlay.querySelectorAll('[data-settings-detail]').forEach(p=>p.hidden=true);
  box.scrollTop=0;if(moveFocus)focus(nav(id));
 }
 function showDetail(id){
  const section=sectionFor(id),panel=detail(id);if(!section||!panel)return;
  showSection(section.id,false);opened=id;list(section.id).hidden=true;panel.hidden=false;
  if(!mounted.has(id)){mountDetail[id]?.(panel.querySelector('.settings-detail-body'));mounted.add(id);}
  focus(panel.querySelector('[data-settings-back]'));
 }
 function back(){
  if(!opened){close();return;}
  const id=opened;showSection(selected,false);focus(list(selected).querySelector('[data-settings-item="'+id+'"]'));
 }
 function close(){
  cancelRemoteLearning(overlay);overlay.remove();background.forEach(el=>el.inert=false);onClose();
  focus(previousFocus?.isConnected&&previousFocus!==document.body?previousFocus:app.querySelector('[data-action="settings"]'));
 }
 overlay.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(button?.matches('[data-action="close-settings"]')){e.stopPropagation();close();}
  else if(button?.hasAttribute('data-settings-section'))showSection(button.dataset.settingsSection);
  else if(button?.hasAttribute('data-settings-item'))showDetail(button.dataset.settingsItem);
  else if(button?.hasAttribute('data-settings-back'))back();
 });
 overlay.settingsBack=back;
 showSection(SETTINGS_SECTIONS.some(s=>s.id===initial)?initial:'camera',false);
 if(sectionFor(initial)&&detail(initial))showDetail(initial);
 else focus(nav(selected));
 return {overlay,close,back};
}

// Called before the general app keyboard handler, so no key can change a film behind settings.
export function handleSettingsKeyboard(e,overlay){
 const current=document.activeElement,editable=current?.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,select,[contenteditable="true"]');
 const consume=()=>{e.preventDefault();e.stopImmediatePropagation();};
 const controls=focusable(overlay),activeNav=overlay.querySelector('[data-settings-section][aria-pressed="true"]');
 const navs=focusable(overlay.querySelector('.settings-nav')),content=focusable(overlay.querySelector('.settings-content'));
 const close=overlay.querySelector('[data-action="close-settings"]');
 if(e.key==='Escape'||(e.key==='Backspace'&&!editable)){consume();if(!e.repeat)overlay.settingsBack();return;}
 if(e.key==='Tab'&&controls.length){
  const i=controls.indexOf(current);consume();focus(controls[(i<0?(e.shiftKey?controls.length-1:0):(i+(e.shiftKey?-1:1)+controls.length)%controls.length)]);return;
 }
 if(editable)return;
 if(isConfirmKey(e)&&current?.matches('button,a[href],summary,input')){consume();if(!e.repeat&&!current.disabled)current.click();return;}
 if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
 consume();const onNav=navs.includes(current),onContent=content.includes(current);
 if(e.key==='ArrowRight'){if(onNav){if(current!==activeNav)current.click();focus(focusable(overlay.querySelector('.settings-content'))[0]||current);}else if(current===close)focus(content[0]||activeNav);return;}
 if(e.key==='ArrowLeft'){if(onContent||current===close)focus(activeNav);return;}
 if(current===close){focus(e.key==='ArrowDown'?activeNav:content.at(-1)||navs.at(-1));return;}
 const group=onNav?navs:content,i=group.indexOf(current),next=i+(e.key==='ArrowDown'?1:-1);
 focus(i<0?activeNav:next<0?close:next>=group.length?group[0]:group[next]);
}
