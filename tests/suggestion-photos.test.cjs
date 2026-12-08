const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
function setup(){
 const images=[];class MockImage{set src(value){this.url=value;images.push(this)}}
 const box={exports:{},Image:MockImage,require(name){if(name==='./catalog')return {normalizeReference:s=>s.trim().toUpperCase()};throw Error(name)}};
 vm.runInNewContext(ts.transpile(fs.readFileSync('src/lib/suggestionPhotos.ts','utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}),box);return {api:box.exports,images};
}
test('encontra todas as peças com a mesma referência, inclusive referências múltiplas',()=>{
 const {api}=setup();const models=[{reference:'A / B',name:'um'},{reference:'C',name:'dois'}];
 assert.equal(api.suggestionModels('B',models)[0].name,'um');assert.equal(api.suggestionModels('',models).length,0);
});
test('pré-carregamento limita conexões, evita repetição e prioriza a peça escolhida',()=>{
 const {api,images}=setup();const model=url=>({imageData:url});
 const first=Array.from({length:7},(_,i)=>model('https://img.test/'+i));
 api.warmSuggestionPhotos(first);assert.equal(images.length,4);
 api.warmSuggestionPhotos([first[0],model('https://img.test/urgente')],true);assert.equal(images.length,4);
 images[0].onload();assert.equal(images.length,5);assert.equal(images[4].url,'https://img.test/urgente');
 images[1].onerror();assert.equal(images.length,6);
 api.warmSuggestionPhotos([first[0],first[2]]);assert.equal(images.length,6);
});
