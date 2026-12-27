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
// Match the recorded carousel: a still beat, then a strongly eased one-card advance.
export const CAROUSEL_HOLD_MS = 1075;
export const CAROUSEL_MOVE_MS = 1700;
export const CAROUSEL_CYCLE_MS = CAROUSEL_HOLD_MS + CAROUSEL_MOVE_MS;
export function carouselPhase(elapsedMs) {
  const elapsed=Math.max(0,elapsedMs),step=Math.floor(elapsed/CAROUSEL_CYCLE_MS);
  const x=(elapsed%CAROUSEL_CYCLE_MS-CAROUSEL_HOLD_MS)/CAROUSEL_MOVE_MS;
  if(x<=0)return step;
  // Invert the horizontal coordinate of cubic-bezier(.83, 0, .24, 1).
  // This concentrates speed around the midpoint rather than moving uniformly.
  let lo=0,hi=1;
  for(let i=0;i<20;i++){
    const u=(lo+hi)/2,v=1-u;
    const bezierX=3*v*v*u*.83+3*v*u*u*.24+u*u*u;
    if(bezierX<x)lo=u;else hi=u;
  }
  const u=(lo+hi)/2;
  return step+u*u*(3-2*u);
}
export function carouselAngle(index, phase, count) {
  const offset=((index-phase+count/2)%count+count)%count-count/2;
  return offset*10;
}
export function validateTitleSelection(category, format, actualFormat, platforms) {
  return {category:!['film','animation','musical'].includes(category),format:!['movie','series'].includes(format)||format!==actualFormat,platforms:!platforms};
}
