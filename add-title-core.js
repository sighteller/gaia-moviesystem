// Shared rules for the add-title flow, independent of the UI.
export const RESULTS_PER_PAGE = 4;
export const monthKey = (date = new Date()) => new Intl.DateTimeFormat('sv-SE', {year:'numeric', month:'2-digit', timeZone:'Europe/Rome'}).format(date);
export function allTimePosterIds(stats, titles) {
  const available = new Set(titles.filter(t => t.active !== false && [t.dvd_cover_url,t.custom_image_url,t.poster_url].some(url=>typeof url==='string'&&url.startsWith('https://'))).map(t=>t.id));
  return [...new Set((stats.favorites||[]).filter(r=>r.period==='all'&&available.has(r.titleId)).sort((a,b)=>a.rank-b.rank).map(r=>r.titleId))].slice(0,20);
}
export function pageTokens(page, knownPages, hasMore) {
  const n=Math.max(1,knownPages), indexes=[...new Set([1,page-1,page,page+1,n].filter(p=>p>=1&&p<=n))].sort((a,b)=>a-b);
  const tokens=[];for(const p of indexes){if(tokens.length&&p-tokens.at(-1)>1)tokens.push('…');tokens.push(p);}
  if(hasMore)tokens.push('…');return tokens;
}
export function carouselAngle(index, phase, count) {
  const offset=((index-phase+count/2)%count+count)%count-count/2;
  return offset*10;
}
export function validateTitleSelection(category, format, actualFormat, platforms) {
  return {category:!['film','animation','musical'].includes(category),format:!['movie','series'].includes(format)||format!==actualFormat,platforms:!platforms};
}
