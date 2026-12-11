const names={
 netflix:n=>n.includes('netflix'),
 'disney-plus':n=>n==='disneyplus'||n==='disneypluswithads',
 'prime-video':n=>n.includes('amazonprimevideo')||n==='primevideo'||n==='primevideowithads',
 'rai-play':n=>n==='raiplay'
};
const normalized=n=>String(n||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function italianAvailability(data){
 const country=data?.results?.IT;
 if(!country||typeof country.link!=='string'||!country.link.startsWith('https://www.themoviedb.org/'))return {state:'unknown'};
 const offers=['flatrate','free','ads'].flatMap(k=>Array.isArray(country[k])?country[k]:[]);
 const providers=Object.fromEntries(Object.entries(names).map(([slug,match])=>[slug,offers.some(p=>match(normalized(p.provider_name)))]));
 return {state:'checked',sourceUrl:country.link,providers};
}
export function problemConfirmation(reason,platform){
 return reason==='unavailable'
 ? 'Confermi che il film non è più disponibile su '+platform+'? Il link non sarà più visibile nella selezione, ma verrà conservato nel catalogo.'
 : 'Confermi che il link di '+platform+' è sbagliato o non funziona? Verrà nascosto dalla selezione e segnato Da verificare, senza cancellarlo.';
}
