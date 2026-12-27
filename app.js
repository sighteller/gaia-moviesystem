import {createCameraRecordings} from './camera-recording.js?v=cumulative-no1';
import {initLinkProblems,reportLinkButton} from './link-problems.js?v=backspace1';
import {isConfirmKey,mountRemoteSettings,initRemoteFallbacks} from './remote-input.js?v=backspace1';
import {createSelectionAudio} from './selection-audio.js?v=selectionaudio1';
import {mountModelSettings} from './model-settings.js?v=20261120shared';
import {startModelSync} from './browser-model-store.js?v=20261120shared';
import {initViewing} from './viewing.js?v=flow1';
import {initMenuKeyboard} from './menu-keyboard.js?v=backspace1';
import {initCameraMode} from './camera-mode.js?v=cumulative-no1';
import {initStatistics} from './statistics.js?v=20261112rankings';
import {initCatalogSearch} from './catalog-search.js?v=backspace1';
import {proposalBadge} from './recommendation-badges.js?v=20261007central';
import {buildSeriesIndex} from './series-catalog.js?v=20261004series';
import { effectiveQuote, standardQuote } from './title-quotes.js?v=20261120audioquotes';
import { recordConsultation, choiceMessageHtml, platformUrl } from './choice-summary.js?v=20261002proposals';
import { mountCoverPicker } from './cover-picker.js?v=20261001i';
import { initFeatures } from './features.js?v=figma-add-title2';
import { mountJellyfinSync } from './jellyfin-sync.js?v=20261002settings';
const API_URL = 'https://mahjewznwqvdgtdjtekc.supabase.co/functions/v1/gaia-api';

initRemoteFallbacks();
const app = document.querySelector('#app');
const state = {
  titles: [], platforms: [], links: [], quotes: [],
  category: null, contentFormat:null, selectedSeason:null, seasonChosen:false, choiceByCamera:false, filteredTitles: [], index: 0, dailyBlockedTitleIds:[],
  selectedPlatformIds: JSON.parse(localStorage.getItem('gaia_platforms') || 'null'),
  muted: localStorage.getItem('gaia_muted') === '1',
  session: null, history: [], confirmPlatform: null, currentAudio: null, navigating:false, pendingMode:null,
  consultation:{titleIds:[],steps:0,lastTitleId:null}, proposalEntries:[],shownIds:new Set(),shownPromise:null,shownSignature:null,recommendationMode:'test'
};

const selectionAudio=createSelectionAudio({isMuted:()=>state.muted,onPlayback:audio=>{state.currentAudio=audio;},allowSpeech:()=>!cameraMode.isActive()});
const choiceAlertAudio=createSelectionAudio({isMuted:()=>state.muted});
for(const event of ['pointerdown','keydown'])document.addEventListener(event,()=>{selectionAudio.unlock();choiceAlertAudio.unlock();},{capture:true});
function manualPrompt(){
 if(cameraMode.isActive())return;
 if(app.querySelector('.intro-screen'))selectionAudio.speak('Ciao Gaia! Che film vediamo oggi?');
 else if(app.querySelector('.platform-list'))selectionAudio.speak('Dove lo guardiamo?');
 else if(app.querySelector('.movie-stage[data-confirming]'))selectionAudio.speak('Sei sicura?');
 else if(app.querySelector('.movie-stage'))playAudio(currentTitle());
 else {const category=app.querySelector('.category-card.preselected h2');if(category)selectionAudio.speak(category.textContent);}
}

const verificationDevice=new URL(location.href).searchParams.get('verifyDevice');
function deviceId() {
  if(verificationDevice)return verificationDevice;
  let id = localStorage.getItem('gaia_device_id');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('gaia_device_id', id); }
  return id;
}

async function call(action, payload = {}) {
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, payload })
  });
  const data = await r.json();
  if (!r.ok || data.error) throw new Error(data.error || 'Errore API');
  return data;
}

function escapeHtml(x) { return String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function svgIcon(paths) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`; }
function logo() { return `<button class="brand" data-action="home" aria-label="Home"><img src="assets/gaia-logo.svg" alt="Gaia · Movie System" width="235" height="30"></button>`; }
function muteButton() { return `<button class="icon-btn ${state.muted?'active':''}" data-action="mute" aria-label="${state.muted?'Attiva audio':'Disattiva audio'}" aria-pressed="${state.muted}">${svgIcon('<path d="M11 5 6 9H3v6h3l5 4z"/>'+(state.muted?'<path d="m16 9 5 6m0-6-5 6"/>':'<path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>'))}</button>`; }
function platformFiltersActive(){return state.platforms.some(p=>!state.selectedPlatformIds?.includes(p.id));}
function syncFilterIndicator(){const active=platformFiltersActive();app.querySelectorAll('[data-action="filters"]').forEach(b=>{b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});}
function topbar() { return `<div class="topbar">${logo()}<div class="small-actions"><button class="icon-btn" data-action="catalog-search" aria-label="Cerca nel catalogo" title="Cerca nel catalogo">${svgIcon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>')}</button><button class="ghost-btn ${platformFiltersActive()?'active':''}" data-action="filters" aria-pressed="${platformFiltersActive()}">Filtri</button><button class="ghost-btn discover-btn" data-action="discover"><svg viewBox="0 0 40.13 40.93" fill="currentColor" aria-hidden="true"><path d="M27.24,28.04c-.23.91-.89,1.44-1.71,1.46-.75.02-1.61-.42-1.82-1.27-1.42-5.79-5.94-10.31-11.72-11.73-.82-.2-1.26-1.05-1.25-1.77s.5-1.52,1.31-1.71c5.72-1.38,10.18-5.79,11.59-11.53C23.86.59,24.54,0,25.43,0s1.59.57,1.81,1.46c1.38,5.64,5.68,10.06,11.32,11.47.91.23,1.5.79,1.57,1.71.06.81-.44,1.67-1.34,1.89-5.67,1.43-10.1,5.76-11.55,11.5Z"/><path d="M10.9,40.11c-.14.58-.74.85-1.18.82-.55-.04-1.01-.39-1.16-.97-.95-3.74-3.82-6.64-7.57-7.61C.37,32.18,0,31.74,0,31.14c0-.65.43-1.05,1.08-1.23,3.73-.98,6.55-3.86,7.48-7.6.15-.59.57-.97,1.14-.99s1.09.33,1.24.96c.94,3.8,3.83,6.69,7.61,7.67.51.13.88.55.95,1s-.14,1.15-.7,1.28c-3.9.96-6.93,3.91-7.92,7.87Z"/></svg><span>Scopri</span></button><button class="icon-btn add-title-btn" data-action="add-title" aria-label="Aggiungi titolo" title="Aggiungi titolo">${svgIcon('<path d="M12 5v14M5 12h14"/>')}</button><button class="icon-btn" data-action="stats" aria-label="Statistiche">${svgIcon('<path d="M4 20V10m8 10V4m8 16v-7M2 20h20"/>')}</button>${muteButton()}<button class="icon-btn" data-action="camera" aria-label="Attiva webcam" title="Modalità webcam" aria-pressed="false">${svgIcon('<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3z"/>')}</button><button class="icon-btn" data-action="settings" aria-label="Impostazioni" title="Impostazioni">${svgIcon('<g transform="translate(1 1)"><path d="m9.2 3-.6 2.1-1.8 1-2.2-.5-1.8 3.1 1.6 1.6v2.1l-1.6 1.6 1.8 3.1 2.2-.5 1.8 1 .6 2.1h3.6l.6-2.1 1.8-1 2.2.5 1.8-3.1-1.6-1.6v-2.1l1.6-1.6-1.8-3.1-2.2.5-1.8-1-.6-2.1z"/><circle cx="11" cy="11" r="3"/></g>')}</button></div></div>`; }

async function loadData() {
  const data = await call('catalog',{deviceId:deviceId()});
  state.dailyBlockedTitleIds=data.dailyBlockedTitleIds||[];
  homeRanking=Array.isArray(data.homePosters?.titleIds)?data.homePosters.titleIds.slice(0,5):[];
  const titles = data.titles || [];
  const seriesIndex = buildSeriesIndex(titles);
  state.titles = titles.filter(t => !seriesIndex.parents.has(t.id));
  preloadHomePosters();
  state.quotes = []; // Shared catalog quotes are authoritative; legacy drafts can be recovered in Citazioni.
  state.platforms = (data.platforms || []).filter(p => ['jellyfin','netflix','disney-plus','prime-video','rai-play'].includes(p.slug));
  const allowedIds = new Set(state.platforms.map(p=>p.id));
  if (Array.isArray(state.selectedPlatformIds)) state.selectedPlatformIds=state.selectedPlatformIds.filter(id=>allowedIds.has(id));
  state.links = data.links || [];
  if (!Array.isArray(state.selectedPlatformIds) || !state.selectedPlatformIds.length) {
    state.selectedPlatformIds = state.platforms.map(p => p.id);
    savePlatformFilter();
  }
}

function savePlatformFilter(){ localStorage.setItem('gaia_platforms', JSON.stringify(state.selectedPlatformIds)); syncFilterIndicator(); }

let viewingCheck=null, viewingReturnPending=false;
async function checkInterruptedViewing() {
  if(savingChoice){viewingReturnPending=true;return;}
  if(viewingCheck)return viewingCheck;
  viewingCheck=viewingController.refresh();
  try{return await viewingCheck;}finally{viewingCheck=null;}
}
function handleViewingReturn(){
  if(document.visibilityState==='visible')checkInterruptedViewing().catch(console.error);
}
window.addEventListener('focus',handleViewingReturn);
document.addEventListener('visibilitychange',handleViewingReturn);

async function resumeSessionIfAny() {
  const { session } = await call('resume', { deviceId: deviceId() });
  if (!session) return false;
  state.session = session;
  state.history = session.navigation_history || [];
  state.category = session.category;
  state.contentFormat=session.content_format||null;
  state.selectedPlatformIds = session.enabled_platform_ids || state.selectedPlatformIds;
  buildFilteredTitles();
  const idx = state.filteredTitles.findIndex(t => t.id === session.current_title_id);
  state.index = idx >= 0 ? idx : 0;
  renderMovie();
  return true;
}

let homeRanking=[];
const homePreloads=new Map();
function homeThumbnail(value){
  try{
    const url=new URL(value);
    if(url.hostname==='image.tmdb.org'&&url.pathname.startsWith('/t/p/original/'))url.pathname=url.pathname.replace('/t/p/original/','/t/p/w342/');
    return url.href;
  }catch{return value;}
}
function homeFilms(){
  const byId=new Map(state.titles.map(t=>[t.id,t]));
  return homeRanking.map(id=>byId.get(id)).filter(t=>t&&t.active!==false&&t.media_type==='movie'&&/^https:\/\//.test(titleImage(t))).slice(0,5);
}
function preloadHomePosters(){
  const urls=homeFilms().map(t=>homeThumbnail(titleImage(t)));
  for(const url of homePreloads.keys())if(!urls.includes(url))homePreloads.delete(url);
  for(const url of urls){if(homePreloads.has(url))continue;const image=new Image();image.decoding='async';image.fetchPriority='high';image.src=url;homePreloads.set(url,image);}
}
function homeCarousel(){
  const films=homeFilms();
  return `<div class="home-carousel" data-count="${films.length}" style="--poster-count:${films.length||1}" aria-hidden="true">${films.map((t,i)=>`<div class="home-carousel-card" style="--slot:${i}"><img src="${escapeHtml(homeThumbnail(titleImage(t)))}" alt="" draggable="false" decoding="async" fetchpriority="high"></div>`).join('')}</div>`;
}

function renderIntro(){
  choiceAlertAudio.stop();
  if(state.platformRetry){linkProblems.showRetry(state.platformRetry);return;}
  if(viewingController.isActive()){viewingController.show();return;}
  menuKeyboard.reset();
  state.category=null;state.session=null;state.contentFormat=null;state.selectedSeason=null;state.seasonChosen=false;state.choiceByCamera=false;
  if(state.currentAudio){state.currentAudio.pause();state.currentAudio=null;}
  app.innerHTML=`<div class="shell">${topbar()}<section class="intro-screen"><h1 class="intro-greeting"><span data-typewriter>Ciao Gaia!</span><span class="intro-question"><span data-typewriter>che</span>${homeCarousel()}<span data-typewriter>film</span></span><span data-typewriter>vediamo oggi?</span></h1><button class="intro-start" data-action="categories">Cominciamo <svg class="return-glyph" aria-hidden="true" viewBox="0 0 20.35 16.2"><path fill="currentColor" d="M6.07,16.2L0,10.23l6.07-5.97v11.94ZM4.13,11.68v-2.89h16.16v2.89H4.13ZM12.6,2.93V0h7.69v2.93h-7.69ZM17.46,11.68V0h2.89v11.68h-2.89Z"/></svg></button></section></div>`;
  manualPrompt();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    let delay=0;
    app.querySelectorAll('[data-typewriter]').forEach(line=>{
      const text=line.textContent;
      line.innerHTML=`<span class="typing-space" aria-hidden="true">${text}</span><span class="typing-text">${[...text].map((char,i)=>`<span style="animation-delay:${delay+i*45}ms">${char===' '?'&nbsp;':char}</span>`).join('')}</span>`;
      delay+=text.length*45+100;
    });
  }
}

function renderCategories(selectedCategory='film'){
  choiceAlertAudio.stop();
  menuKeyboard.reset();
  state.category = null; state.session = null; state.contentFormat=null;state.selectedSeason=null;state.seasonChosen=false;state.choiceByCamera=false;
  if (state.currentAudio) { state.currentAudio.pause(); state.currentAudio = null; }
  app.innerHTML = `<div class="shell">${topbar()}<div class="hero-center category-screen"><div class="category-grid categories-three">
    <button class="category-card" data-category="film"><h2>Film</h2><p>Storie con persone reali</p></button>
    <button class="category-card" data-category="animation"><h2>Cartoni</h2><p>Film e serie animate</p></button>
    <button class="category-card" data-category="musical"><h2>Musical</h2><p>I musical scelti per Gaia</p></button>
  </div></div></div>`;
  chooseCategory(app.querySelector(`[data-category="${['film','animation','musical'].includes(selectedCategory)?selectedCategory:'film'}"]`),true);
}

function renderFormats(category=state.category){
  selectionAudio.stop();menuKeyboard.reset();state.category=category;state.session=null;state.selectedSeason=null;state.seasonChosen=false;state.choiceByCamera=false;
  app.innerHTML=`<div class="shell">${topbar()}<section class="hero-center format-screen"><div><h1 class="step-heading">Film lungo o episodi?</h1><div class="category-grid">
   <button class="category-card" data-format="movie"><h2>Film lungo</h2><p>Un film da vedere insieme</p></button>
   <button class="category-card" data-format="series"><h2>Episodi</h2><p>Scegli una serie e la stagione</p></button>
  </div></div></section></div>`;
  chooseCategory(app.querySelector(`[data-format="${state.contentFormat==='series'?'series':'movie'}"]`),true);
}
async function renderSeasons(){
  const title=currentTitle();if(!title||!state.session)return;
  selectionAudio.stop();state.navigating=true;state.selectedSeason=null;state.seasonChosen=false;
  const sessionId=state.session.id;
  app.innerHTML=`<div class="shell">${topbar()}<section class="hero-center season-screen" data-title="${title.id}"><div><h1 class="step-heading">${escapeHtml(title.name)} · Quale stagione?</h1><p class="season-status" role="status">Carico le stagioni…</p><div class="category-grid season-grid"></div></div></section></div>`;
  let seasons=[],warning='';
  try{const response=await fetch('https://mahjewznwqvdgtdjtekc.supabase.co/functions/v1/image-curator',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'seriesSeasons',payload:{titleId:title.id}}),signal:AbortSignal.timeout(18000)});const result=await response.json();if(!response.ok||result.error)throw Error(result.error||'Stagioni non disponibili');seasons=(result.seasons||[]).sort((a,b)=>(a.number===0?Infinity:a.number)-(b.number===0?Infinity:b.number));warning=result.warning||'';}
  catch{warning='Non riesco a recuperare le stagioni. Puoi proseguire con la raccolta completa.';}
  finally{state.navigating=false;}
  const screen=app.querySelector('.season-screen');if(!screen||state.session?.id!==sessionId)return;
  screen.querySelector('.season-status').textContent=warning||(seasons.length?'Scegli qui la stagione. Poi qualcuno la aprirà nella piattaforma.':'Le stagioni di questa raccolta non sono ancora identificate.');
  screen.querySelector('.season-grid').innerHTML=seasons.length?seasons.map(season=>`<button class="category-card" data-season="${season.number}"><h2>${escapeHtml(season.name)}</h2></button>`).join(''):'<button class="category-card" data-season="none"><h2>Raccolta completa</h2><p>Stagione non indicata</p></button>';
  chooseCategory(screen.querySelector('.category-card'),true);
}
function chooseSeason(value){state.selectedSeason=value==='none'?null:Number(value);state.seasonChosen=true;finishTitleChoice();}
function chooseCategory(button,focus=false){
  if(!button)return;
  const changed=!button.classList.contains('preselected');
  document.querySelectorAll('.category-card').forEach(b=>b.classList.toggle('preselected',b===button));
  if(focus){button.focus({preventScroll:true});if(button.closest('.season-screen'))button.scrollIntoView({block:'nearest'});}
  if(changed&&!cameraMode.isActive())selectionAudio.speak(button.querySelector('h2')?.textContent||button.textContent);
}
app.addEventListener('pointermove',e=>{const b=e.target.closest('.category-card');if(b)chooseCategory(b,true);});
app.addEventListener('focusin',e=>{const b=e.target.closest('.category-card');if(b)chooseCategory(b);});

function renderFilters(){
  const chips = state.platforms.map(p => `<button class="chip ${state.selectedPlatformIds.includes(p.id)?'selected':''}" aria-pressed="${state.selectedPlatformIds.includes(p.id)}" data-platform-filter="${p.id}">${escapeHtml(p.name)}</button>`).join('');
  app.insertAdjacentHTML('beforeend', `<div class="platform-panel" data-overlay="filters"><div class="platform-box"><h2>Filtri</h2><p>Mostra solo i titoli disponibili su almeno una delle piattaforme selezionate.</p><div class="chips">${chips}</div><button class="ghost-btn" data-action="close-filters">Fatto</button></div></div>`);
}

function renderSettings(){
  if(app.querySelector('[data-overlay]'))return;
  cameraMode.stop();
  app.insertAdjacentHTML('beforeend', `<div class="platform-panel" data-overlay="settings"><section class="platform-box settings-box" role="dialog" aria-modal="true" aria-labelledby="settings-heading"><h2 id="settings-heading">Impostazioni</h2><div id="remote-settings"></div><div id="camera-model-settings"></div><div id="camera-recording-settings"></div><h3>Revisione sessioni</h3><p>Rivedi le risposte e conserva i dati del movimento.</p><a class="ghost-btn" href="sessioni.html">Rivedi sessioni</a><h3>Catalogo completo</h3><p>Gestisci titoli, copertine, citazioni e piattaforme.</p><a class="ghost-btn" href="disponibilita.html">Gestisci catalogo</a><h3>Citazioni dei film</h3><p>Leggi le frasi scelte, aggiungi quelle che ricordi o usa la frase standard.</p><a class="ghost-btn" href="citazioni.html">Gestisci citazioni</a><div id="jellyfin-sync-panel"></div><button class="ghost-btn" data-action="close-settings">Fatto</button></section></div>`);
  mountRemoteSettings(app.querySelector('#remote-settings'));
  mountModelSettings(app.querySelector('#camera-model-settings'));
  cameraRecordings.mountSettings(app.querySelector('#camera-recording-settings'));
  mountJellyfinSync(app.querySelector('#jellyfin-sync-panel'),loadData);
  app.querySelector('[data-action="close-settings"]').focus({preventScroll:true});
}

function buildFilteredTitles(){
  const allowed = new Set(state.links.filter(l => state.selectedPlatformIds.includes(l.platform_id)).map(l => l.title_id));
  state.filteredTitles = state.titles.filter(t => t.category === state.category && (!state.contentFormat||t.media_type===state.contentFormat) && allowed.has(t.id) && !state.dailyBlockedTitleIds.includes(t.id));
}

async function startSession(category,titleId=null,format=null){
  if(viewingController.isActive()){viewingController.show();return;}
  if(state.navigating)return;
  menuKeyboard.reset();
  state.category=category;state.contentFormat=titleId?(state.titles.find(t=>t.id===titleId)?.media_type||format):format||state.contentFormat;
  state.selectedSeason=null;state.seasonChosen=false;state.choiceByCamera=false;
  state.navigating=true;
  try{
    await loadData();buildFilteredTitles();
    if(!state.filteredTitles.length){renderEmpty();return;}
    if(titleId&&state.dailyBlockedTitleIds.includes(titleId)){renderEmpty();return;}
    const result=await call('recommendationStart',{deviceId:deviceId(),requestId:crypto.randomUUID(),category,format:state.contentFormat||undefined,platformIds:state.selectedPlatformIds,preferredId:titleId});
    if(!result.session||!result.proposal){renderEmpty();return;}
    state.session=result.session;state.recommendationMode=result.mode;state.history=[];
    state.proposalEntries=[result.proposal];state.shownIds=new Set();state.shownPromise=null;state.shownSignature=null;
    state.index=state.filteredTitles.findIndex(t=>t.id===result.proposal.titleId);
    state.consultation={titleIds:[],steps:0,lastTitleId:null};renderMovie();
  }catch(err){console.error(err);app.innerHTML=`<div class="shell">${topbar()}<div class="empty"><h2>Non riesco a preparare i film</h2><button class="primary" data-action="categories">Riprova</button></div></div>`;}
  finally{state.navigating=false;}
}

function ensureShown(){
  const t=currentTitle(),sessionId=state.session?.id;
  const signature=t?.id+'|'+state.history.join(',');
  if(!t||!sessionId||state.shownSignature===signature)return Promise.resolve();
  if(state.shownPromise)return state.shownPromise;
  state.shownPromise=call('recommendationShown',{deviceId:deviceId(),sessionId,titleId:t.id,history:state.history})
    .then(()=>{if(state.session?.id===sessionId){state.shownIds.add(t.id);state.shownSignature=signature;}})
    .finally(()=>{if(state.session?.id===sessionId)state.shownPromise=null;});
  return state.shownPromise;
}
function registerShown(){ensureShown().catch(err=>{console.error(err);const el=app.querySelector('.navigation-status');if(el)el.textContent='Non riesco a registrare la scheda. Riprova con la freccia.';});}

function currentTitle(){ return state.filteredTitles[state.index]; }
function titleImage(t){ return t.dvd_cover_url || t.custom_image_url || t.poster_url || ''; }
app.addEventListener('load',e=>{if(e.target.matches?.('.poster-wrap img')&&e.target.naturalWidth&&e.target.naturalHeight)e.target.parentElement.style.setProperty('--poster-ratio',`${e.target.naturalWidth} / ${e.target.naturalHeight}`);},true);
function renderPoster(t){ const url = titleImage(t); return url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(t.name)}">` : `<div class="poster-placeholder">${escapeHtml(t.name)}</div>`; }

function movieCopy(t){const entry=state.proposalEntries.find(e=>e.titleId===t.id);return `<h1>${escapeHtml(t.name)}</h1><div class="movie-meta">${t.media_type==='series'?'Serie TV':'Film'}${t.release_year?' · '+t.release_year:''}</div>${proposalBadge(entry?.kind)}`;}
function movieNavigation(){return `<div class="navigation-arrows"><button class="ghost-btn arrow-btn" data-action="previous" aria-label="Titolo precedente" ${state.history.length?'':'disabled'}>←</button><button class="ghost-btn arrow-btn" data-action="next" aria-label="No, titolo successivo">→</button></div><button class="watch-btn" data-action="watch">Guarda <span aria-hidden="true">⏎</span></button><p class="navigation-status" role="status"></p>`;}
function renderMovie(){
  const t = currentTitle(); if (!t) return renderEmpty();
  state.consultation=recordConsultation(state.consultation,t.id);
  app.innerHTML = `<div class="shell movie-shell">${topbar()}<div class="movie-stage" tabindex="-1">
    <div class="poster-column"><div class="poster-wrap">${renderPoster(t)}</div><div class="cover-options"></div></div>
    <div class="movie-info"><div class="movie-copy">${movieCopy(t)}</div><div class="movie-navigation">${movieNavigation()}</div></div>
  </div></div>`;
  mountCoverPicker(app.querySelector('.cover-options'),t);
  app.querySelector('.movie-stage').focus({preventScroll:true});
  registerShown();playAudio(t);
}
async function movieMotion(stage,direction,entering){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const parts=[stage.querySelector('.poster-column'),stage.querySelector('.movie-copy')];
  await Promise.all(parts.map((element,i)=>element.animate(
    entering?[{transform:`translateX(${direction*(i?120:240)}px)`,opacity:0},{transform:'translateX(0)',opacity:1}]:[{transform:'translateX(0)',opacity:1},{transform:`translateX(${-direction*(i?90:180)}px)`,opacity:0}],
    {duration:entering?(i?480:420):220,easing:'cubic-bezier(.22,.7,.2,1)',fill:'forwards'}).finished.catch(()=>{})));
}
async function refreshMovie(stage,direction){
  await movieMotion(stage,direction,false);
  if(!stage.isConnected)return;
  const t=currentTitle();
  const posterColumn=stage.querySelector('.poster-column');
  posterColumn.innerHTML=`<div class="poster-wrap">${renderPoster(t)}</div><div class="cover-options"></div>`;
  stage.querySelector('.movie-copy').innerHTML=movieCopy(t);
  stage.querySelector('[data-action="previous"]').disabled=!state.history.length;
  state.consultation=recordConsultation(state.consultation,t.id);
  mountCoverPicker(stage.querySelector('.cover-options'),t);playAudio(t);
  registerShown();
  await movieMotion(stage,direction,true);
  for(const part of [posterColumn,stage.querySelector('.movie-copy')])part.getAnimations().forEach(a=>a.cancel());
}

function playAudio(t){selectionAudio.playTitle(t);}

async function touchSession(titleId=currentTitle()?.id,history=state.history){
  if(!state.session)return;
  await call('touch',{sessionId:state.session.id,currentTitleId:titleId,history});
}
async function changeMovie(direction,recordNo=true){
  if(state.navigating||!state.session||(direction<0&&!state.history.length))return;
  const stage=app.querySelector('.movie-stage');
  const sessionId=state.session.id;
  const button=stage?.querySelector(`[data-action="${direction>0?'next':'previous'}"]`);
  button?.classList.add('navigation-flash');setTimeout(()=>button?.classList.remove('navigation-flash'),600);
  state.navigating=true;stage?.setAttribute('aria-busy','true');stage?.querySelectorAll('.arrow-btn').forEach(b=>b.disabled=true);
  try{
    await ensureShown();
    const history=[...state.history];let index;
    if(direction>0){
      const rejectedId=recordNo?currentTitle().id:null;
      history.push(currentTitle().id);
      const position=state.proposalEntries.findIndex(e=>e.titleId===currentTitle().id)+1;
      const result=await call('recommendationNext',{deviceId:deviceId(),sessionId,position,rejectTitleId:rejectedId});
      const entry=result.proposal;if(!entry)return;
      if(!state.proposalEntries.some(e=>e.titleId===entry.titleId))state.proposalEntries.push(entry);
      index=state.filteredTitles.findIndex(t=>t.id===entry.titleId);
    }else{
      const id=history.pop();index=state.filteredTitles.findIndex(t=>t.id===id);
      if(index<0)return;
      await call('recommendationUnreject',{deviceId:deviceId(),sessionId,titleId:id});
    }
    if(state.session?.id!==sessionId||!stage?.isConnected)return;
    // The display acknowledgement stores actual navigation centrally after rendering.
    if(state.session?.id!==sessionId||!stage.isConnected)return;
    state.history=history;state.index=index;state.selectedSeason=null;state.seasonChosen=false;state.choiceByCamera=false;
    await refreshMovie(stage,direction);
  }catch(err){if(stage?.isConnected)stage.querySelector('.navigation-status').textContent='Non riesco a cambiare titolo. Riprova.';console.error(err);}
  finally{state.navigating=false;if(stage?.isConnected){stage.removeAttribute('aria-busy');stage.querySelector('[data-action="next"]').disabled=false;stage.querySelector('[data-action="previous"]').disabled=!state.history.length;}}
}
function nextMovie(recordNo=true){return changeMovie(1,recordNo);}
function previousMovie(){return changeMovie(-1);}

function availablePlatformsForTitle(t){
  const ids = state.links.filter(l => l.title_id === t.id && state.selectedPlatformIds.includes(l.platform_id)).map(l => l.platform_id);
  return state.platforms.filter(p => ids.includes(p.id));
}

function chooseWatch(){
  if(state.navigating)return;
  return cameraMode.isActive()?renderConfirm():confirmTitleChoice();
}
async function renderConfirm(){
  if(state.navigating)return;
  const stage=app.querySelector('.movie-stage');if(!stage)return;
  if(stage.dataset.confirming)return;
  selectionAudio.stop();
  const watch=stage.querySelector('.watch-btn');
  state.navigating=true;watch?.classList.add('navigation-flash');
  await new Promise(resolve=>setTimeout(resolve,220));
  state.navigating=false;
  if(!stage.isConnected)return;
  stage.dataset.confirming='true';
  stage.querySelector('.movie-navigation').innerHTML='<p class="confirmation-question">Sei sicura?</p><div class="confirm-navigation navigation-arrows"><button class="ghost-btn arrow-btn" data-action="back-to-movie" aria-label="Torna al film">←</button><button class="ghost-btn confirm-btn preselected" data-action="confirm-title">Conferma</button></div>';
  if(!cameraMode.isActive())selectionAudio.speak('Sei sicura?');
}
// Backspace reverses only unfinished choices; never finalizes, rejects or stops playback.
function backSelection(){
  if(savingChoice||state.navigating)return true;
  if(viewingController.isActive()||state.platformRetry)return false;
  if(app.querySelector('.movie-stage[data-confirming]')){cancelConfirm();return true;}
  if(app.querySelector('.platform-list')&&state.session){
    state.pendingMode=null;state.confirmPlatform=null;
    if(cameraMode.isActive()||state.choiceByCamera){state.seasonChosen=false;state.selectedSeason=null;if(currentTitle()?.media_type==='series')renderSeasons();else{renderMovie();renderConfirm();}}else renderMode();
    return true;
  }
  if(app.querySelector('.mode-grid')&&state.session){if(currentTitle()?.media_type==='series'){renderSeasons();}else renderMovie();return true;}
  if(app.querySelector('.season-screen')&&state.session){state.selectedSeason=null;state.seasonChosen=false;renderMovie();return true;}
  if(app.querySelector('.format-screen')){renderCategories(state.category||'film');return true;}
  if(app.querySelector('.movie-stage')){renderFormats(state.category);return true;}
  if(app.querySelector('.category-screen')){renderIntro();return true;}
  if(app.querySelector('.intro-screen'))return true;
  if(state.category&&!state.session){renderFormats(state.category);return true;}
  return false;
}
function cancelConfirm(){
  const stage=app.querySelector('.movie-stage');if(!stage)return;
  delete stage.dataset.confirming;stage.querySelector('.movie-navigation').innerHTML=movieNavigation();
  stage.focus({preventScroll:true});
}
function renderPlatformSummary(mode,savedPlatform=null,announce=true){
  selectionAudio.stop();
  state.pendingMode=mode;
  const t=currentTitle();const ps=availablePlatformsForTitle(t);const count=state.consultation.titleIds.length;
  const link=savedPlatform?state.links.find(l=>l.title_id===t.id&&l.platform_id===savedPlatform.id):null;
  const url=platformUrl(link?.url);
  app.innerHTML=`<div class="shell">${topbar()}<div class="hero-center"><div class="empty choice-result"><h2 class="choice-message">${choiceMessageHtml(count)}</h2><p class="quote-attribution">${escapeHtml(t.name)}${state.selectedSeason!==null?' · '+(state.selectedSeason===0?'Speciali':'Stagione '+state.selectedSeason):''}</p><h3>Dove lo guardiamo?</h3>${!ps.length?'<p>Nessun collegamento disponibile per questo titolo.</p>':''}<div class="platform-list">${ps.map((p,i)=>{const href=platformUrl(state.links.find(l=>l.title_id===t.id&&l.platform_id===p.id)?.url);const chosen=savedPlatform?.id===p.id;const label=`${escapeHtml(p.name)} <kbd>${i+1}</kbd>`;const report=href?reportLinkButton(t.id,p.id,'',state.session?.id||''):'';return href&&(!savedPlatform||chosen)?`<div class="platform-choice"><a class="platform-option ${chosen?'selected':''}" style="display:inline-flex;align-items:center;justify-content:center;text-decoration:none" data-choice-platform="${p.id}" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>${report}</div>`:`<button class="platform-option ${chosen?'selected':''}" data-choice-platform="${p.id}" ${savedPlatform?'disabled':''}>${label}</button>`;}).join('')}</div><p class="choice-status" role="status"></p>${savedPlatform&&!url?'<p>Il collegamento diretto a questa piattaforma non è ancora configurato.</p>':''}<button class="ghost-btn" data-action="home">Torna a Gaia</button></div></div></div>`;
  if(announce)selectionAudio.speak('Dove lo guardiamo?');
}

function renderMode(){
  selectionAudio.stop();
  app.innerHTML = `<div class="shell">${topbar()}<div class="hero-center"><div><h1 style="font-size:clamp(42px,6vw,76px);letter-spacing:-.05em;margin:0 0 28px">Come è avvenuta la scelta?</h1><div class="mode-grid">
    <button class="mode-card preselected" data-mode="unlimited"><h2>Illimitata</h2><p>Nessun limite imposto alla scelta.</p></button>
    <button class="mode-card" data-mode="limited"><h2>Limitata</h2><p>Scelta fra pochi titoli.</p></button>
  </div></div></div></div>`;
}

function activateCameraPlatform(id){
  const button=[...app.querySelectorAll('[data-choice-platform]')].find(b=>b.dataset.choicePlatform===id);
  if(!button||button.disabled||savingChoice)return false;
  if(!platformUrl(button.getAttribute('href'))){
    const status=app.querySelector('.choice-status');
    if(status)status.textContent='Il collegamento a questa piattaforma non è configurato. Puoi aggiungerlo dal catalogo.';
    return false;
  }
  // Use the same link and save handler as a manual choice. Browsers may require a click to allow a new tab.
  button.click();return true;
}
function confirmTitleChoice(){
  if(currentTitle()?.media_type==='series'&&!state.seasonChosen)return renderSeasons();
  return finishTitleChoice();
}
function finishTitleChoice(){
  if(!cameraMode.isActive()&&!state.choiceByCamera){renderMode();return;}
  state.choiceByCamera=true;
  cameraMode.stop('','film-confirmed');
  const platforms=availablePlatformsForTitle(currentTitle());
  renderPlatformSummary('unlimited',null,false);
  choiceAlertAudio.speak('Gaia ha scelto il film! Venite ad aiutarla a farlo partire?','choice-alert');
  const buttons=[...app.querySelectorAll('[data-choice-platform]')];
  if(buttons.length===1)activateCameraPlatform(buttons[0].dataset.choicePlatform);
}

async function finalize(mode){
  const clickedAt=new Date().toISOString();
  await ensureShown();
  const sessionId=state.session.id;
  const t = currentTitle();
  const p = state.platforms.find(x => x.id === state.confirmPlatform);
  const now = new Date();
  const expected = (t.media_type === 'movie' && t.runtime_minutes) ? new Date(now.getTime() + t.runtime_minutes * 60000) : null;
  await call('finalize', {
    central:true,clickedAt,
    sessionId,
    deviceId: deviceId(),
    titleId: t.id,
    seasonNumber:state.selectedSeason,
    platformId: p.id,
    mode,
    expectedEndAt: expected?.toISOString() || null
  });
  if(state.session?.id!==sessionId)return;
  state.session = null;
  await loadData();
  await viewingController.refresh(true);
  if(!choiceAlertAudio.isBusy())selectionAudio.speak('Buona visione!');

}

const renderStats=initStatistics({app,state,call,topbar});

function renderEmpty(){
  app.innerHTML = `<div class="shell">${topbar()}<div class="hero-center"><div class="empty"><h2>Nessun titolo disponibile</h2><p>Modifica il filtro delle piattaforme o scegli un'altra categoria.</p><button class="primary" data-action="categories">Torna alle categorie</button></div></div></div>`;
}

function toggleMute(){
  state.muted = !state.muted;
  localStorage.setItem('gaia_muted', state.muted ? '1' : '0');
  if(state.muted){selectionAudio.stop();choiceAlertAudio.stop();}
  app.querySelectorAll('[data-action="mute"]').forEach(b=>b.outerHTML=muteButton());
  if(cameraMode.isActive())cameraMode.audioChanged();else if(!state.muted)manualPrompt();
}

let savingChoice=false;
app.addEventListener('click', async e => {
  const platform=e.target.closest('[data-choice-platform]');
  if(platform){
    if(savingChoice||platform.disabled){e.preventDefault();return;}
    if(!state.session)return;
    state.confirmPlatform=platform.dataset.choicePlatform;
    savingChoice=true;
    platform.setAttribute('aria-busy','true');
    try{await finalize(state.pendingMode);}catch(err){const status=app.querySelector('.choice-status');if(status)status.textContent='Non riesco a salvare la scelta. Riprova.';console.error(err);}
    finally{savingChoice=false;if(viewingReturnPending){viewingReturnPending=false;handleViewingReturn();}platform.removeAttribute('aria-busy');}
    return;
  }
  const b = e.target.closest('button'); if (!b) return;
  if (b.disabled) return;
  if (b.dataset.action === 'previous') return previousMovie();
  if (b.dataset.action === 'next') return nextMovie(true);
  if (b.dataset.action === 'back-to-movie') return cancelConfirm();
  if (b.dataset.action === 'confirm-title') return confirmTitleChoice();
  if (b.dataset.action === 'home') return renderIntro();
  if (b.dataset.action === 'watch') return chooseWatch();
  if (b.dataset.action === 'mute') return toggleMute();
  if (b.dataset.action === 'settings') return renderSettings();
  if (b.dataset.action === 'close-settings') { app.querySelector('[data-overlay="settings"]')?.remove(); app.querySelector('[data-action="settings"]')?.focus({preventScroll:true}); return; }
  if (b.dataset.action === 'filters') return renderFilters();
  if (b.dataset.action === 'stats') return renderStats();
  if (b.dataset.action === 'close-filters') { document.querySelector('[data-overlay="filters"]')?.remove(); return; }
  if (b.dataset.platformFilter) {
    const id = b.dataset.platformFilter;
    const i = state.selectedPlatformIds.indexOf(id);
    if (i >= 0) state.selectedPlatformIds.splice(i, 1); else state.selectedPlatformIds.push(id);
    savePlatformFilter(); const selected=state.selectedPlatformIds.includes(id);b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected)); return;
  }
  if (b.dataset.category) return renderFormats(b.dataset.category);
  if (b.dataset.format) return startSession(state.category,null,b.dataset.format);
  if (b.dataset.season!==undefined) return chooseSeason(b.dataset.season);
  if (b.dataset.action === 'categories') return renderCategories();
  if(b.dataset.mode)return renderPlatformSummary(b.dataset.mode);

});

for(const event of ['pointerover','focusin'])document.addEventListener(event,e=>{
  const mode=e.target.closest('.mode-card');
  if(mode)app.querySelectorAll('.mode-card').forEach(b=>b.classList.toggle('preselected',b===mode));
});
document.addEventListener('keydown', async e => {
  if(e.target.closest('.camera-panel'))return;
  if(e.key==='Escape'&&app.querySelector('[data-overlay="settings"]')){e.preventDefault();app.querySelector('[data-action="close-settings"]').click();return;}
  if (e.target.closest('input,textarea,select,form')) return;
  if(isConfirmKey(e)){
    const control=e.target.closest('button,a[href]');
    if(control){e.preventDefault();if(!e.repeat&&!control.disabled)control.click();return;}
  }
  if(document.querySelector('.intro-screen')&&!document.querySelector('[data-overlay]')&&(e.code==='Space'||isConfirmKey(e))&&(!e.target.closest('button')||e.target.closest('.intro-start'))){e.preventDefault();if(!e.repeat)renderCategories();return;}
  const categories=[...document.querySelectorAll('.category-card')];
  if(categories.length&&!document.querySelector('[data-overlay]')){
    const selected=categories.findIndex(b=>b.classList.contains('preselected'));
    if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();chooseCategory(categories[(selected+(e.key==='ArrowRight'?1:-1)+categories.length)%categories.length],true);return;}
    if(isConfirmKey(e)&&(e.target.closest('.category-card')||!e.target.closest('button'))){e.preventDefault();categories[Math.max(selected,0)].click();return;}
  }
  const modes=[...app.querySelectorAll('.mode-card')];
  if(modes.length&&!app.querySelector('[data-overlay]')){
    const selected=Math.max(0,modes.findIndex(b=>b.classList.contains('preselected')));
    if(['ArrowRight','ArrowLeft'].includes(e.key)){
      e.preventDefault();const next=modes[(selected+1)%modes.length];
      modes.forEach(b=>b.classList.toggle('preselected',b===next));next.focus({preventScroll:true});return;
    }
    if(isConfirmKey(e)&&!e.target.closest('button:not(.mode-card)')){e.preventDefault();modes[selected].click();return;}
  }
  if(/^[1-5]$/.test(e.key)&&!app.querySelector('[data-overlay]')){
    const platform=app.querySelectorAll('[data-choice-platform]')[Number(e.key)-1];
    if(platform&&!platform.disabled){e.preventDefault();if(!e.repeat)platform.click();return;}
  }
  if(e.target.closest('.cover-options')||e.target.closest('.curator'))return;
  if (e.key.toLowerCase() === 'm') { e.preventDefault(); return toggleMute(); }
  if(document.querySelector('[data-overlay]'))return;
  if (!state.session) return;
  if(document.querySelector('.movie-stage[data-confirming]')){
    if(['Escape','Backspace','ArrowLeft'].includes(e.key)){e.preventDefault();return cancelConfirm();}
    if(isConfirmKey(e)&&!e.target.closest('button')){e.preventDefault();return confirmTitleChoice();}
    return;
  }
  if (document.querySelector('.movie-stage')) {
    if(isConfirmKey(e)&&e.target.closest('button'))return;
    if (e.key === 'ArrowRight') { e.preventDefault(); return nextMovie(true); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); return previousMovie(); }
    if (isConfirmKey(e)) { e.preventDefault(); return chooseWatch(); }
  }
});

const viewingController=initViewing({app,state,call,deviceId,topbar,onPlatformRetry:retry=>linkProblems.showRetry(retry),onHome:()=>{menuKeyboard.reset();renderIntro();}});
const menuKeyboard=initMenuKeyboard({app,state,onBack:backSelection,syncFilters:()=>{syncFilterIndicator();const mute=app.querySelector('[data-action="mute"]');if(mute)mute.outerHTML=muteButton();}});
initCatalogSearch({app,state,topbar,startSession,reload:loadData});
function cameraContext(){
  if(state.navigating||savingChoice||document.hidden||app.querySelector('[data-overlay],dialog[open]'))return null;
  if(app.querySelector('.intro-screen'))return {key:'intro',kind:'intro',options:[{id:'start',label:'cominciare',question:'Ciao Gaia! Vuoi cominciare?'}]};
  const categories=[...app.querySelectorAll('[data-category]')].filter(b=>!b.disabled);
  if(categories.length)return {key:'categories',kind:'categories',options:categories.map(b=>({id:b.dataset.category,label:b.querySelector('h2')?.textContent||b.textContent.trim()}))};
  const formats=[...app.querySelectorAll('[data-format]')].filter(b=>!b.disabled);
  if(formats.length)return {key:'format:'+state.category,kind:'formats',options:formats.map(b=>({id:b.dataset.format,label:b.querySelector('h2').textContent}))};
  const seasons=[...app.querySelectorAll('[data-season]')].filter(b=>!b.disabled);
  if(seasons.length)return {key:'seasons:'+state.session?.id,kind:'seasons',options:seasons.map(b=>({id:b.dataset.season,label:b.querySelector('h2').textContent}))};
  const stage=app.querySelector('.movie-stage'),title=currentTitle();
  if(stage&&state.session&&title)return {key:`movie:${state.session.id}:${title.id}:${state.history.length}`,kind:'movie',confirming:!!stage.dataset.confirming,options:[{id:title.id,label:title.name,silent:!!state.currentAudio&&!state.currentAudio.paused}]};
  return null;
}
function clearCameraHighlight(){app.querySelectorAll('.camera-selected').forEach(b=>b.classList.remove('camera-selected'));}
const cameraRecordings=createCameraRecordings({deviceId});
const cameraMode=initCameraMode({
  recordings:cameraRecordings,
  app,isMuted:()=>state.muted,getContext:cameraContext,
  onActivate:()=>{if(state.muted){state.muted=false;localStorage.setItem('gaia_muted','0');app.querySelectorAll('[data-action="mute"]').forEach(b=>b.outerHTML=muteButton());}},
  onOffer:(context,option)=>{clearCameraHighlight();if(['categories','formats','seasons'].includes(context.kind)){const attr=context.kind==='categories'?'category':context.kind==='formats'?'format':'season';app.querySelectorAll('[data-'+attr+']').forEach(b=>{b.classList.toggle('camera-selected',b.dataset[attr]===option.id);if(b.dataset[attr]===option.id&&context.kind==='seasons')b.scrollIntoView({block:'nearest'});});}},
  onAsk:async context=>{if(cameraContext()?.key!==context.key)return;if(context.kind==='movie'){state.currentAudio?.pause();await renderConfirm();}},
  onChoose:async(context,option)=>{
    if(cameraContext()?.key!==context.key)return false;
    clearCameraHighlight();
    if(context.kind==='intro'){renderCategories();return true;}
    if(context.kind==='categories'){renderFormats(option.id);return true;}
    if(context.kind==='formats'){await startSession(state.category,null,option.id);return cameraContext()?.key!==context.key;}
    if(context.kind==='seasons'){chooseSeason(option.id);return true;}
    if(context.kind==='movie'&&app.querySelector('.movie-stage[data-confirming]')){await confirmTitleChoice();return true;}
    return false;
  },
  onAdvance:async context=>{if(cameraContext()?.key!==context.key||context.kind!=='movie')return false;await nextMovie(false);return cameraContext()?.key!==context.key;},
  onCancel:context=>{if(context?.kind==='movie'&&cameraContext()?.key===context.key&&app.querySelector('.movie-stage[data-confirming]'))cancelConfirm();},
  onManageModel:renderSettings,
  onStop:clearCameraHighlight
});
const linkProblems=initLinkProblems({app,state,call,deviceId,topbar,loadData,
 onReported:async result=>{
  if(result.selectionId){await viewingController.refresh();if(!state.platformRetry)linkProblems.showRetry({id:result.selectionId,titleId:result.titleId});}
  else renderPlatformSummary(state.pendingMode||'unlimited',null,false);
 },
 onRetryStarted:()=>viewingController.refresh(true),
 onHome:()=>{menuKeyboard.reset();renderIntro();}
});
initFeatures({ app, state, loadData, renderCategories, startSession, call, deviceId, topbar });
document.addEventListener('gaia-render-movie', renderMovie);

startModelSync();
(async function init(){
  try {
    if(verificationDevice)await call('recommendationVerification',{deviceId:verificationDevice});
    await loadData();
    await checkInterruptedViewing();
    renderIntro();
    if(new URL(location.href).searchParams.get('settings')==='model')renderSettings();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<div class="shell"><div class="empty"><h2>Errore di connessione</h2><p>Gaia non riesce a leggere il catalogo in questo momento.</p></div></div>`;
  }
})();
