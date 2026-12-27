import { curator,esc,safeImage } from './curator-client.js?v=20261001i';
import {RESULTS_PER_PAGE,monthKey,allTimePosterIds,pageTokens,carouselAngle,validateTitleSelection} from './add-title-core.js?v=1';
let config={},covers=[],selectedCover=null,searchPage=1,lastQuery='',renderVersion=0,selectedIdentity=null;
let searchRows=[],providerPage=0,providerPages=1,queryCache='',searchPending=false;
const searchForm=(id,value='',compact=false)=>`<form id="${id}" class="gaia-search-field${compact?' compact':''}"><button type="submit" aria-label="Cerca" ${config.tmdb?'':'disabled'}><img src="assets/add-title/${compact?'search-small':'search'}.svg" alt=""></button><input type="search" name="query" aria-label="Nome del Film o della Serie" placeholder="Nome del Film o della Serie" minlength="2" maxlength="120" autocomplete="off" value="${esc(value)}" required></form>`;
const poster=t=>[t.dvd_cover_url,t.custom_image_url,t.poster_url].find(u=>safeImage(u))||'';
const clampText=(text,max=240)=>{const str=String(text||'');return str.length>max?str.slice(0,max).trimEnd()+'…':str;};
const chevron='<img class="gaia-chevron" src="assets/add-title/chevron.svg" alt="">';
const carouselCache='gaia_add_title_top20_v1';
export function initFeatures({app,state,loadData,startSession,call,deviceId,topbar}) {
  const shell=body=>`<div class="shell">${topbar()}<section class="curator">${body}</section></div>`;
  const importHint='Seleziona una copertina tra le varie opzioni';
  function updateImportButton(form){
    if(!form)return;const b=form.querySelector('#import-button');if(!b)return;
    const requested=form.querySelector('[name="request-film"]').checked,jellyfin=form.querySelector('[name="request-jellyfin"]').checked;
    const duplicate=!!b.dataset.duplicate,available=!!b.dataset.jellyfinAvailable;
    const reason=jellyfin&&available?'Il titolo è già disponibile su Jellyfin.':duplicate&&!jellyfin?'Titolo già presente: puoi richiederlo per Jellyfin.':(requested||jellyfin)?(!duplicate&&!selectedCover&&!covers[0]?'Nessuna copertina automatica disponibile per questo titolo.':''):!selectedCover?importHint:!form.querySelector('[name="platform"]:checked')?'Seleziona almeno una piattaforma.':'';
    b.disabled=duplicate&&!jellyfin||jellyfin&&available;b.setAttribute('aria-disabled',String(b.disabled));b.title='';
    b.textContent=duplicate&&!jellyfin?'Già nel catalogo':requested||jellyfin||!form.querySelector('[name="platform"]:checked')?'Richiedi film':'Aggiungi al catalogo';
    const label=form.querySelector('#platform-label');if(label){const names=[...form.querySelectorAll('input[type=checkbox]:checked:not(:disabled)')].map(x=>x.closest('label').textContent.trim());label.textContent=names.length===1?names[0]:names.length?`${names.length} piattaforme`:'Piattaforme';}
    b.dataset.reason=reason;const hint=form.querySelector('#import-hint');if(hint)hint.textContent='';
  }
  const message=(text,error=false)=>{const el=app.querySelector('#feature-message');if(el){el.textContent=text;el.classList.toggle('error',error);}};
  // The monthly snapshot uses the existing all-time favorites ranking, not recommendations.
  async function mountCarousel(host){
    let cached=null;try{cached=JSON.parse(localStorage.getItem(carouselCache)||'null');}catch{}
    const month=monthKey();let ids=Array.isArray(cached?.ids)?cached.ids:[];
    if(cached?.month!==month){
      try{ids=allTimePosterIds(await call('stats'),state.titles);try{localStorage.setItem(carouselCache,JSON.stringify({month,ids}));}catch{}}catch{/* Keep the last successful snapshot when offline. */}
    }
    if(!host.isConnected)return;
    const byId=new Map(state.titles.map(t=>[t.id,t]));const titles=ids.map(id=>byId.get(id)).filter(t=>t&&poster(t));if(!titles.length)return;
    // Repeat only when the data has fewer titles than the visible arc requires.
    const count=Math.max(titles.length,Math.ceil(12/titles.length)*titles.length);
    host.innerHTML=Array.from({length:count},(_,i)=>`<div class="add-title-poster"><img src="${safeImage(poster(titles[i%titles.length]))}" alt="" draggable="false" decoding="async"></div>`).join('');
    const cards=[...host.children],reduced=matchMedia('(prefers-reduced-motion: reduce)');let start=null;
    function frame(now){
      if(!host.isConnected)return;
      if(start===null)start=now;
      const elapsed=(now-start)/2700,step=Math.floor(elapsed),portion=Math.max(0,Math.min(1,(elapsed%1-.55)/.45));
      const phase=reduced.matches?0:step+portion*portion*(3-2*portion);
      cards.forEach((card,i)=>{const angle=carouselAngle(i,phase,count);card.style.transform=`translateX(-50%) rotate(${angle}deg)`;card.style.visibility=Math.abs(angle)>55?'hidden':'visible';});
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function showSearch(query='',results=false){
    app.innerHTML=shell(`<div class="add-title-screen${results?' has-results':''}"><h1>Aggiungi un titolo</h1>${searchForm('title-search',query)}<p id="feature-message" role="status">${config.tmdb?'':'La ricerca sarà disponibile dopo la configurazione di TMDb.'}</p><div id="search-results" class="results-grid"></div><nav id="search-pages" class="gaia-pagination" aria-label="Pagine dei risultati" hidden></nav>${results?'':'<div class="add-title-carousel" aria-hidden="true" inert></div>'}</div>`);
    const host=app.querySelector('.add-title-carousel');if(host)mountCarousel(host);
  }
  async function searchScreen(){
    const version=++renderVersion;state.session=null;if(state.currentAudio)state.currentAudio.pause();selectedCover=null;
    config={};app.innerHTML=shell('<div class="add-title-screen"><h1>Aggiungi un titolo</h1><p id="feature-message" role="status">Caricamento…</p></div>');
    config=await curator('status');if(version!==renderVersion||!app.querySelector('.add-title-screen'))return;
    showSearch();
  }
  async function search(query,page=1){
    if(searchPending)return;
    const version=++renderVersion;searchPending=true;
    if(!app.querySelector('.add-title-screen'))showSearch(query,true);
    if(query!==queryCache||page===1&&query!==lastQuery){searchRows=[];providerPage=0;providerPages=1;queryCache=query;app.querySelector('#search-results').replaceChildren();app.querySelector('#search-pages').hidden=true;}
    app.querySelector('.add-title-screen').classList.add('has-results');app.querySelector('.add-title-carousel')?.remove();message('Cerco i titoli…');
    try{
      // Paginate the entire TMDb result set locally, fetching further provider pages only as necessary.
      while(searchRows.length<page*RESULTS_PER_PAGE&&providerPage<providerPages){
        const d=await curator('search',{query,page:providerPage+1});if(version!==renderVersion||!app.querySelector('#search-results'))return;
        providerPage=d.page;providerPages=d.total_pages;searchRows.push(...d.results);
      }
      if(version!==renderVersion||!app.querySelector('#search-results'))return;
      lastQuery=query;searchPage=Math.min(page,Math.max(1,Math.ceil(searchRows.length/RESULTS_PER_PAGE)));selectedCover=null;
      const rows=searchRows.slice((searchPage-1)*RESULTS_PER_PAGE,searchPage*RESULTS_PER_PAGE);
      app.querySelector('#search-results').innerHTML=rows.map(x=>`<button class="result-card" data-result='${esc(JSON.stringify(x))}'>${x.preview_url?`<img src="${safeImage(x.preview_url)}" alt="" loading="lazy">`:'<div class="result-poster-placeholder" aria-hidden="true"></div>'}<span class="result-copy"><strong>${esc(x.name)}</strong><small>${x.media_type==='series'?'Serie TV':'Film'} · ${esc(x.year||'Anno sconosciuto')}</small><span class="result-overview">${esc(clampText(x.overview))}</span></span></button>`).join('');
      const known=Math.ceil(searchRows.length/RESULTS_PER_PAGE),more=providerPage<providerPages,nav=app.querySelector('#search-pages');
      nav.hidden=known<=1&&!more;
      nav.innerHTML=`<button class="gaia-page-control" data-page="${searchPage-1}" ${searchPage<=1?'disabled':''}>Previous</button>${pageTokens(searchPage,known,more).map(p=>typeof p==='number'?`<button class="gaia-page-number" data-page="${p}" ${p===searchPage?'aria-current="page"':''}>${p}</button>`:'<span aria-hidden="true">…</span>').join('')}<button class="gaia-page-control next" data-page="${searchPage+1}" ${searchPage>=known&&!more?'disabled':''}>Next</button>`;
      message(rows.length?'':'Nessun risultato. Prova anche il titolo originale.');
    }finally{searchPending=false;}
  }
  async function candidates(x){
    const version=++renderVersion;selectedCover=null;
    app.innerHTML=shell('<div class="add-title-screen"><h1>Aggiungi un titolo</h1><p id="feature-message" role="status">Recupero immagini…</p></div>');
    const d=await curator('candidates',{tmdbId:x.tmdb_id,mediaType:x.media_type});if(version!==renderVersion||!app.querySelector('.add-title-screen'))return;covers=d.candidates;
    selectedIdentity=x;const existing=state.titles.find(t=>t.tmdb_id===x.tmdb_id&&t.media_type===x.media_type),duplicate=!!existing;
    const jellyfinAvailable=!!existing&&state.links.some(l=>l.title_id===existing.id&&l.active!==false&&state.platforms.find(p=>p.id===l.platform_id)?.slug==='jellyfin');
    const main=d.metadata.poster_url||covers[0]?.url;
    app.innerHTML=shell(`<div class="add-title-detail"><div class="new-title-layout"><div class="poster-column"><div class="poster-wrap">${main?`<img src="${safeImage(main)}" alt="${esc(d.metadata.name)}">`:'<span class="poster-placeholder">${esc(d.metadata.name)}</span>'}</div>${covers.length?`<details class="add-title-cover-options"><summary>Copertine alternative</summary><div class="cover-thumbnails" aria-label="Copertine alternative">${covers.map((c,i)=>`<button class="cover-thumb" data-new-cover="${esc(c.id)}" aria-label="Copertina alternativa ${i+1}" aria-pressed="false"><img src="${safeImage(c.preview_url)}" alt="" loading="lazy"></button>`).join('')}</div></details>`:''}</div><div class="add-title-copy"><h1>${esc(d.metadata.name)}</h1><p class="add-title-meta">${x.media_type==='series'?'Serie TV':'Film'} · ${esc(d.metadata.release_year||'Anno sconosciuto')}</p><p class="add-title-overview" title="${esc(d.metadata.overview)}">${esc(clampText(d.metadata.overview,360))}</p><form id="title-import" novalidate><div class="add-title-selects"><label class="gaia-select"><select name="category" aria-label="Categoria" aria-required="true"><option value="" selected>Categoria</option><option value="film">Film</option><option value="animation">Cartoni</option><option value="musical">Musical</option></select>${chevron}</label><label class="gaia-select"><select name="format" aria-label="Tipologia" aria-required="true"><option value="" selected>Tipologia</option><option value="movie">Film</option><option value="series">Serie TV</option></select>${chevron}</label><details class="gaia-platform-select"><summary><span id="platform-label">Piattaforme</span>${chevron}</summary><div class="gaia-platform-options" data-availability>${state.platforms.filter(p=>p.slug!=='jellyfin').map(p=>`<label class="checkbox"><input name="platform" type="checkbox" value="${esc(p.id)}" ${duplicate?'disabled':''}>${esc(p.name)}</label>`).join('')}<label class="checkbox"><input name="request-jellyfin" type="checkbox" ${jellyfinAvailable?'disabled':''}>Jellyfin (Richiedi)</label><label class="checkbox"><input name="request-film" type="checkbox" ${duplicate?'disabled':''}>Non disponibile (Richiedi)</label></div></details></div><p id="feature-message" role="status">${duplicate?'Titolo già presente nel catalogo.':!covers.length?'Nessuna cover soddisfa i requisiti di qualità.':''}</p><button class="primary gaia-pill-primary" id="import-button" ${jellyfinAvailable?'data-jellyfin-available="true"':''} aria-describedby="import-hint" ${duplicate?'data-duplicate="true" disabled':''}>Richiedi film</button><p id="import-hint" class="import-hint" role="status" aria-live="polite"></p>${duplicate?'<a href="disponibilita.html">Apri il catalogo</a>':''}</form></div></div><div class="add-title-search-again"><h2>Cerca un altro titolo</h2>${searchForm('title-search-again','',true)}</div><a class="add-title-attribution" href="https://www.themoviedb.org/" target="_blank" rel="noopener">This product uses the TMDB API but is not endorsed or certified by TMDB. <img src="https://files.readme.io/29c6fee-blue_short.svg" alt="TMDb"></a></div>`);
    updateImportButton(app.querySelector('#title-import'));
  }
  async function discover(){
    const version=++renderVersion;state.session=null;if(state.currentAudio)state.currentAudio.pause();
    app.innerHTML=shell('<h1>Scopri</h1><p id="feature-message" role="status">Preparo qualche idea…</p>');
    const result=await call('recommendationIdeas',{deviceId:deviceId(),platformIds:state.selectedPlatformIds});if(version!==renderVersion||!app.querySelector('.curator'))return;
    const rows=result.ideas.map(x=>({title:state.titles.find(t=>t.id===x.titleId),reason:'Un film del tuo catalogo da ritrovare.'})).filter(x=>x.title);
    const d={favorites:rows.slice(0,8),ideas:rows.slice(8),hasHistory:true};
    const cards=rows=>rows.map(({title:t,reason})=>`<article class="discovery-card">${(t.dvd_cover_url||t.custom_image_url||t.poster_url)?`<img src="${safeImage(t.dvd_cover_url||t.custom_image_url||t.poster_url)}" alt="" loading="lazy">`:''}<h3>${esc(t.name)}</h3><p>${esc(reason)}</p><button class="primary" data-discover-title="${esc(t.id)}">Guarda ↵</button></article>`).join('');
    app.innerHTML=shell(`<h1>Scopri</h1><p>Idee dal catalogo, sulle tue piattaforme selezionate. Rivedere un preferito è sempre una buona possibilità.</p><p class="hint">${d.hasHistory?'I consigli seguono le scelte di Gaia.':'Con le prime scelte potremo personalizzare questa pagina. Per ora esplora il catalogo.'}</p>${d.favorites.length?`<h2>Da riscoprire</h2><div class="discovery-grid">${cards(d.favorites)}</div>`:''}<h2>Altre idee</h2><div class="discovery-grid">${cards(d.ideas)}</div>${!d.favorites.length&&!d.ideas.length?'<p>Nessun titolo disponibile con questi filtri. Modifica i filtri.</p>':''}<p class="hint">I “No” di una sessione non escludono un film per sempre; i titoli cambiati non diventano automaticamente preferiti.</p>`);
  }
  app.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    try{
      if(['categories','home','catalog-search','stats'].includes(b.dataset.action))++renderVersion;
      if(b.dataset.action==='add-title')return await searchScreen();
      if(b.dataset.action==='discover')return await discover();
      if(b.dataset.result)return await candidates(JSON.parse(b.dataset.result));
      if(b.dataset.newCover){selectedCover=b.dataset.newCover;const c=covers.find(x=>x.id===selectedCover);const wrap=app.querySelector('.poster-wrap');if(!wrap.querySelector('img'))wrap.innerHTML='<img alt="">';wrap.querySelector('img').src=c.url;app.querySelectorAll('[data-new-cover]').forEach(x=>{const active=x.dataset.newCover===selectedCover;x.classList.toggle('selected',active);x.setAttribute('aria-pressed',String(active));});updateImportButton(app.querySelector('#title-import'));return;}
      if(b.dataset.feature==='back-search')return await searchScreen();
      if(b.dataset.page)return await search(lastQuery,Number(b.dataset.page));
      if(b.dataset.discoverTitle){const t=state.titles.find(t=>t.id===b.dataset.discoverTitle);await startSession(t.category,t.id);}
    }catch(err){message(err.message,true);}
  });
  app.addEventListener('change',e=>{
    const form=e.target.closest('#title-import');if(!form)return;
    if(['request-film','request-jellyfin'].includes(e.target.name)){
      if(e.target.checked)form.querySelector('[name="'+(e.target.name==='request-film'?'request-jellyfin':'request-film')+'"]').checked=false;
      const requested=form.querySelector('[name="request-film"]').checked,jellyfin=form.querySelector('[name="request-jellyfin"]').checked;

      form.querySelectorAll('[name="platform"]').forEach(x=>{x.disabled=requested||!!form.querySelector('#import-button').dataset.duplicate;});
    }
    e.target.removeAttribute('aria-invalid');if(e.target.type==='checkbox')form.querySelector('.gaia-platform-select').removeAttribute('aria-invalid');
    if(e.target.name==='format'&&e.target.value===selectedIdentity.media_type)e.target.removeAttribute('aria-invalid');
    updateImportButton(form);
  });
  for(const event of ['pointerover','focusin'])app.addEventListener(event,e=>{
    const b=e.target.closest('#import-button');if(!b)return;
    const hint=b.closest('form').querySelector('#import-hint');if(b.disabled)hint.textContent=b.dataset.reason||'';
  });
  app.addEventListener('submit',async e=>{
    if(!['title-search','title-search-again','title-import'].includes(e.target.id))return;
    e.preventDefault();const form=e.target;const data=new FormData(form);const button=form.querySelector('button[type=submit],#import-button');if(button.disabled)return;button.disabled=true;
    try{
      if(form.id!=='title-import')await search(String(data.get('query')).trim());
      else{
        const platformIds=data.getAll('platform'),requested=data.has('request-film'),jellyfin=data.has('request-jellyfin');
        const invalid=validateTitleSelection(data.get('category'),data.get('format'),selectedIdentity.media_type,platformIds.length||requested||jellyfin);
        for(const [name,bad] of Object.entries(invalid)){const control=name==='platforms'?form.querySelector('.gaia-platform-select'):form.elements[name];if(bad)control.setAttribute('aria-invalid','true');else control.removeAttribute('aria-invalid');}
        if(Object.values(invalid).some(Boolean)){message(invalid.format&&data.get('format')?'La tipologia deve corrispondere al titolo selezionato.':'Seleziona categoria, tipologia e piattaforme.',true);return;}
        if(!requested&&!jellyfin&&!selectedCover){app.querySelector('.add-title-cover-options')?.setAttribute('open','');throw new Error(importHint);}
        if(jellyfin){
          const result=await curator('requestJellyfin',{tmdbId:selectedIdentity.tmdb_id,mediaType:selectedIdentity.media_type,candidateId:selectedCover||covers[0]?.id||null,category:data.get('category'),platformIds});
          await loadData();app.innerHTML=shell('<h1>'+ (result.alreadyAvailable?'Già su Jellyfin':result.alreadyRequested?'Già richiesto per Jellyfin':'Richiesta Jellyfin salvata')+'</h1><p>'+ (result.alreadyAvailable?'Il titolo è già nella libreria Jellyfin.':'Le disponibilità sulle altre piattaforme restano invariate. Trovi la richiesta nel catalogo, nel filtro Richieste.')+'</p><a href="disponibilita.html?filter=requested">Apri le richieste</a><button class="primary" data-action="add-title">Cerca un altro titolo</button>');return;
        }
        const candidateId=selectedCover||(requested?covers[0]?.id:null);
        if(!candidateId)throw new Error(requested?'Nessuna copertina automatica disponibile per questo titolo.':importHint);
        if(!requested&&!platformIds.length)throw new Error('Seleziona almeno una piattaforma.');
        const result=await curator(requested?'request':'import',{candidateId,category:data.get('category'),platformIds});
        await loadData();app.innerHTML=shell(requested?`<h1>Richiesta salvata</h1><p>Il titolo è in cima al catalogo, evidenziato in verde.</p><p>${result.notification==='sent'?'Email di avviso inviata.':'L’avviso email è in attesa della configurazione del servizio di posta.'}</p><a href="disponibilita.html">Apri il catalogo</a><button class="primary" data-action="add-title">Richiedi un altro titolo</button>`:'<h1>Titolo aggiunto</h1><p>Il titolo e la cover sono nel catalogo Gaia.</p><button class="primary" data-action="add-title">Aggiungi un altro titolo</button>');
      }
    }catch(err){message(err.message,true);}finally{if(button.isConnected){button.disabled=false;if(form.id==='title-import')updateImportButton(form);}}
  });
}
