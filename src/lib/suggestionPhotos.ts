import {normalizeReference,type Model} from './catalog';

export function suggestionModels(reference:string,models:Model[]):Model[]{
 const refs=normalizeReference(reference).split(' / ').filter(Boolean);
 return refs.length?models.filter(model=>normalizeReference(model.reference).split(' / ').some(ref=>refs.includes(ref))):[];
}

// Mantém apenas um conjunto limitado de fotos na memória. A foto escolhida
// tem prioridade sobre o pré-carregamento dos outros cartões.
const cached=new Map<string,HTMLImageElement>();
const queued=new Set<string>();
const inflight=new Set<string>();
const pending:string[]=[];
let active=0;
function pump(){
 while(active<4&&pending.length){
  const src=pending.shift()!;queued.delete(src);
  if(cached.has(src))continue;
  const img=new Image();active++;inflight.add(src);
  img.onload=()=>{active--;inflight.delete(src);cached.set(src,img);while(cached.size>48)cached.delete(cached.keys().next().value!);pump()};
  img.onerror=()=>{active--;inflight.delete(src);pump()};
  img.src=src;
 }
}
export function warmSuggestionPhotos(models:Model[],priority=false){
 if(typeof Image==='undefined')return;
 for(const model of models){
  const src=model.imageData||model.fallbackImageData||'';
  if(!/^https?:\/\//i.test(src)||cached.has(src)||inflight.has(src))continue;
  if(queued.has(src)){if(priority){const i=pending.indexOf(src);if(i>=0){pending.splice(i,1);pending.unshift(src)}}continue;}
  if(pending.length>=100){if(!priority)continue;const dropped=pending.pop();if(dropped)queued.delete(dropped);}
  queued.add(src);if(priority)pending.unshift(src);else pending.push(src);
 }
 pump();
}
