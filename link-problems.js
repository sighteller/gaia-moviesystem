import {problemConfirmation} from './availability-core.js?v=20261211availability';
import {isConfirmKey} from './remote-input.js?v=20261211remote179';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safe=x=>{try{const u=new URL(x);return ['http:','https:'].includes(u.protocol)?u.href:''}catch{return ''}};
export function reportLinkButton(titleId,platformId,selectionId='',sessionId=''){
 return '<button type="button" class="danger-btn report-link" data-report-title="'+esc(titleId)+'" data-report-platform="'+esc(platformId)+'" data-report-selection="'+esc(selectionId)+'" data-report-session="'+esc(sessionId)+'">Segnala un problema</button>';
}
export function initLinkProblems({app,state,call,deviceId,topbar,loadData,onReported,onRetryStarted,onHome}){
 let sending=false,report=null;
 function close(){if(sending)return;app.querySelector('[data-overlay="link-report"]')?.remove();report=null;}
 function panel(body){
  app.querySelector('[data-overlay="link-report"]')?.remove();
  app.insertAdjacentHTML('beforeend','<div class="platform-panel" data-overlay="link-report"><section class="platform-box" role="dialog" aria-modal="true" aria-labelledby="link-report-heading"><h2 id="link-report-heading">Segnala un problema</h2>'+body+'<p data-report-status role="status"></p><button class="ghost-btn" type="button" data-action="close-link-report">Annulla</button></section></div>');
  app.querySelector('[data-overlay="link-report"] button')?.focus();
 }
 function choose(button){
  const titleId=button.dataset.reportTitle,platformId=button.dataset.reportPlatform,link=state.links.find(l=>l.title_id===titleId&&l.platform_id===platformId);
  if(!link?.url)return;
  report={titleId,platformId,expectedUrl:link.url,selectionId:button.dataset.reportSelection||null,sessionId:button.dataset.reportSession||state.session?.id||null,requestId:crypto.randomUUID()};
  const name=state.platforms.find(p=>p.id===platformId)?.name||'questa piattaforma';
  panel('<p>'+esc(name)+'</p><div class="report-reasons"><button class="danger-btn" type="button" data-report-reason="unavailable">Film non più disponibile</button><button class="danger-btn" type="button" data-report-reason="broken">Link sbagliato o non funzionante</button></div>');
 }
 function confirm(reason){
  if(!report)return;report.reason=reason;
  const name=state.platforms.find(p=>p.id===report.platformId)?.name||'questa piattaforma';
  panel('<p>'+esc(problemConfirmation(reason,name))+'</p><button class="danger-btn" type="button" data-report-confirm>Conferma segnalazione</button>');
 }
 async function send(){
  if(sending||!report)return;sending=true;
  const button=app.querySelector('[data-report-confirm]');button.disabled=true;
  try{
   const result=await call('reportLink',{...report,deviceId:deviceId()});
   await loadData();sending=false;close();await onReported(result);
  }catch(error){const status=app.querySelector('[data-report-status]');if(status)status.textContent=error.message||'Segnalazione non inviata: riprova.';}
  finally{sending=false;if(button?.isConnected)button.disabled=false;}
 }
 function showRetry(retry){
  state.platformRetry=retry;
  const title=retry.title||state.titles.find(t=>t.id===retry.titleId)||{name:'Il film scelto'};
  const links=state.links.filter(l=>l.title_id===retry.titleId&&l.active!==false&&safe(l.url));
  app.innerHTML='<div class="shell">'+topbar()+'<section class="hero-center platform-retry-screen" tabindex="-1"><div class="empty choice-result"><h1>'+esc(title.name)+'</h1><h2>Scegli un’altra piattaforma</h2><p>Il link segnalato è stato nascosto e conservato nel catalogo.</p><div class="platform-list">'+links.map((l,i)=>'<div class="platform-choice"><a class="platform-option" href="'+esc(safe(l.url))+'" target="_blank" rel="noopener noreferrer" data-retry-platform="'+esc(l.platform_id)+'">'+esc(state.platforms.find(p=>p.id===l.platform_id)?.name||'Piattaforma')+' <kbd>'+(i+1)+'</kbd></a></div>').join('')+'</div>'+(!links.length?'<p>Nessun altro collegamento disponibile per questo titolo.</p>':'')+'<p data-retry-status role="status"></p><button class="ghost-btn" type="button" data-abandon-retry>Torna a Gaia</button></div></section></div>';
  app.querySelector('.platform-retry-screen')?.focus();
 }
 async function switchTo(button){
  if(sending){return;}sending=true;
  try{await call('switchPlatform',{deviceId:deviceId(),selectionId:state.platformRetry.id,platformId:button.dataset.retryPlatform});state.platformRetry=null;await onRetryStarted();}
  catch(error){const status=app.querySelector('[data-retry-status]');if(status)status.textContent=error.message||'Cambio piattaforma non riuscito.';}
  finally{sending=false;}
 }
 async function abandon(){
  if(sending)return;sending=true;
  try{await call('abandonPlatformRetry',{deviceId:deviceId(),selectionId:state.platformRetry.id});state.platformRetry=null;onHome();}
  catch(error){const status=app.querySelector('[data-retry-status]');if(status)status.textContent=error.message;}
  finally{sending=false;}
 }
 app.addEventListener('click',e=>{
  const button=e.target.closest('button,a');if(!button)return;
  if(button.hasAttribute('data-report-title')){e.preventDefault();choose(button);}
  else if(button.dataset.action==='close-link-report')close();
  else if(button.dataset.reportReason)confirm(button.dataset.reportReason);
  else if(button.hasAttribute('data-report-confirm'))send();
  else if(button.hasAttribute('data-retry-platform')){if(sending){e.preventDefault();return;}switchTo(button);}
  else if(button.hasAttribute('data-abandon-retry'))abandon();
 });
 document.addEventListener('keydown',e=>{
  const screen=app.querySelector('.platform-retry-screen');
  if(!screen||e.target.closest('.topbar,input,textarea,select')||app.querySelector('[data-overlay]'))return;
  const buttons=[...screen.querySelectorAll('[data-retry-platform]')];
  if(/^[1-5]$/.test(e.key)){const b=buttons[Number(e.key)-1];if(b){e.preventDefault();if(!e.repeat)b.click();}return;}
  if(['ArrowLeft','ArrowRight','ArrowDown'].includes(e.key)&&buttons.length){e.preventDefault();const i=buttons.indexOf(document.activeElement);buttons[(i<0?0:(i+(e.key==='ArrowLeft'?-1:1)+buttons.length)%buttons.length)].focus();return;}
  if(isConfirmKey(e)&&!e.target.closest('button,a')&&buttons.length){e.preventDefault();if(!e.repeat)buttons[0].click();}
 });
 return {showRetry};
}
