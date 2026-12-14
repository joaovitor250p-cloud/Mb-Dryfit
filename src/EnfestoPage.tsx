import ProductionSheets from './ProductionSheets';
import type {RefCatalogModel} from './lib/sheetCatalogAutofill';
import {useContext,useEffect,useMemo,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
import {createPortal} from 'react-dom';
import SheetPrint,{type PrintableSheet} from './SheetPrint';
import type {Firestore} from 'firebase/firestore';
import {collection,doc,getDocs,onSnapshot,runTransaction,serverTimestamp} from 'firebase/firestore';
import {currency,parsePrice,registeredPrice} from './lib/referencePrices';
import {AlertTriangle,CheckCircle2,ChevronDown,ClipboardList,Clock3,FileCheck2,Layers3,PackageCheck,Printer,Save,Scissors,Search,ShieldCheck,Warehouse} from 'lucide-react';
import {PageActiveContext} from './lib/pageMemory';
import {safeProviderMessage} from './lib/safeMessage';
import {calculatedKg,calculateConsumption,isBlackColor,withSharedSheetWeight,makeEnfestoRows,normalizeColor,sheetColorsSignature,totalCut,totalExpected,validateEnfesto,type EnfestoColor,type EnfestoDetails,type FichaCor} from './lib/enfestoWorkflow';
import {confirmEnfestoConsumption,finishEnfestoWithoutStock,quantityText,type StockEntry} from './lib/purchasesInventory';
import './enfesto.css';

type Sheet={id:string;oc:string;model:string;updatedAt?:{toMillis?:()=>number;seconds?:number};reference:string;client?:string;fabric?:string;pieceType?:string;colors:FichaCor[];status:string;assignedTailor?:string;composition?:string;trims?:string;officeInstructions?:string;withdrawalDate?:string;volumes?:string;tailorInstructions?:string;finishingInstructions?:string;enfestoCompletedAt?:{toDate?:()=>Date}};
type Job={id:string;updatedAt?:{toMillis?:()=>number;seconds?:number};sheetId:string;oc:string;status:'draft'|'completed';rows:EnfestoColor[];notes:string;stockConfirmed:boolean};
type Props={db:Firestore;user:User;companyId:string;canEdit:boolean;catalogModels:RefCatalogModel[];isAdmin:boolean};
const empty:EnfestoDetails={rows:[],notes:''};
const number=(v:number)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(v);
const localKey=(uid:string,id:string)=>'mb-enfesto-progress-'+uid+'-'+id;
const normalizeSearch=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
const ocOrder=(a:Sheet,b:Sheet)=>a.oc.localeCompare(b.oc,'pt-BR',{numeric:true});
function readLocal(uid:string,id:string,signature:string):EnfestoDetails|null{
 try{
  const data=JSON.parse(localStorage.getItem(localKey(uid,id))||'null');
  if(!data||!Array.isArray(data.rows)||typeof data.notes!=='string')return null;
  // Rascunhos antigos sem assinatura só podem ser reaproveitados se a
  // composição das cores ainda bater; após revisão, versões divergentes caem.
  if(typeof data.sheetSignature==='string'&&data.sheetSignature!==signature)return null;
  if(!data.sheetSignature){
   // Cache de versões antigas não prova que a ficha continua igual:
   // mantém anotações e preenchimento, mas exige reconfirmar o corte.
   return {...data,rows:data.rows.map((row:EnfestoColor)=>({...row,checked:false,stockId:'',consumption:''}))} as EnfestoDetails;
  }
  return data as EnfestoDetails;
 }catch{return null}
}
export default function EnfestoPage({db,user,companyId,canEdit,catalogModels,isAdmin}:Props){
 const active=useContext(PageActiveContext);
 const [sheets,setSheets]=useState<Sheet[]>([]);
 const [jobs,setJobs]=useState<Record<string,Job>>({});
 const [stocks,setStocks]=useState<StockEntry[]>([]);
 const [edits,setEdits]=useState<Record<string,EnfestoDetails>>({});
 const sheetColorVersions=useRef<Record<string,string>>({});
 const draftVersions=useRef<Record<string,string>>({});
 const selectedSheetRef=useRef('');
 const [skipStock,setSkipStock]=useState<Record<string,boolean>>({});
 const [selectedId,setSelectedId]=useState('');
 const [editingSheetId,setEditingSheetId]=useState('');
 selectedSheetRef.current=selectedId;
 const [printSheet,setPrintSheet]=useState<PrintableSheet|null>(null);
 const print=async(sheet:Sheet)=>{
  // Valor por peça cadastrado para a REF (se o Firebase deixar ler); não impede a impressão.
  let piecePrice='';
  try{
   const list=(await getDocs(collection(db,'reference_prices'))).docs.map(item=>item.data() as {reference:string;type:string;price:string});
   const raw=registeredPrice(list,sheet.reference,sheet.pieceType||'');
   const amount=parsePrice(raw);
   if(raw&&Number.isFinite(amount))piecePrice=currency(amount);
  }catch{/* sem permissão para ver preços: a ficha sai sem o valor */}
  const colors=(sheet.colors||[]).map(row=>({...row,detalhes:String((row as FichaCor&{detalhes?:string}).detalhes||'')}));
  setPrintSheet({
   oc:sheet.oc,reference:sheet.reference,model:sheet.model,client:sheet.client||'MB',pieceType:sheet.pieceType||'',
   fabric:sheet.fabric||'',composition:sheet.composition||'',trims:sheet.trims||'',
   officeInstructions:sheet.officeInstructions||'',withdrawalDate:sheet.withdrawalDate||'',
   volumes:sheet.volumes||'',tailorInstructions:sheet.tailorInstructions||'',
   finishingInstructions:sheet.finishingInstructions||'',assignedTailor:sheet.assignedTailor||'',
   colors,piecePrice
  });
 };
 useEffect(()=>{
  if(!printSheet||!active)return;
  const previousTitle=document.title;
  document.title='Ficha_OC_'+(printSheet.oc||'sem_numero').replace(/[^a-zA-Z0-9_-]/g,'_');
  const id=window.setTimeout(()=>window.print(),350);
  return()=>{window.clearTimeout(id);document.title=previousTitle};
 },[printSheet,active]);
 useEffect(()=>{
  const finish=()=>setPrintSheet(null);
  window.addEventListener('afterprint',finish);
  return()=>window.removeEventListener('afterprint',finish);
 },[]);
 const [search,setSearch]=useState('');
 const [section,setSection]=useState<'waiting'|'completed'>('waiting');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [error,setError]=useState(''),[success,setSuccess]=useState('');
 const [confirmFinish,setConfirmFinish]=useState<{sheetId:string;oc:string;noStock:boolean}|null>(null);
 useEffect(()=>{
  // Ao vivo, mesmo com a tela em segundo plano: a ficha enviada aparece na hora para quem faz o enfesto.
  const unsubscribe=[
   onSnapshot(collection(db,'production_sheets'),snapshot=>{
    const next=snapshot.docs.map(x=>({...(x.data() as Omit<Sheet,'id'>),id:x.id}));
    const nextVersions=Object.fromEntries(next.map(x=>[x.id,sheetColorsSignature(x.colors||[])]));
    const changedIds=next.filter(x=>sheetColorVersions.current[x.id]!==undefined
      && sheetColorVersions.current[x.id]!==nextVersions[x.id]).map(x=>x.id);
    sheetColorVersions.current=nextVersions;
    if(changedIds.length){
      setEdits(current=>Object.fromEntries(Object.entries(current).filter(([id])=>!changedIds.includes(id))));
      changedIds.forEach(id=>{
       delete draftVersions.current[id];
       try{localStorage.removeItem(localKey(user.uid,id))}catch{/* sem armazenamento */}
      });
      if(changedIds.includes(selectedSheetRef.current)){
       const revised=next.find(x=>x.id===selectedSheetRef.current);
       setSuccess('OC '+(revised?.oc||'')+': ficha, cores e quantidades atualizadas automaticamente. Confira novamente as cores alteradas antes de finalizar.');
       setError('');
      }
    }
    setSheets(next);
    setLoading(false);
   },e=>{setError('Falha ao ler fichas no Firebase: '+safeProviderMessage(e));setLoading(false)}),
   onSnapshot(collection(db,'enfesto_jobs'),snapshot=>{
    setJobs(Object.fromEntries(snapshot.docs.map(x=>[x.id,{...(x.data() as Omit<Job,'id'>),id:x.id}])));
   },e=>setError('Não foi possível carregar o progresso do enfesto: '+safeProviderMessage(e))),
   onSnapshot(collection(db,'companies',companyId,'inventory'),snapshot=>{
    setStocks(snapshot.docs.map(x=>({...x.data(),id:x.id} as StockEntry)).filter(x=>x.kind==='tecido'&&x.quantityMilli>=0));
   },e=>setError('Não foi possível consultar o estoque: '+safeProviderMessage(e)))
  ];
  return()=>unsubscribe.forEach(stop=>stop());
 },[db,companyId,user.uid]);
 const waiting=useMemo(()=>sheets.filter(x=>x.status==='enfesto').sort(ocOrder),[sheets]);
 const completed=useMemo(()=>sheets.filter(x=>!!x.enfestoCompletedAt&&x.status!=='enfesto').sort(ocOrder),[sheets]);
 const filtered=(section==='waiting'?waiting:completed).filter(x=>!search||normalizeSearch([x.oc,x.model,x.reference,x.fabric||''].join(' ')).includes(normalizeSearch(search)));
 const sheet=sheets.find(x=>x.id===selectedId);
 const job=sheet?jobs[sheet.id]:null;
 // Renderização sempre parte das cores/quantidades atuais da ficha.
 // Edições locais só são aproveitadas se pertencem à mesma versão; uma
 // alteração recebida pelo listener não pode mostrar cores antigas.
 const draft=sheet
  ?(()=>{
    const signature=sheetColorsSignature(sheet.colors||[]);
    const local=edits[sheet.id]&&draftVersions.current[sheet.id]===signature?edits[sheet.id]:null;
    const sheetUpdated=sheet.updatedAt?.toMillis?.()??(sheet.updatedAt?.seconds||0)*1000;
    const jobUpdated=job?.updatedAt?.toMillis?.()??(job?.updatedAt?.seconds||0)*1000;
    const currentJob=job&&(!sheetUpdated||jobUpdated>=sheetUpdated)?job:null;
    const saved=local||(currentJob?{rows:currentJob.rows,notes:currentJob.notes}:readLocal(user.uid,sheet.id,signature));
    return {rows:makeEnfestoRows(sheet.colors||[],saved?.rows||[]),notes:saved?.notes||''};
   })()
  :empty;
 const completedCount=waiting.filter(x=>jobs[x.id]?.status==='draft').length;
 const blackRowIndex=draft.rows.findIndex(row=>isBlackColor(row.cor));
 const sharedWeight=draft.rows[blackRowIndex>=0?blackRowIndex:0]?.weightPerLayer||'';
 const saveEdit=(next:EnfestoDetails)=>{
  if(!sheet||sheet.status!=='enfesto')return;
  const signature=sheetColorsSignature(sheet.colors||[]);
  draftVersions.current[sheet.id]=signature;
  setEdits(old=>({...old,[sheet.id]:next}));
  try{localStorage.setItem(localKey(user.uid,sheet.id),JSON.stringify({...next,sheetSignature:signature}))}catch{/* navegador pode não permitir armazenamento */}
 };
 const changeRow=(index:number,patch:Partial<EnfestoColor>)=>saveEdit({...draft,rows:draft.rows.map((r,i)=>i===index?{...r,...patch,checked:patch.checked??(Object.keys(patch).some(k=>k!=='checked')?false:r.checked)}:r)});
 const changeSharedWeight=(weight:string)=>saveEdit({...draft,rows:withSharedSheetWeight(draft.rows,weight)});
 const saveDraft=async()=>{
  if(!sheet||!canEdit||busy||sheet.status!=='enfesto')return;
  if(!draft.rows.length){setError('Esta ficha não possui cores para enfestar. Corrija a ficha de produção.');return}
  setBusy(true);setError('');setSuccess('');
  try{
   const ref=doc(db,'enfesto_jobs',sheet.id),sheetRef=doc(db,'production_sheets',sheet.id);
   await runTransaction(db,async transaction=>{
    const [existing,current]=await Promise.all([transaction.get(ref),transaction.get(sheetRef)]);
    if(!current.exists()||current.data().status!=='enfesto')throw Error('Esta ficha já avançou de etapa.');
    if(sheetColorsSignature(current.data().colors as FichaCor[]||[])!==sheetColorsSignature(sheet.colors||[]))
     throw Error('A ficha foi atualizada enquanto você preenchia o Enfesto. As novas cores e quantidades aparecerão automaticamente; confira antes de salvar.');
    if(existing.exists()&&existing.data().status==='completed')throw Error('O enfesto já foi finalizado.');
    transaction.set(ref,{
     sheetId:sheet.id,oc:sheet.oc,status:'draft',rows:draft.rows,notes:draft.notes.trim().slice(0,500),
     stockConfirmed:false,updatedAt:serverTimestamp(),updatedBy:user.uid,
     ...(!existing.exists()?{createdAt:serverTimestamp(),createdBy:user.uid}:{})
    },{merge:true});
   });
   setSuccess('Progresso salvo no Firebase. Você pode continuar depois, inclusive em outro aparelho.');
  }catch(e){setError('Falha ao SALVAR o progresso da OC '+sheet.oc+': '+safeProviderMessage(e)+'. Nenhuma ficha foi liberada.');setSuccess('')}
  finally{setBusy(false)}
 };
 const requestFinalize=()=>{
  if(!sheet||!canEdit||busy||sheet.status!=='enfesto')return;
  const noStock=!!skipStock[sheet.id];
  const warning=validateEnfesto(draft.rows,stocks,noStock);
  if(warning){setError(warning);setSuccess('');return}
  setError('');
  setConfirmFinish({sheetId:sheet.id,oc:sheet.oc,noStock});
 };
 const finalize=async()=>{
  if(!sheet||!canEdit||busy||sheet.status!=='enfesto'||!confirmFinish||confirmFinish.sheetId!==sheet.id||confirmFinish.oc!==sheet.oc)return;
  const noStock=confirmFinish.noStock;
  if(noStock!==!!skipStock[sheet.id]){setConfirmFinish(null);setError('A escolha de baixa de estoque mudou. Confirme novamente a OC '+sheet.oc+'.');return}
  const warning=validateEnfesto(draft.rows,stocks,noStock);
  if(warning){setConfirmFinish(null);setError(warning);setSuccess('');return}
  setConfirmFinish(null);
  setBusy(true);setError('');setSuccess('');
  const notes=draft.notes.trim().slice(0,500);
  try{
   if(noStock){
    await finishEnfestoWithoutStock({db,uid:user.uid,sheetId:sheet.id,oc:sheet.oc,rows:draft.rows.map(r=>({...r})),notes});
   }else{
    await confirmEnfestoConsumption({
     db,company:companyId,uid:user.uid,confirmationId:sheet.id,oc:sheet.oc,notes,
     lines:draft.rows.map(row=>({stockId:row.stockId,quantity:String(calculateConsumption(row,stocks.find(stock=>stock.id===row.stockId)?.unit||''))})),
     sheetCompletion:{sheetId:sheet.id,oc:sheet.oc,rows:draft.rows.map(row=>({...row})),notes}
    });
   }
   try{localStorage.removeItem(localKey(user.uid,sheet.id))}catch{/* progresso já está salvo no Firebase */}
   setEdits(old=>{const next={...old};delete next[sheet.id];return next});
   setSelectedId('');
   setSuccess('OC '+sheet.oc+' confirmada como ENFESTO CONCLUÍDO! Ficha liberada para o CENTRO DE DISTRIBUIÇÃO, em Distribuir fichas. '+(noStock?'Sem baixa de estoque.':'Estoque atualizado por cor.'));
  }catch(e){setError('Falha ao FINALIZAR o enfesto da OC '+sheet.oc+(noStock?' sem baixa de estoque: ': ' com baixa de estoque: ')+safeProviderMessage(e)+'. Confira o motivo antes de tentar novamente.');setSuccess('')}
  finally{setBusy(false)}
 };
 if(editingSheetId)return <ProductionSheets db={db} user={user} catalogModels={catalogModels} canEdit={canEdit} canDistribute={false} canReassignTailor={false} canViewOrders={false} canAddTailor={false} onAddTailor={()=>{}} isAdmin={isAdmin} initialTab="create" enfestoSheetId={editingSheetId} onEnfestoClose={()=>setEditingSheetId('')}/>;
 return <div className="enfesto-page">
  <header className="enfesto-heading"><div><span className="eyebrow">MB REFERÊNCIAS / PRODUÇÃO</span><h1>Enfesto e Corte</h1><p>Receba as fichas, registre camadas, peso por folha e consumo de tecido. Após conferir todas as cores, libere para distribuição.</p></div><span className="enfesto-flow">Ficha → Enfesto → Distribuição → OC</span></header>
  <div className="enfesto-kpis">
   <button type="button" className={section==='waiting'?'active':''} onClick={()=>{setSection('waiting');setSelectedId('')}}><Clock3/><span>Aguardando enfesto</span><strong>{waiting.length}</strong></button>
   <button type="button" onClick={()=>{setSection('waiting');setSelectedId('')}}><Layers3/><span>Com progresso salvo</span><strong>{completedCount}</strong></button>
   <button type="button" className={section==='completed'?'active':''} onClick={()=>{setSection('completed');setSelectedId('')}}><FileCheck2/><span>Enfestos finalizados</span><strong>{completed.length}</strong></button>
  </div>
  {error&&<div className="production-alert" role="alert"><AlertTriangle size={17}/>{error}{error.toLowerCase().includes('permission')&&<span> O Firebase recusou esta operação. Verifique qual etapa aparece no início da mensagem (leitura, salvamento ou finalização); as mesmas regras podem permitir uma etapa e bloquear outra.</span>}</div>}
  {success&&<div className="production-ok" role="status"><CheckCircle2 size={17}/>{success}</div>}
  <div className="enfesto-workspace">
   <aside className="enfesto-list">
    <div className="enfesto-list-head"><h2>{section==='waiting'?'Fichas para enfestar':'Enfestos concluídos'}</h2><span>{filtered.length} ficha(s)</span></div>
    <label className="enfesto-search"><Search size={18}/><input type="search" aria-label="Pesquisar OC do enfesto" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar OC, REF ou modelo..."/></label>
    <div className="enfesto-sheet-list">
     {filtered.map(item=><div className="enfesto-sheet-row" key={item.id}>
      <button type="button" className={selectedId===item.id?'enfesto-sheet selected':'enfesto-sheet'} onClick={()=>setSelectedId(item.id)}>
       <span className="enfesto-oc">OC {item.oc}</span><strong>{item.model}</strong><small>REF {item.reference} · {item.fabric||'Tecido não informado'}</small>
       <span className="enfesto-sheet-footer">{item.status==='enfesto'?jobs[item.id]?.status==='draft'?'Progresso salvo':'Aguardando conferência':'Enfesto finalizado'}<ChevronDown size={15}/></span>
      </button>
      {section==='completed'&&<button type="button" className="enfesto-list-print" title={`Baixar ou imprimir ficha OC ${item.oc}`} aria-label={`Baixar ficha PDF da OC ${item.oc}`} onClick={()=>print(item)}><Printer size={18}/><span>FICHA PDF</span></button>}
     </div>)}
     {!filtered.length&&<div className="enfesto-empty"><ClipboardList size={25}/>{loading?'Carregando fichas...':section==='waiting'?'Nenhuma ficha aguardando enfesto.':'Nenhum enfesto finalizado encontrado.'}</div>}
    </div>
   </aside>
   <section className="enfesto-editor">
    {!sheet?<div className="enfesto-placeholder"><Scissors size={34}/><strong>Selecione uma ficha</strong><p>Escolha uma OC na lista para começar a conferência do enfesto.</p></div>:<>
     <div className="enfesto-editor-head"><div><span className="enfesto-oc">OC {sheet.oc}</span><h2>{sheet.model}</h2><p>REF {sheet.reference} · {sheet.pieceType||'Tipo não informado'} · Tecido: {sheet.fabric||'Não informado'}</p></div><div className="enfesto-editor-tools">{canEdit&&sheet.status==='enfesto'&&<button type="button" className="primary-button" onClick={()=>{if(edits[sheet.id]&&!window.confirm('Salve o progresso do enfesto antes de alterar a ficha. Alterações ainda não salvas podem ser perdidas. Deseja continuar?'))return;setEditingSheetId(sheet.id)}}>ALTERAR FICHA</button>}<span className={sheet.status==='enfesto'?'enfesto-state':'enfesto-state done'}>{sheet.status==='enfesto'?'Em enfesto':'Enfesto concluído'}</span><button type="button" className="outline-button enfesto-print-button" onClick={()=>print(sheet)}><Printer size={17}/> BAIXAR / IMPRIMIR FICHA PDF</button></div></div>

     {sheet.status==='enfesto'&&<div className="enfesto-auto-sync"><CheckCircle2 size={17}/> Atualização automática ativa: ao salvar a ficha, as cores e quantidades aparecem aqui sem atualizar a página.</div>}
     <div className="enfesto-totals">
      <div><small>Peças previstas</small><strong>{number(totalExpected(draft.rows))}</strong></div>
      <div><small>Peças cortadas</small><strong>{number(totalCut(draft.rows))}</strong></div>
      <div><small>Cores conferidas</small><strong>{draft.rows.filter(r=>r.checked).length}/{draft.rows.length}</strong></div>
     </div>
     {blackRowIndex<0&&draft.rows.length>0&&<label className="enfesto-shared-weight">Peso por folha (KG) — todas as cores<input type="text" inputMode="decimal" aria-label="Peso por folha para todas as cores" disabled={!canEdit||sheet.status!=='enfesto'} value={sharedWeight} onChange={e=>changeSharedWeight(e.target.value)} placeholder="Ex.: 1,200"/><small>Informe uma vez. Aplicaremos o mesmo peso a todas as cores.</small></label>}
     <div className="enfesto-color-list">
      {draft.rows.map((row,i)=>{
       const matching=stocks.filter(item=>item.kind==='tecido'&&normalizeColor(item.color)===normalizeColor(row.cor)&&(item.unit==='KG'||item.unit==='M'));
       const stock=stocks.find(item=>item.id===row.stockId);
       const sharedRow={...row,weightPerLayer:sharedWeight};
       const consumption=stock?calculateConsumption(sharedRow,stock.unit):calculatedKg(sharedRow);
       return <article key={i} className={'enfesto-color-card '+(row.checked?'checked':'')}>
        <div className="enfesto-color-title"><strong>{row.cor}</strong><span>{row.expected} peças previstas</span></div>

        <div className="enfesto-fields">
         <label>Camadas/folhas<input type="number" min="1" step="1" inputMode="numeric" disabled={!canEdit||sheet.status!=='enfesto'} value={row.layers} onChange={e=>changeRow(i,{layers:e.target.value})} placeholder="Ex.: 12"/></label>
         {blackRowIndex===i?<label>Peso por folha (KG) — todas as cores<input type="text" inputMode="decimal" disabled={!canEdit||sheet.status!=='enfesto'} value={sharedWeight} onChange={e=>changeSharedWeight(e.target.value)} placeholder="Ex.: 1,200"/></label>:<div className="enfesto-weight-display"><span>Peso por folha (KG)</span><strong>{sharedWeight||'A informar na ficha'}</strong></div>}
         <label>Peças cortadas<input type="number" min="0" step="1" inputMode="numeric" disabled={!canEdit||sheet.status!=='enfesto'} value={row.cutPieces} onChange={e=>changeRow(i,{cutPieces:e.target.value})}/></label>
         <label>Tecido da cor no estoque<select disabled={!canEdit||sheet.status!=='enfesto'||!!skipStock[sheet.id]} value={row.stockId} onChange={e=>changeRow(i,{stockId:e.target.value,consumption:''})}><option value="">Selecionar tecido...</option>{matching.map(item=><option key={item.id} value={item.id}>{item.material} · {item.unit} · saldo {quantityText(item.quantityMilli)}</option>)}</select></label>
         {stock?.unit==='M'?<label>Consumo real (M)<input type="text" inputMode="decimal" disabled={!canEdit||sheet.status!=='enfesto'||!!skipStock[sheet.id]} value={row.consumption} onChange={e=>changeRow(i,{consumption:e.target.value})} placeholder="Informe metros usados"/></label>:<div className="enfesto-consumption-readonly"><span>Consumo automático (KG)</span><strong>{Number.isFinite(calculatedKg({...row,weightPerLayer:sharedWeight}))?number(calculatedKg({...row,weightPerLayer:sharedWeight})): '—'} KG</strong></div>}
        </div>
        <div className="enfesto-color-footer"><span>Consumo calculado: <strong>{Number.isFinite(consumption)?number(consumption):'—'} {stock?.unit||'KG'}</strong></span><label className="enfesto-check"><input type="checkbox" disabled={!canEdit||sheet.status!=='enfesto'} checked={row.checked} onChange={e=>changeRow(i,{checked:e.target.checked})}/> Cor cortada e conferida</label></div>
       </article>;
      })}
     </div>
     <label className="enfesto-notes">Observações do enfesto<textarea rows={3} maxLength={500} disabled={!canEdit||sheet.status!=='enfesto'} value={draft.notes} onChange={e=>saveEdit({...draft,notes:e.target.value})} placeholder="Detalhes do corte, aproveitamento, perda de tecido ou observações..."/></label>
     {sheet.status==='enfesto'&&<div className="enfesto-final-panel">
      <label className="enfesto-no-stock"><input type="checkbox" checked={!!skipStock[sheet.id]} onChange={e=>setSkipStock(old=>({...old,[sheet.id]:e.target.checked}))}/> Finalizar sem baixa de estoque <small>(use apenas se o tecido não estiver cadastrado; ficará registrado)</small></label>
      <div className="enfesto-actions"><button type="button" className="outline-button" disabled={busy||!canEdit} onClick={()=>void saveDraft()}><Save size={17}/> Salvar progresso</button><button type="button" className="primary-button" disabled={busy||!canEdit} onClick={requestFinalize}><ShieldCheck size={17}/>{busy?'Salvando...':'Finalizar Enfesto e liberar ficha'}</button></div>
      <p>Esta etapa não cria a OC de pagamento. A OC será criada quando o distribuidor escolher o costureiro e confirmar o envio da ficha.</p>
     </div>}
     {sheet.status!=='enfesto'&&<div className="enfesto-finished"><PackageCheck size={18}/> Enfesto concluído. Ficha liberada para a etapa de distribuição. {job?.stockConfirmed?'Baixa de tecido registrada no estoque.':'Sem baixa de estoque registrada.'}</div>}
    </>}
   </section>
  </div>
  {confirmFinish&&active&&createPortal(<div className="enfesto-confirm-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)setConfirmFinish(null)}}>
   <section className="enfesto-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="enfesto-confirm-title" aria-describedby="enfesto-confirm-description">
    <span className="enfesto-confirm-icon"><ShieldCheck size={27}/></span>
    <span className="enfesto-confirm-kicker">CONFIRMAÇÃO DE ENFESTO</span>
    <h2 id="enfesto-confirm-title">OC {confirmFinish.oc} — Confirmar como FEITO?</h2>
    <p id="enfesto-confirm-description">Ao confirmar, o enfesto da <strong>OC {confirmFinish.oc}</strong> será marcado como <strong>CONCLUÍDO</strong> e sua ficha ficará disponível no <strong>CENTRO DE DISTRIBUIÇÃO → Distribuir fichas</strong>.</p>
    <div className="enfesto-confirm-stock"><AlertTriangle size={17}/><span>{confirmFinish.noStock?'A conclusão será registrada SEM baixa de estoque.':'O tecido será baixado do estoque por cor. A baixa é definitiva e não será repetida.'}</span></div>
    <div className="enfesto-confirm-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>setConfirmFinish(null)}>Cancelar</button><button type="button" className="primary-button" disabled={busy||sheet?.id!==confirmFinish.sheetId} onClick={()=>void finalize()}><CheckCircle2 size={17}/>{busy?'Confirmando...':'Confirmar OC '+confirmFinish.oc+' e enviar à Distribuição'}</button></div>
   </section>
  </div>,document.body)}
  {printSheet&&active&&createPortal(<SheetPrint sheet={printSheet}/>,document.body)}
 </div>;
}
