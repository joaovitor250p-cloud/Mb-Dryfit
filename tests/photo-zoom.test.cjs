const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const source=fs.readFileSync('src/lib/photoZoom.ts','utf8');
const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020});
const box={exports:{}};vm.runInNewContext(js,box);
const {fitPhoto,limitPhotoPan,zoomPhotoAt}=box.exports;
const plain=x=>JSON.parse(JSON.stringify(x));
test('foto vertical e horizontal cabem inteiras na área disponível',()=>{
  assert.deepEqual(plain(fitPhoto({x:900,y:1200},{x:1400,y:700})),{x:525,y:700});
  assert.deepEqual(plain(fitPhoto({x:1600,y:800},{x:400,y:600})),{x:400,y:200});
});
test('zoom mantém o ponto escolhido sob o cursor',()=>{
  assert.deepEqual(plain(zoomPhotoAt({x:0,y:0},{x:100,y:-50},2)),{x:-100,y:50});
  assert.deepEqual(plain(zoomPhotoAt({x:-100,y:50},{x:100,y:-50},0.5)),{x:0,y:0});
});
test('limites impedem arrastar a foto para fora da tela',()=>{
  assert.deepEqual(plain(limitPhotoPan({x:999,y:-999},3,{x:300,y:400},{x:600,y:600})),{x:150,y:-300});
  assert.deepEqual(plain(limitPhotoPan({x:100,y:100},1,{x:300,y:400},{x:600,y:600})),{x:0,y:0});
});
