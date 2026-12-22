import { createPortal } from 'react-dom';
import SheetPrint, { printDates, type PrintableSheet, type SheetColorRow } from './SheetPrint';
import { useContext, useEffect, useMemo, useState, useRef, type MouseEvent } from 'react';
import type { User } from 'firebase/auth';
import type { Firestore, DocumentData, UpdateData } from 'firebase/firestore';
import { collection, doc, getDoc, getDocs, query as fsQuery, where, runTransaction, onSnapshot, serverTimestamp, setDoc, updateDoc, writeBatch, deleteDoc } from 'firebase/firestore';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronDown, ClipboardList, Clock3, Copy, Download, Edit3, Filter, Plus, Search, ShieldAlert, Trash2, Wallet, X } from 'lucide-react';
import { MODEL_TYPE_OPTIONS, matchesModelSearch, matchesModelType, type ModelType } from './lib/modelTypes';
import { PageActiveContext, readPageMemory, usePageMemory } from './lib/pageMemory';
import {isProtectedProductionOc} from './lib/sheetOcSequence';
import { safeProviderMessage } from './lib/safeMessage';
import { describeChanges, logActivity } from './lib/activityLog';
import { currentAccountingMonth as monthNow, accountingMonthLabel as monthLabel, paymentMonth as monthOfPaidDate } from './lib/monthlyAccounting';
import { parseFinanceNumber as num } from './lib/financeNumbers';
import { workshopKey, canonicalWorkshopName } from './lib/workshopNames';
import {TAILORS,canSewType,normalizedGarmentType,type ReferencePrice} from './lib/referencePrices';
import { suggestOrderPiecePrice, type PriceWorkshop } from './lib/orderPriceSuggestion';

// Ordem de Corte: documentos separados de production_samples, sem alterar as OCs da tela Cortes.
// Todas as datas são apresentadas como DD/MM/AAAA e armazenadas como texto; assim, dados legados ficam intactos.
type DataField = 'oc'|'ref'|'model'|'office'|'qty'|'piecePrice'|'entry'|'sent'|'due'|'status'|'deliveredFlag'|'deliveredAt'|'defects'|'discountPiece'|'discountTotal'|'total'|'paidAt'|'paymentDone';
type View = 'summary'|'dates'|'finance'|'all';
type Order = Record<DataField, string> & {id: string; source: string; manualTotal: boolean; createdBy?: string; createdAt?: unknown; paymentEligibleFrom?: string; storedOffice?: string};
type Props = {db: Firestore; user: User; canEdit: boolean; canReassignTailor:boolean; isAdmin: boolean};
const names: Record<DataField,string> = {
  oc:'OC',ref:'REF',model:'Modelo / peça',office:'Costureiro / oficina',qty:'Quantidade',piecePrice:'Valor por peça',entry:'Data de entrada',sent:'Data de envio',due:'Prazo de 10 dias',status:'Produção',deliveredFlag:'Entregue (planilha)',deliveredAt:'Data de entrega',defects:'Faltas / defeitos',discountPiece:'Desconto por peça',discountTotal:'Desconto total',total:'Valor a pagar',paidAt:'Data pagamento',paymentDone:'Pagamento'
};
const fields = Object.keys(names) as DataField[];
const cols: Record<View,DataField[]> = {
  summary:['oc','ref','model','office','qty','status','sent','due','deliveredAt','piecePrice','total','paymentDone','paidAt'],
  dates:['oc','ref','model','office','entry','sent','due','status','deliveredAt','paidAt'],
  finance:['oc','model','office','qty','piecePrice','defects','discountPiece','discountTotal','total','paymentDone','paidAt'],
  all:fields
};
const fresh = (): Order => ({...Object.fromEntries(fields.map(k=>[k,''])),id:'',source:'manual',manualTotal:false} as unknown as Order);
const fromData = (id:string, d:DocumentData):Order => ({...fresh(),...Object.fromEntries(fields.map(k=>[k,typeof d[k]==='string'?d[k]:String(d[k]??'')])),id,office:canonicalWorkshopName(d.office),storedOffice:String(d.office||''),source:String(d.source||'manual'),manualTotal:d.manualTotal===true,createdBy:d.createdBy,createdAt:d.createdAt,paymentEligibleFrom:String(d.paymentEligibleFrom||'')});
const errorText=(e:unknown)=>{const x=e as {code?:string;message?:string};return x?.code?.includes('permission-denied')?'Permissão negada. Confira se seu perfil tem acesso à área Ordem de Corte.':safeProviderMessage(x?.message,'Falha ao salvar.')};
const brl=(n:number)=>Number.isFinite(n)?n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'—';
const money=(s:string)=>{const n=num(s);return Number.isFinite(n)?brl(n):'—'};
const moneyText=(n:number)=>Number.isFinite(n)?brl(Math.max(0,n)):' ';
const integer=(s:string)=>Math.max(0,Math.floor(Number(s)||0));
const toISO=(text:string):string=>{
  const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());if(!m)return '';
  const day=+m[1],month=+m[2],year=+m[3],date=new Date(year,month-1,day);
  return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day?`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`:'';
};
const toBR=(iso:string)=>/^\d{4}-\d\d-\d\d$/.test(iso)?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:'';
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const after=(iso:string,days:number)=>{const y=+iso.slice(0,4),m=+iso.slice(5,7)-1,d=+iso.slice(8);if(!toISO(toBR(iso)))return '';const x=new Date(y,m,d+days);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')};
const nextMonday=(iso:string)=>{const d=new Date(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8));return after(iso,(8-d.getDay())%7||7)};
/** Entregue, mas fora dos pagamentos. Usa o campo que as regras do Firestore já aceitam. */
const NO_PAYMENT='9999-12-31';
const paymentAvailable=(o:Order,date:string)=>!o.paymentEligibleFrom||o.paymentEligibleFrom<=date;
const friday=(iso:string)=>{const d=new Date(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8));return after(iso,(5-d.getDay()+7)%7)};
const norm=(s:string)=>workshopKey(s);
const officeLabel=(name:string)=>canonicalWorkshopName(name)||'SEM COSTUREIRO';
const done=(o:Order)=>o.status.trim().toUpperCase()==='ENTREGUE';
// Atraso é calculado apenas para pedidos ainda não entregues e com prazo válido já vencido.
// O campo due original nunca é alterado por esta regra.
const overdue=(o:Order, referenceDate:string)=>!done(o)&&!!toISO(o.due)&&toISO(o.due)<referenceDate;
const paid=(o:Order)=>o.paymentDone.trim().toUpperCase()==='OK';
const calcDiscount=(o:Order):number|null=>o.defects.trim()&&o.discountPiece.trim()&&Number.isFinite(num(o.defects))&&Number.isFinite(num(o.discountPiece))?integer(o.defects)*num(o.discountPiece):null;
const calcNet=(o:Order):number|null=>o.qty.trim()&&o.piecePrice.trim()&&Number.isFinite(num(o.qty))&&Number.isFinite(num(o.piecePrice))?Math.max(0,integer(o.qty)*num(o.piecePrice)-(Number.isFinite(num(o.discountTotal))?num(o.discountTotal):0)):null;
const recalc=(o:Order):Order=>{const v={...o},discount=calcDiscount(v);if(discount!==null)v.discountTotal=moneyText(discount);const net=calcNet(v);if(!v.manualTotal&&net!==null)v.total=moneyText(net);return v};
const csvEsc=(s:unknown)=>'"'+String(s??'').replace(/"/g,'""')+'"';
function download(data:string,name:string,type='text/csv;charset=utf-8') {const blob=new Blob(['\ufeff',data],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000)}
const dateKeys=new Set<DataField>(['entry','sent','due','deliveredAt','paidAt']);
const numberKeys=new Set<DataField>(['qty','defects']);
const moneyKeys=new Set<DataField>(['piecePrice','discountPiece','discountTotal','total']);
// Somente fichas criadas a partir desta versao recebem ID `ficha_...`.
// O fluxo automatico usa o mesmo ID na OC, sem alterar as regras do Firestore.
// OCs manuais, importadas e fichas antigas nao mostram o botao de PDF.
const hasNewProductionSheet=(o:Order)=>(o.id.startsWith('ficha_')&&o.source==='manual')||isProtectedProductionOc(o.oc);
const normalizedOC=(oc:string)=>oc.trim().normalize('NFKC').toLocaleUpperCase('pt-BR').replace(/\s+/g,' ');
const sampleIdForOc=(oc:string)=>`oc_${encodeURIComponent(normalizedOC(oc))}`;
const PAGE=75;
const monthOfPaid=(o:Order)=>monthOfPaidDate(o.paidAt);
export default function CutOrders({db,user,canEdit,canReassignTailor,isAdmin}:Props){
  const pageActive=useContext(PageActiveContext);
  const pageMemoryKey = `mb-referencias:${user.uid}:orders`;
  const currentDate=today();
  const [initialPageState] = useState(() => readPageMemory(pageMemoryKey, { query: '', typeFilter: 'all' as ModelType, office: 'all', production: 'all', payFilter: 'all', view: 'summary' as View, count: PAGE, fridayDate: friday(today()), showFriday: false }));
  const [rows,setRows]=useState<Order[]>([]),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
  const [alert,setAlert]=useState(''),[notice,setNotice]=useState('');
  const [deleteTarget,setDeleteTarget]=useState<Order|null>(null);
  const [deliveryTarget,setDeliveryTarget]=useState<Order|null>(null);
  const [transfer,setTransfer]=useState<{order:Order;sheetId:string;sheetOffice:string;options:string[]}|null>(null);
  const [transferOffice,setTransferOffice]=useState('');
  const [printSheet,setPrintSheet]=useState<PrintableSheet|null>(null);
  const [loadingFicha,setLoadingFicha]=useState<string|null>(null);
  // Preços são lidos apenas enquanto o formulário de OC estiver aberto.
  // Nenhuma tabela é carregada repetidamente enquanto o usuário digita.
  const [referencePrices,setReferencePrices]=useState<ReferencePrice[]>([]);
  const [priceWorkshops,setPriceWorkshops]=useState<PriceWorkshop[]>([]);
  const [priceDataLoading,setPriceDataLoading]=useState(false);
  const [priceLookupWarning,setPriceLookupWarning]=useState('');
  const priceEditedByUser=useRef(false);
  const [query,setQuery]=useState(String(initialPageState.query || '')),[typeFilter,setTypeFilter]=useState<ModelType>((initialPageState.typeFilter as ModelType)||'all'),[office,setOffice]=useState(String(initialPageState.office||'all')),[production,setProduction]=useState(String(initialPageState.production||'all')),[payFilter,setPayFilter]=useState(String(initialPageState.payFilter||'all'));
  const [count,setCount]=useState(Number(initialPageState.count)||PAGE),[editing,setEditing]=useState<Order|null>(null),[draft,setDraft]=useState<Order|null>(null);
  const [fridayDate,setFridayDate]=useState(()=>friday(today())),[showFriday,setShowFriday]=useState(!!initialPageState.showFriday);
  // Cada sexta-feira é uma lista independente. Seleções da semana anterior
  // permanecem arquivadas na chave da data antiga e NÃO passam à nova semana.
  const priceSuggestion=useMemo(()=>draft?suggestOrderPiecePrice(
    draft.ref,draft.model,draft.office,referencePrices,priceWorkshops):null,
    [draft?.ref,draft?.model,draft?.office,referencePrices,priceWorkshops]);
  // Busca uma vez por abertura do formulário, respeitando permissões do Spark.
  const pricePanelOpen=!!draft&&pageActive;
  useEffect(()=>{
    if(!pricePanelOpen)return;
    let cancelled=false;
    setPriceDataLoading(true);
    setPriceLookupWarning('');
    Promise.allSettled([
      getDocs(collection(db,'reference_prices')),
      getDocs(collection(db,'workshops'))
    ]).then(([priceResult,workshopResult])=>{
      if(cancelled)return;
      if(priceResult.status==='fulfilled'){
        setReferencePrices(priceResult.value.docs.map(d=>({
          reference:String(d.data().reference||''),
          type:String(d.data().type||''),
          price:String(d.data().price||'')
        })));
      }else{
        setReferencePrices([]);
      }
      if(workshopResult.status==='fulfilled'){
        setPriceWorkshops(workshopResult.value.docs.map(d=>({
          name:String(d.data().name||''),
          specialPrices:Array.isArray(d.data().specialPrices)?d.data().specialPrices:[]
        })));
      }else{
        setPriceWorkshops([]);
      }
      if(priceResult.status==='rejected'||workshopResult.status==='rejected')
        setPriceLookupWarning('Não foi possível consultar todos os preços cadastrados. Confira o valor sugerido ou informe manualmente.');
    }).finally(()=>{if(!cancelled)setPriceDataLoading(false)});
    return()=>{cancelled=true};
  },[db,pricePanelOpen]);
  // Não substitui valores que a pessoa digitou manualmente nem preços de OCs antigas.
  useEffect(()=>{
    if(!draft||!priceSuggestion||priceEditedByUser.current)return;
    setDraft(previous=>{
      if(!previous||priceEditedByUser.current||previous.piecePrice===priceSuggestion.price)return previous;
      return recalc({...previous,piecePrice:priceSuggestion.price,manualTotal:false});
    });
  },[draft?.ref,draft?.model,draft?.office,priceSuggestion?.price]);
  // A impressão é renderizada em um portal diretamente no body, com o CSS A4
  // compartilhado por Fichas de Produção. O navegador oferece "Salvar como PDF".
  useEffect(()=>{
    if(!printSheet||!pageActive)return;
    const originalTitle=document.title;
    document.title=`Ficha_OC_${printSheet.oc.replace(/[^a-zA-Z0-9_-]+/g,'_')}`;
    const timer=window.setTimeout(()=>window.print(),350);
    return()=>{window.clearTimeout(timer);document.title=originalTitle};
  },[printSheet,pageActive]);
  useEffect(()=>{
    const finish=()=>setPrintSheet(null);
    window.addEventListener('afterprint',finish);
    return()=>window.removeEventListener('afterprint',finish);
  },[]);
  // Cada nova semana abre a próxima sexta-feira, mesmo com a aba aberta ou em segundo plano.
  const paymentWeekRef=useRef(friday(today()));
  useEffect(()=>{
    const check=()=>{
      const next=friday(today());
      if(next===paymentWeekRef.current)return;
      paymentWeekRef.current=next;
      setFridayDate(next);
      setPaymentSearch('');
      setPaymentPickerOpen(false);
      setPaymentPrepare(null);
      setNotice('Nova semana de pagamentos. As OCs pagas continuam no histórico.');
    };
    check();
    document.addEventListener('visibilitychange',check);window.addEventListener('focus',check);
    const interval=window.setInterval(check,60000);
    return()=>{document.removeEventListener('visibilitychange',check);window.removeEventListener('focus',check);window.clearInterval(interval)};
  },[pageActive]);
  const [paymentMonth,setPaymentMonth]=useState(()=>monthNow());
  useEffect(()=>{
    let last=monthNow();
    const check=()=>{const next=monthNow();if(next!==last){setPaymentMonth(previous=>previous===last?next:previous);last=next;}};
    document.addEventListener('visibilitychange',check);window.addEventListener('focus',check);
    const interval=window.setInterval(check,60000);
    return()=>{document.removeEventListener('visibilitychange',check);window.removeEventListener('focus',check);window.clearInterval(interval)};
  },[]);
  const tableRef=useRef<HTMLDivElement>(null),railRef=useRef<HTMLDivElement>(null);
  const [tableWidth,setTableWidth]=useState(1640);
  const [pixByOffice,setPixByOffice]=useState<Map<string,string>>(new Map());
  const [monthlyDetailsOpen,setMonthlyDetailsOpen]=useState(false);
  const [weekHistoryOpen,setWeekHistoryOpen]=useState(false);
  const [openWeeks,setOpenWeeks]=useState<string[]>([]);
  const [weekLimit,setWeekLimit]=useState(8);
  const [weekSearch,setWeekSearch]=useState('');
  // Inclusões manuais ficam neste dispositivo e nesta sexta-feira; somente a confirmação
  // de pagamento altera o Firestore e sincroniza com os outros usuários.
  const paymentQueueStorageKey=`mb-referencias:${user.uid}:sexta-ocs-selecionadas-v1`;
  const [paymentQueue,setPaymentQueue]=useState<Record<string,string[]>>(()=>{
    try{
      const cached=JSON.parse(window.localStorage.getItem(paymentQueueStorageKey)||'{}') as unknown;
      if(!cached || typeof cached!=='object' || Array.isArray(cached))return {};
      return Object.fromEntries(Object.entries(cached).filter(([key,ids])=>/^\d{4}-\d{2}-\d{2}$/.test(key)&&Array.isArray(ids))
        .map(([key,ids])=>[key,(ids as unknown[]).filter((value):value is string=>typeof value==='string').slice(0,250)]));
    }catch{return {}}
  });
  useEffect(()=>{try{window.localStorage.setItem(paymentQueueStorageKey,JSON.stringify(paymentQueue))}catch{/* armazenamento opcional */}},[paymentQueue,paymentQueueStorageKey]);
  const [paymentSearch,setPaymentSearch]=useState('');
  const [paymentPickerOpen,setPaymentPickerOpen]=useState(false);
  const [paymentPrepare,setPaymentPrepare]=useState<{order:Order;date:string}|null>(null);
  const [paymentQty,setPaymentQty]=useState('');
  const [paymentPiecePrice,setPaymentPiecePrice]=useState('');
  const [paymentTotal,setPaymentTotal]=useState('');
  const [paymentDeliveredAt,setPaymentDeliveredAt]=useState('');
  const [paymentDefects,setPaymentDefects]=useState('');
  const [paymentDiscountPiece,setPaymentDiscountPiece]=useState('');
  const [paymentManualTotal,setPaymentManualTotal]=useState(false);

  const selectMonth=(month:string)=>{
    setPaymentMonth(month);
    setMonthlyDetailsOpen(false);
  };
  usePageMemory(pageMemoryKey, { query, typeFilter, office, production, payFilter, count, fridayDate,showFriday }, !loading);
  useEffect(()=>{return onSnapshot(collection(db,'cut_orders'),s=>{setRows(s.docs.map(x=>fromData(x.id,x.data())).sort((a,b)=>(Number(b.oc)||0)-(Number(a.oc)||0)));setLoading(false);setAlert('')},e=>{setAlert(errorText(e));setLoading(false)})},[db]);
  // Carrega chaves PIX apenas quando o editor abre o fechamento de sexta.
  // As permissões do Firestore permitem somente a quem pode editar OCs acessar esses contatos.
  useEffect(()=>{if(!pageActive||!showFriday||!canEdit){setPixByOffice(new Map());return;}
    return onSnapshot(collection(db,'workshops'),snap=>{const next=new Map<string,string>();for(const item of snap.docs){const data=item.data();const name=norm(String(data.name||'')),pix=String(data.pix||'').trim();if(name&&pix&&!next.has(name))next.set(name,pix)}setPixByOffice(next)},()=>setPixByOffice(new Map()));
  },[db,pageActive,showFriday,canEdit]);
  // Mede somente a largura da tabela, sem observar o contêiner de rolagem.
  // Isso evita ciclos de layout e renderização enquanto arrastamos a barra horizontal.
  useEffect(()=>{if(!pageActive||showFriday||!tableRef.current)return;
    const table=tableRef.current.querySelector('table');if(!table)return;
    let frame=0;
    const update=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;const width=Math.ceil(table.scrollWidth);setTableWidth(old=>old===width?old:width)})};
    update();const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(update):null;
    observer?.observe(table);
    return()=>{observer?.disconnect();if(frame)cancelAnimationFrame(frame)};
  },[pageActive,showFriday,count,rows.length]);
  const scrollRail=(left:number)=>{if(tableRef.current&&Math.abs(tableRef.current.scrollLeft-left)>1)tableRef.current.scrollLeft=left};
  const scrollBody=(left:number)=>{if(railRef.current&&Math.abs(railRef.current.scrollLeft-left)>1)railRef.current.scrollLeft=left};
  const copyPix=async(pix:string,name:string)=>{try{await navigator.clipboard.writeText(pix);notify(`Chave PIX de ${name} copiada.`)}catch{notify('Não foi possível copiar automaticamente o PIX. Selecione o texto e copie.',true)}};
  const offices=useMemo(()=>[...new Map(rows.map(x=>[norm(x.office),officeLabel(x.office)])).entries()].filter(([k])=>k).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')),[rows]);
  const filtered=useMemo(()=>rows.filter(o=>matchesModelType(o.model,typeFilter)&&(!query||norm([o.oc,o.ref,o.model,o.office].join(' ')).includes(norm(query))||matchesModelSearch(o.model,query))&&(office==='all'||norm(o.office)===office)&&(production==='all'||(production==='done'?done(o):production==='overdue'?overdue(o,currentDate):!done(o)))&&(payFilter==='all'||(payFilter==='paid'?paid(o):!paid(o)&&o.paymentEligibleFrom!=='9999-12-31'))),[rows,query,typeFilter,office,production,payFilter,currentDate]);
  const overdueCount=useMemo(()=>rows.filter(o=>overdue(o,currentDate)).length,[rows,currentDate]);
  // Os cartões de resumo filtram a planilha; tocar novamente no filtro ativo exibe todas as OCs.
  // A mudança é apenas local: nenhum dado de OC ou pagamento é gravado.
  const summaryFilter=(target:'all'|'progress'|'overdue'|'done'|'pending')=>{
    const active=target==='all' ? production==='all'&&payFilter==='all'
      : target==='pending' ? production==='done'&&payFilter==='pending'
      : production===target&&payFilter==='all';
    const next=target!=='all'&&active?'all':target;
    setShowFriday(false);
    setQuery('');
    setTypeFilter('all');
    setOffice('all');
    setProduction(next==='pending'?'done':next);
    setPayFilter(next==='pending'?'pending':'all');
    setCount(PAGE);
  };
  const activeSummary=(key:'all'|'progress'|'overdue'|'done'|'pending')=>key==='all'
    ? production==='all'&&payFilter==='all'
    : key==='pending'?production==='done'&&payFilter==='pending'
    : production===key&&payFilter==='all';
  
  const manualPaymentIds=(paymentQueue[fridayDate]||[]).filter(id=>rows.some(o=>o.id===id&&!paid(o)));
  // Histórico pendente sempre visível a partir do Firestore, independente da seleção semanal.
  const awaitingPayment=useMemo(()=>rows.filter(o=>done(o)&&!paid(o)).filter(o=>o.paymentEligibleFrom!=='9999-12-31'),[rows]);
  // OCs ENTREGUES e NÃO PAGAS vêm diretamente do Firestore, inclusive de
  // semanas anteriores. Seleções locais não podem esconder uma entrega real.
  // A sexta-feira selecionada define o fechamento; entregas futuras ficam fora.
  const eligible=useMemo(()=>awaitingPayment.filter(o=>(!toISO(o.deliveredAt)||toISO(o.deliveredAt)<=fridayDate)&&paymentAvailable(o,fridayDate)),[awaitingPayment,fridayDate]);
  // Mesmo incompletas, as entregues aparecem na área de pagamento para conferência.
  const review=useMemo(()=>eligible.filter(o=>!toISO(o.deliveredAt)
    ||!/^\d{1,12}$/.test(o.qty.trim())||!(Number(o.qty)>0)
    ||!(num(o.total)>0)||(num(o.defects)>0&&!(num(o.discountPiece)>0))),[eligible]);
  const reviewIds=useMemo(()=>new Set(review.map(o=>o.id)),[review]);
  const readyForPayment=useMemo(()=>eligible.filter(o=>!reviewIds.has(o.id)),[eligible,reviewIds]);
  const paymentMatches=useMemo(()=>{
    const search=norm(paymentSearch.trim());
    if(!search)return [];
    return rows.filter(o=>!paid(o)&&norm([o.oc,o.ref,o.model,o.office].join(' ')).includes(search))
      .sort((a,b)=>Number(b.oc)-Number(a.oc)).slice(0,14);
  },[rows,paymentSearch]);
  const groups=useMemo(()=>{const m=new Map<string,{name:string;list:Order[];total:number}>();eligible.forEach(o=>{const key=norm(o.office);const item: {name:string;list:Order[];total:number}=m.get(key)||{name:officeLabel(o.office),list:[],total:0};item.list.push(o);if(!reviewIds.has(o.id))item.total+=num(o.total);m.set(key,item)});return [...m.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))},[eligible,reviewIds]);
  const notify=(msg:string,isErr=false)=>{setAlert(isErr?msg:'');setNotice(isErr?'':msg)};
  const prepareTailorTransfer=async(order:Order,proposedOffice='')=>{
    if(!canReassignTailor||busy)return;
    setBusy(true);setAlert('');
    try{
      const matching=(await getDocs(fsQuery(collection(db,'production_sheets'),where('oc','==',order.oc)))).docs
        .filter(x=>x.data().status==='assigned');
      if(matching.length>1)throw Error('Existem várias fichas enviadas para esta OC. Confira as fichas antes de alterar.');
      const sheet=matching[0]?.data();
      const sheetOffice=canonicalWorkshopName(String(sheet?.assignedTailor||''));
      const registered=(await getDocs(collection(db,'workshops'))).docs.map(x=>x.data());
      const model=String(order.model||'');
      const type=normalizedGarmentType(String(sheet?.pieceType||(/BERMUDA/i.test(model)?'Bermuda':/CAL[ÇC]A/i.test(model)?'Calça':/CAMISA|CAMISETA/i.test(model)?'Camiseta':'')));
      const names=[...new Map([...TAILORS,...registered.map(w=>String(w.name||''))].map(name=>[workshopKey(name),canonicalWorkshopName(name)] as [string,string])).values()];
      const options=names.filter(name=>((workshopKey(name)!==workshopKey(order.office)||!!sheet&&workshopKey(name)===workshopKey(sheetOffice))
        && (!type||canSewType(name,type,registered.filter(w=>workshopKey(String(w.name||''))===workshopKey(name)).flatMap(w=>Array.isArray(w.types)?w.types:[])))))
        .sort((a,b)=>a.localeCompare(b,'pt-BR'));
      if(proposedOffice && !sheet && !options.some(name=>workshopKey(name)===workshopKey(proposedOffice))) options.push(canonicalWorkshopName(proposedOffice));
      if(proposedOffice && !options.some(name=>workshopKey(name)===workshopKey(proposedOffice))) throw Error('Selecione um costureiro cadastrado e compatível com a peça para sincronizar a ficha.');
      if(!options.length)throw Error('Nenhum costureiro compatível com este tipo de peça. Confira as categorias nas Oficinas.');
      setTransfer({order,sheetId:matching[0]?.id||'',sheetOffice,options});setTransferOffice(proposedOffice ? canonicalWorkshopName(proposedOffice) : '');
      setDraft(null);
    }catch(e){notify('Não foi possível preparar a troca: '+safeProviderMessage(e),true)}
    finally{setBusy(false)}
  };
  const confirmTailorTransfer=async()=>{
    if(!transfer||!transferOffice||!canReassignTailor||busy)return;
    const target=canonicalWorkshopName(transferOffice),previous=canonicalWorkshopName(transfer.order.office);
    if(!transfer.options.some(x=>workshopKey(x)===workshopKey(target)))return notify('Costureiro não autorizado para esta peça.',true);
    if(!window.confirm('Transferir OC '+transfer.order.oc+' de '+previous+' para '+target+'? Os valores e pagamentos serão preservados.'))return;
    setBusy(true);setAlert('');
    try{
      const orderRef=doc(db,'cut_orders',transfer.order.id);
      const currentOrder=await getDoc(orderRef);
      if(!currentOrder.exists()||currentOrder.data().oc!==transfer.order.oc
        ||workshopKey(canonicalWorkshopName(String(currentOrder.data().office||'')))!==workshopKey(previous))
        throw Error('Esta OC foi alterada em outro aparelho. Atualize a lista.');
      const batch=writeBatch(db);
      if(transfer.sheetId){
        const sheetRef=doc(db,'production_sheets',transfer.sheetId);
        const sheet=await getDoc(sheetRef);
        if(!sheet.exists()||sheet.data().status!=='assigned'||sheet.data().oc!==transfer.order.oc
          ||workshopKey(canonicalWorkshopName(String(sheet.data().assignedTailor||'')))!==workshopKey(transfer.sheetOffice))
          throw Error('A ficha foi alterada em outro aparelho. Atualize a lista.');
        if(workshopKey(target)===workshopKey(transfer.sheetOffice)&&workshopKey(target)===workshopKey(previous))
          throw Error('Ficha e OC já estão com o costureiro escolhido.');
        batch.update(sheetRef,{assignedTailor:target,reassignmentOrderId:orderRef.id,updatedAt:serverTimestamp(),updatedBy:user.uid});
        batch.update(orderRef,{office:target,reassignmentSheetId:sheetRef.id,updatedAt:serverTimestamp(),updatedBy:user.uid});
      }else{
        const matches=(await getDocs(fsQuery(collection(db,'production_sheets'),where('oc','==',transfer.order.oc)))).docs;
        if(matches.some(x=>x.data().status==='assigned')||currentOrder.data().reassignmentSheetId)
          throw Error('Esta OC possui uma ficha. Faça a transferência sincronizada pela ficha.');
        if(workshopKey(previous)===workshopKey(target))throw Error('O costureiro selecionado já está nesta OC.');
        batch.update(orderRef,{office:target,updatedAt:serverTimestamp(),updatedBy:user.uid});
      }
      batch.set(doc(collection(db,'audit_log')),{actorUid:user.uid,actorEmail:user.email||'',action:'tailor_reassignment',modelName:'OC '+transfer.order.oc,before:{oc:transfer.order.oc,office:previous,sheetOffice:transfer.sheetOffice||null},after:{oc:transfer.order.oc,office:target,withoutSheet:!transfer.sheetId},at:serverTimestamp()});
      await batch.commit();
      setTransfer(null);setTransferOffice('');
      notify('Costureiro da OC '+transfer.order.oc+' atualizado'+(transfer.sheetId?' também na ficha.':'. Esta OC não possui ficha vinculada.')+' Valores e pagamentos preservados.');
    }catch(e){notify('Falha na transferência: '+safeProviderMessage(e),true)}
    finally{setBusy(false)}
  };
  const open=(o?:Order)=>{if(!canEdit)return;priceEditedByUser.current=!!o?.piecePrice?.trim();setAlert('');setNotice('');setEditing(o||null);setDraft(o?{...o}:{...fresh(),id:'',status:'EM ANDAMENTO',paymentDone:'',source:'manual',manualTotal:false})};
  const unlock=(event:MouseEvent, o:Order)=>{if(canEdit&&event.detail>=3)open(o)};
  const queuePayment=(o:Order,date=fridayDate)=>{
    setPaymentQueue(previous=>({...previous,[date]:[...new Set([...(previous[date]||[]),o.id])]}));
  };
  const removeQueuedPayment=(id:string)=>{
    setPaymentQueue(previous=>({...previous,[fridayDate]:(previous[fridayDate]||[]).filter(value=>value!==id)}));
    notify('OC removida da seleção manual. Nenhum pagamento foi alterado.');
  };
  const estimatedPaymentTotal=(o:Order,qty:string,unit:string,defects=o.defects,discountPiece=o.discountPiece)=>{
    const defectiveCount=defects.trim()?num(defects):0;
    const defectiveValue=discountPiece.trim()?num(discountPiece):0;
    if(!Number.isSafeInteger(defectiveCount)||defectiveCount<0||!Number.isFinite(defectiveValue)||defectiveValue<0)return '';
    if(!/^\d{1,12}$/.test(qty.trim())||defectiveCount>Number(qty))return '';
    const calculated=calcNet({...o,qty,piecePrice:unit,defects,discountPiece,
      discountTotal:moneyText(defectiveCount*defectiveValue),manualTotal:false});
    return calculated!==null&&calculated>0?moneyText(calculated):'';
  };
  const preparePayment=(o:Order)=>{
    setPaymentQty(o.qty);
    setPaymentPiecePrice(o.piecePrice);
    setPaymentDeliveredAt(toISO(o.deliveredAt));
    setPaymentDefects(o.defects);
    setPaymentDiscountPiece(o.discountPiece);
    setPaymentTotal(o.total);
    setPaymentManualTotal(o.manualTotal||!o.piecePrice.trim());
    setPaymentPrepare({order:o,date:fridayDate});
    setAlert('');
  };
  const addPaymentOC=(o:Order)=>{
    if(!canEdit||busy)return;
    if(paid(o))return notify(`A OC ${o.oc} já está paga. Use “Desmarcar pagamento” antes de adicioná-la novamente.`,true);
    if(!done(o)){
      if(window.confirm(`A OC ${o.oc} está EM ANDAMENTO. Para incluí-la na sexta-feira, ela deve estar ENTREGUE. Abrir a edição para conferir a entrega?`))open(o);
      return;
    }
    if(toISO(o.deliveredAt)&&toISO(o.deliveredAt)>fridayDate)return notify(`A OC ${o.oc} foi entregue depois da sexta-feira escolhida. Selecione a sexta-feira correta para incluí-la.`,true);
    if(o.paymentEligibleFrom===NO_PAYMENT)return notify(`A OC ${o.oc} foi marcada como paga, sem semana. Para incluir em uma semana, edite a OC e mude “Quando entra nos pagamentos?”.`,true);
    if(!paymentAvailable(o,fridayDate))return notify(`A OC ${o.oc} foi programada para pagamento a partir de ${toBR(o.paymentEligibleFrom||'')}.`,true);
    if(o.paidAt.trim()&&!window.confirm(`A OC ${o.oc} possui data antiga de pagamento (${o.paidAt}), mas não está marcada como paga. Ao confirmar um novo pagamento, essa data será substituída. Continuar?`))return;
    setPaymentSearch('');
    if(eligible.some(candidate=>candidate.id===o.id)){
      if(reviewIds.has(o.id))preparePayment(o);
      else{setPaymentPickerOpen(false);notify('OC '+o.oc+' já aparece automaticamente em Pagamentos. Nenhuma OC foi marcada como paga.')}
      return;
    }
    if(!toISO(o.deliveredAt)||!/^\d{1,12}$/.test(o.qty.trim())||!(Number(o.qty)>0)||!(num(o.total)>0)
      ||(num(o.defects)>0&&!(num(o.discountPiece)>0))){
      preparePayment(o);
      return;
    }
    queuePayment(o);
    setPaymentPickerOpen(false);
    notify(`OC ${o.oc} adicionada à relação de pagamento de ${toBR(fridayDate)}. Ela ainda NÃO foi marcada como paga.`);
  };
  const savePaymentDetails=async()=>{
    if(!canEdit||busy||!paymentPrepare)return;
    const {order,date}=paymentPrepare;
    const qty=paymentQty.trim(),piecePrice=paymentPiecePrice.trim(),total=paymentTotal.trim();
    const deliveredAt=toBR(paymentDeliveredAt);
    const defects=paymentDefects.trim()||'0';
    const discountPiece=paymentDiscountPiece.trim()||'0';
    const defectsCount=num(defects),defectUnit=num(discountPiece);
    if(!paymentDeliveredAt||!toISO(deliveredAt)||toISO(deliveredAt)>date)
      return notify('Informe a data real da entrega. Ela não pode ser posterior à sexta-feira escolhida.',true);
    if(!/^\d{1,12}$/.test(qty)||!Number.isSafeInteger(Number(qty))||Number(qty)<=0)
      return notify('Informe uma quantidade inteira maior que zero, com até 12 dígitos.',true);
    if(!Number.isSafeInteger(defectsCount)||defectsCount<0||defectsCount>Number(qty))
      return notify('A quantidade com defeito deve ser inteira, não negativa e não pode passar da quantidade entregue.',true);
    if(!Number.isFinite(defectUnit)||defectUnit<0)
      return notify('Informe um valor de desconto válido por peça defeituosa.',true);
    if(defectsCount>0&&defectUnit<=0)
      return notify('Informe quanto será descontado por peça defeituosa.',true);
    if(piecePrice&&(!Number.isFinite(num(piecePrice))||num(piecePrice)<=0))
      return notify('Confira o valor por peça ou informe um total manual.',true);
    const discountTotal=moneyText(defectsCount*defectUnit);
    if(!(Number.isFinite(num(total))&&num(total)>0))
      return notify('Informe o valor total a pagar, maior que zero.',true);
    if(!paymentManualTotal){
      const calculated=estimatedPaymentTotal(order,qty,piecePrice,defects,discountPiece);
      if(!calculated)return notify('Confira quantidade, preço e descontos: o total calculado precisa ser maior que zero.',true);
      if(Math.abs(num(calculated)-num(total))>0.02)
        return notify('O total calculado mudou. Clique em “Calcular valor final” ou ajuste o total manualmente.',true);
    }else if(!window.confirm('Você informou um valor total manual. Confirma que ele JÁ INCLUI o desconto das peças com defeito, para evitar desconto duplicado?')){
      return;
    }
    setBusy(true);
    try{
      const ref=doc(db,'cut_orders',order.id);
      const audit=doc(collection(db,'audit_log'));
      await runTransaction(db,async transaction=>{
        const current=await transaction.get(ref);
        if(!current.exists())throw Error('A OC não existe mais. Atualize a planilha.');
        const data=current.data();
        if(String(data.paymentDone||'').trim().toUpperCase()==='OK')
          throw Error('Esta OC já foi paga. Desmarque o pagamento antes de ajustar a entrega e os defeitos.');
        if(String(data.status||'').trim().toUpperCase()!=='ENTREGUE')
          throw Error('A OC não está mais marcada como ENTREGUE.');
        if(['qty','piecePrice','total','deliveredAt','defects','discountPiece','discountTotal'].some(k=>String(data[k]??'')!==String(order[k as DataField])))
          throw Error('Os dados desta OC mudaram em outro dispositivo. Feche e abra novamente para conferir.');
        transaction.update(ref,{
          qty,piecePrice,total,deliveredAt,defects,discountPiece,discountTotal,
          manualTotal:paymentManualTotal||!piecePrice,
          updatedAt:serverTimestamp(),updatedBy:user.uid
        });
        transaction.set(audit,{
          actorUid:user.uid,actorEmail:user.email||'',
          action:'conferiu_entrega_defeitos_oc',
          modelName:`OC ${order.oc} — ${officeLabel(order.office)}`,
          before:{qty:order.qty,piecePrice:order.piecePrice,deliveredAt:order.deliveredAt,defects:order.defects,discountPiece:order.discountPiece,discountTotal:order.discountTotal,total:order.total},
          after:{qty,piecePrice,deliveredAt,defects,discountPiece,discountTotal,total},
          at:serverTimestamp()
        });
      });
      queuePayment(order,date);
      setPaymentPickerOpen(false);
      setPaymentPrepare(null);
      notify(`Entrega, defeitos e valor da OC ${order.oc} salvos. OC adicionada à sexta-feira; pagamento continua PENDENTE.`);
    }catch(e){notify('Não foi possível salvar a conferência: '+errorText(e),true)}
    finally{setBusy(false)}
  };
  const undoPaid=async(o:Order)=>{
    if(!canEdit||busy||!paid(o))return;
    if(!window.confirm(`DESMARCAR PAGAMENTO da OC ${o.oc} (${officeLabel(o.office)})?\\nValor registrado: ${money(o.total)}. Data: ${o.paidAt||'não informada'}.\\nO status voltará para PENDENTE e a data será apagada. Isso NÃO estorna nenhuma transferência bancária.`))return;
    setBusy(true);
    try{
      const ref=doc(db,'cut_orders',o.id),audit=doc(collection(db,'audit_log'));
      await runTransaction(db,async transaction=>{
        const current=await transaction.get(ref);
        if(!current.exists())throw Error('OC não encontrada. Atualize a planilha.');
        const data=current.data();
        if(String(data.paymentDone||'').trim().toUpperCase()!=='OK')throw Error('O pagamento já foi desmarcado em outro aparelho.');
        if(String(data.paidAt||'')!==o.paidAt)throw Error('A data deste pagamento mudou. Atualize antes de desmarcar.');
        transaction.update(ref,{paymentDone:'',paidAt:'',updatedAt:serverTimestamp(),updatedBy:user.uid});
        transaction.set(audit,{
          actorUid:user.uid,actorEmail:user.email||'',action:'desmarcou_pagamento_oc',
          modelName:`OC ${o.oc} — ${officeLabel(o.office)}`,
          before:{paymentDone:'OK',paidAt:o.paidAt,total:o.total},
          after:{paymentDone:'',paidAt:''},at:serverTimestamp()
        });
      });
      notify(`Pagamento da OC ${o.oc} desmarcado. A data foi apagada e a OC voltou a PENDENTE. Nenhuma transferência bancária foi realizada.`);
    }catch(e){notify('Não foi possível desmarcar: '+errorText(e),true)}
    finally{setBusy(false)}
  };

  const fieldChange=(key:DataField,value:string)=>{
    if(key==='piecePrice')priceEditedByUser.current=true;
    if(key==='ref')priceEditedByUser.current=false;
    setDraft(current=>{
      if(!current)return current;
      const next={...current,[key]:value};
      if(key==='office')next.office=value;
      if(key==='sent')next.due=value?toBR(after(toISO(value),10)):'';
      if(key==='total')next.manualTotal=true;
      // A sugestão antiga não deve continuar quando a REF ou o tipo mudou.
      if((key==='ref'||key==='model'||(key==='office'&&!editing))&&!priceEditedByUser.current){
        next.piecePrice='';
        next.total='';
        next.manualTotal=false;
      }
      if(key==='defects'||key==='discountPiece'){
        next.manualTotal=false;
        if(!next.defects.trim()||num(next.defects)===0){
          next.discountTotal='0,00';
        }else if(next.discountPiece.trim()&&Number.isFinite(num(next.discountPiece))){
          next.discountTotal=moneyText(Math.max(0,integer(next.defects)*num(next.discountPiece)));
        }else next.discountTotal='';
      }
      if(key==='qty'||key==='piecePrice'||key==='defects'||key==='discountPiece')return recalc(next);
      if(key==='status'&&value==='ENTREGUE'&&!next.deliveredAt)next.deliveredAt=toBR(today());
      return next;
    });
  };
  // Histórico de alterações: quem criou/editou/entregou a OC e o que mudou.
  const logOrderSave=(row:Order,previous?:Order|null)=>{
    const label='OC '+row.oc;
    if(!previous){
      void logActivity(db,user,{action:'oc_criada',label,summary:`Criou a ${label} (REF ${row.ref||'—'}, ${row.model}, costureiro ${row.office||'sem costureiro'}, ${row.qty||'?'} peças).`,after:{oc:row.oc,ref:row.ref,modelo:row.model,costureiro:row.office,quantidade:row.qty}});
      return;
    }
    const when=(value:string)=>value===NO_PAYMENT?'sem pagamento':value?toBR(value):'esta semana';
    const diff=describeChanges({...previous,paymentEligibleFrom:when(previous.paymentEligibleFrom||'')} as unknown as Record<string,unknown>,{...row,paymentEligibleFrom:when(row.paymentEligibleFrom||'')} as unknown as Record<string,unknown>,{...names,paymentEligibleFrom:'Quando entra nos pagamentos'} as Record<string,string>);
    const delivered=done(row)&&!done(previous);
    void logActivity(db,user,{action:delivered?'oc_entregue':'oc_editada',label,summary:(delivered?`Marcou a ${label} como ENTREGUE${row.paymentEligibleFrom===NO_PAYMENT?' (sem pagamento)':''}. `:`Editou a ${label}. `)+(diff.text?diff.text+'.':'Nenhum campo mudou.'),before:diff.before,after:diff.after});
  };
  const save=async(override?:Order)=>{const activeDraft=override||draft;let activeEditing=override||editing;if(!activeDraft||!canEdit||busy)return;const typed=recalc({...activeDraft,office:canonicalWorkshopName(activeDraft.office)});
    // “Sem pagamento”: a OC fica PAGA, mas sem data, então não entra em nenhuma semana nem mês de pagamento.
    const noWeek=typed.status.trim().toUpperCase()==='ENTREGUE'&&typed.paymentEligibleFrom===NO_PAYMENT;
    const wasNoWeek=!!activeEditing&&activeEditing.paymentEligibleFrom===NO_PAYMENT&&paid(activeEditing)&&!activeEditing.paidAt.trim();
    const row=noWeek?{...typed,paymentDone:'OK',paidAt:''}:wasNoWeek&&typed.paymentEligibleFrom!==NO_PAYMENT&&!typed.paidAt.trim()?{...typed,paymentDone:''}:typed;
    if(activeEditing&&activeEditing.office.trim()&&workshopKey(row.office)!==workshopKey(activeEditing.office)){
      if(!canReassignTailor)return notify('Somente o dono ou alguém autorizado pode alterar o costureiro de uma OC.',true);
      if(!row.office.trim())return notify('Informe o nome do costureiro.',true);
      if(fields.some(k=>k!=='office' && activeDraft[k]!==activeEditing![k]) || activeDraft.paymentEligibleFrom!==activeEditing.paymentEligibleFrom || activeDraft.manualTotal!==activeEditing.manualTotal)
        return notify('Salve as outras alterações primeiro. Depois edite o costureiro para preservar os valores e pagamentos.',true);
      await prepareTailorTransfer(activeEditing,row.office);
      return;
    }
    if(!row.oc.trim()||!row.model.trim())return notify('Informe o número da OC e o modelo.',true);
    for(const key of dateKeys){if(row[key]&&!toISO(row[key]))return notify(`Confira a data de ${names[key]}. Valor antigo inválido: ${row[key]}. Você pode corrigi-la ou apagar.`,true)}
    for(const key of [...numberKeys,...moneyKeys]){if(row[key]&&(!Number.isFinite(num(row[key]))||num(row[key])<0))return notify(`Confira ${names[key]}.`,true)}
    if(row.defects.trim()&&(!Number.isSafeInteger(num(row.defects))||num(row.defects)>num(row.qty)))
      return notify('A quantidade de defeitos não pode superar a quantidade de peças desta OC.',true);
    if(num(row.defects)>0&&!(num(row.discountPiece)>0))
      return notify('Informe o desconto por peça defeituosa antes de salvar.',true);
    if(!activeEditing&&rows.some(o=>o.oc.trim()===row.oc.trim()))return notify('Esse número de OC já existe. Confira antes de criar outro registro.',true);
    if(row.paymentDone==='OK'&&row.paymentEligibleFrom!==NO_PAYMENT&&!paymentAvailable(row,friday(today())))return notify('Esta OC foi adiada para a próxima semana.',true);
    // Preencher um nome que faltava salva direto, junto com o restante do formulário.
    // As regras só aceitam o nome numa gravação própria, feita antes das demais.
    if(activeEditing&&!activeEditing.office.trim()&&row.office.trim()){
      if(!canReassignTailor)return notify('Somente o dono ou alguém autorizado pode informar o costureiro de uma OC.',true);
      const before=activeEditing;
      const otherChanges=fields.some(k=>k!=='office'&&activeDraft[k]!==before[k])||activeDraft.paymentEligibleFrom!==before.paymentEligibleFrom||activeDraft.manualTotal!==before.manualTotal;
      let hasSheet=false;
      setBusy(true);
      try{
        const orderRef=doc(db,'cut_orders',before.id);
        const [current,sheets]=await Promise.all([getDoc(orderRef),getDocs(fsQuery(collection(db,'production_sheets'),where('oc','==',before.oc)))]);
        if(!current.exists()||String(current.data().office||'').trim())throw Error('Esta OC foi alterada em outro aparelho. Atualize a lista.');
        hasSheet=!!current.data().reassignmentSheetId||sheets.docs.some(x=>x.data().status==='assigned');
        if(!hasSheet){
          const batch=writeBatch(db);
          batch.update(orderRef,{office:row.office,updatedAt:serverTimestamp(),updatedBy:user.uid});
          batch.set(doc(collection(db,'audit_log')),{actorUid:user.uid,actorEmail:user.email||'',action:'tailor_reassignment',modelName:'OC '+before.oc,before:{oc:before.oc,office:'',sheetOffice:null},after:{oc:before.oc,office:row.office,withoutSheet:true},at:serverTimestamp()});
          await batch.commit();
        }
      }catch(e){return notify('Não foi possível salvar o nome: '+errorText(e),true)}
      finally{setBusy(false)}
      if(hasSheet){
        if(otherChanges)return notify('Esta OC tem ficha enviada. Salve primeiro só o nome e depois as outras alterações.',true);
        await prepareTailorTransfer(before,row.office);
        return;
      }
      if(!otherChanges){setDraft(null);setEditing(null);return notify(`Nome salvo na OC ${before.oc}: ${row.office}.`);}
      activeEditing={...before,office:row.office,storedOffice:row.office};
    }
    const id=activeEditing?.id||`oc_${Date.now()}_${Math.random().toString(36).slice(2,9)}`;
    const storedOffice=activeEditing?.storedOffice||row.office;
    // Manter o nome original no Firebase em edições comuns: apelidos antigos
    // como JONY não podem virar uma transferência de costureiro implícita.
    const savedOffice=activeEditing&&workshopKey(storedOffice)===workshopKey(row.office)?storedOffice:row.office;
    // Não enviar o campo novo em OCs normais: regras antigas do Firebase ainda
    // podem estar publicadas e recusariam até uma simples entrega nesta semana.
    const content={...Object.fromEntries(fields.map(k=>[k,row[k]])),office:savedOffice,...(row.paymentEligibleFrom||activeEditing?.paymentEligibleFrom?{paymentEligibleFrom:row.paymentEligibleFrom||''}:{}),manualTotal:row.manualTotal,source:activeEditing?.source||'manual',updatedBy:user.uid,updatedAt:serverTimestamp()};
    const needsSample = row.status === 'ENTREGUE' && (!activeEditing || activeEditing.status !== 'ENTREGUE'
      || activeEditing.qty !== row.qty || activeEditing.ref !== row.ref || activeEditing.model !== row.model || activeEditing.office !== row.office);
    setBusy(true);
    try {
      if (needsSample) {
        // Procura uma amostra manual/antiga da mesma OC antes de criar outra.
        // Consulta só quando há uma entrega (ou mudança relevante), evitando lag na lista.
        const targetOC = normalizedOC(row.oc);
        const candidates = [...new Set([row.oc.trim(), targetOC])];
        const snapshots = await Promise.all(candidates.map(ocValue => getDocs(fsQuery(collection(db, 'production_samples'), where('oc','==',ocValue)))));
        const found = snapshots.flatMap(snapshot => snapshot.docs).find(sample => normalizedOC(String(sample.data().oc || '')) === targetOC);
        const sampleRef = doc(db, 'production_samples', found?.id || sampleIdForOc(row.oc));
        const orderRef = doc(db, 'cut_orders', id);
        const saveWithSampleStage = async (newSampleStatus: 'in_progress' | 'done') => runTransaction(db, async transaction => {
          const [orderSnap, sampleSnap] = await Promise.all([transaction.get(orderRef), transaction.get(sampleRef)]);
          if (!activeEditing && orderSnap.exists()) throw new Error(`A OC ${row.oc} já existe. Atualize a lista antes de cadastrar.`);
          const orderPayload = activeEditing ? content : {...content,createdAt:serverTimestamp(),createdBy:user.uid};
          if (activeEditing) transaction.update(orderRef, orderPayload);
          else transaction.set(orderRef, orderPayload);
          if (sampleSnap.exists()) {
            // Não apaga fotos ou conteúdo editado manualmente. Completa apenas metadados ausentes.
            const saved = sampleSnap.data();
            const patch: UpdateData<DocumentData> = {
              quantity: row.qty.trim(), orderId: id,
              updatedAt: serverTimestamp(), updatedBy: user.uid,
            };
            if (!String(saved.reference || '').trim() && row.ref.trim()) patch.reference = row.ref.trim();
            if (String(saved.tailor || '').trim() === 'NÃO INFORMADO' && row.office.trim()) patch.tailor = row.office.trim();
            transaction.update(sampleRef, patch);
          } else {
            transaction.set(sampleRef, {
              oc: row.oc.trim(), name: row.model.trim(), reference: row.ref.trim(),
              tailor: row.office.trim() || 'NÃO INFORMADO', quantity: row.qty.trim(),
              orderId: id, imageData: '', status: newSampleStatus,
              createdAt: serverTimestamp(), createdBy: user.uid,
              updatedAt: serverTimestamp(), updatedBy: user.uid,
              completedAt: newSampleStatus === 'done' ? serverTimestamp() : null,
              completedBy: newSampleStatus === 'done' ? user.uid : null,
            });
          }
        });
        try {
          await saveWithSampleStage('in_progress');
        } catch (deliveryError) {
          // Compatibilidade com regras Firebase antigas, que exigiam "done"
          // na criação pela OC. O fluxo de Amostras identifica e reabre
          // esses registros antigos sem apagar fotos ou dados.
          if (!String((deliveryError as {code?:string})?.code || '').includes('permission-denied')) throw deliveryError;
          await saveWithSampleStage('done');
        }
        notify(row.paymentEligibleFrom===NO_PAYMENT?`OC ${row.oc} ENTREGUE e marcada como paga, sem semana de pagamento.`:`OC ${row.oc} ENTREGUE${row.paymentEligibleFrom?' — pagamento agendado a partir de '+toBR(row.paymentEligibleFrom):' — disponível em Pagamentos'}. Amostra vinculada e pagamento permanece pendente.`);
      } else {
        if (activeEditing) await updateDoc(doc(db,'cut_orders',id),content);
        else await setDoc(doc(db,'cut_orders',id),{...content,createdAt:serverTimestamp(),createdBy:user.uid});
        notify(`OC ${row.oc} salva com sucesso${done(row)?row.paymentEligibleFrom===NO_PAYMENT?' — entregue e paga, sem semana':row.paymentEligibleFrom?' — pagamento agendado para '+toBR(row.paymentEligibleFrom):' — pendente de pagamento':''}.`);
      }
      logOrderSave(row,activeEditing);
      setDraft(null);
    } catch(e) {
      const code=String((e as {code?:string})?.code||'');
      // Quando o Firebase recusa somente a transação OC+Amostra, NÃO impede
      // o cadastro da OC. Nunca altera as regras nem cria amostra sem autorização.
      if(needsSample&&code.includes('permission-denied')){
        try{
          const ref=doc(db,'cut_orders',id);
          await runTransaction(db,async transaction=>{
            const current=await transaction.get(ref);
            if(!activeEditing&&current.exists())throw new Error('Esta OC já foi salva. Atualize a planilha antes de tentar novamente.');
            if(activeEditing&&!current.exists())throw new Error('A OC foi excluída em outro dispositivo. Atualize a planilha.');
            if(activeEditing)transaction.update(ref,content);
            else transaction.set(ref,{...content,createdAt:serverTimestamp(),createdBy:user.uid});
          });
          logOrderSave(row,activeEditing);
          // A OC já está salva como ENTREGUE. Cria o card em Amostras numa gravação separada (a regra confere a OC já salva),
          // para a entrega não depender de uma única transação grande.
          let sampleDone=false;
          try{
            const target=normalizedOC(row.oc);
            const snaps=await Promise.all([...new Set([row.oc.trim(),target])].map(value=>getDocs(fsQuery(collection(db,'production_samples'),where('oc','==',value)))));
            const found=snaps.flatMap(snap=>snap.docs).find(item=>normalizedOC(String(item.data().oc||''))===target);
            if(found){
              await updateDoc(found.ref,{quantity:row.qty.trim(),orderId:id,updatedAt:serverTimestamp(),updatedBy:user.uid});
            }else{
              await setDoc(doc(db,'production_samples',sampleIdForOc(row.oc)),{
                oc:row.oc.trim(),name:row.model.trim(),reference:row.ref.trim(),
                tailor:row.office.trim()||'NÃO INFORMADO',quantity:row.qty.trim(),
                orderId:id,imageData:'',status:'in_progress',
                createdAt:serverTimestamp(),createdBy:user.uid,
                updatedAt:serverTimestamp(),updatedBy:user.uid,
                completedAt:null,completedBy:null,
              });
            }
            sampleDone=true;
          }catch{/* mostra o aviso abaixo */}
          setDraft(null);
          notify(`OC ${row.oc} salva como ENTREGUE${row.paymentEligibleFrom===NO_PAYMENT?' e paga, sem semana':row.paymentEligibleFrom?' e agendada a partir de '+toBR(row.paymentEligibleFrom):' e disponível em Pagamentos'}. ${sampleDone?'O card da amostra foi criado em Amostras: falta só adicionar a imagem.':'O Firebase recusou criar o card em Amostras; avise o dono do sistema.'}`,!sampleDone);
        }catch(fallbackError){
          notify(`A OC ${row.oc} NÃO foi entregue. ${row.paymentEligibleFrom?'O adiamento para próxima semana exige que as regras novas do Firestore sejam publicadas. ':''}${errorText(fallbackError)}`,true);
        }
      }else{
        notify(`Não foi possível salvar a OC ${row.oc}: ${errorText(e)}`,true);
      }
    } finally {setBusy(false)}
  };
  const markDelivered=async(order:Order)=>{
    if(!canEdit||busy||done(order))return;
    setDeliveryTarget(order);
  };
  // Regras do Firestore: excluir cut_orders é permitido somente a administradores.
  // Usar o ID real do documento preserva OCs com número duplicado.
  // O ID da OC criada automaticamente é o ID da ficha de produção.
  // OCs importadas/manuais não possuem ficha vinculada e recebem um aviso claro.
  // Verifica a existência da ficha vinculada por ID. OCs históricas e manuais
  // não ganham um botão de PDF apenas por coincidência de número.
  // A consulta pontual respeita as regras: quem vê OCs só lê fichas já distribuídas.
  const [verifiedSheetIds,setVerifiedSheetIds]=useState<Set<string>>(()=>new Set());
  const sheetLookupCache=useRef(new Map<string,boolean>());
  // Histórico semanal: cada OC paga entra na semana (sexta-feira) da data em que foi paga.
  // OCs "sem semana" não têm data de pagamento e por isso não aparecem aqui.
  const weekHistory=useMemo(()=>{
    const byWeek=new Map<string,Order[]>();
    for(const o of rows){
      const date=toISO(o.paidAt);
      if(!paid(o)||!date)continue;
      const week=friday(date);
      const list=byWeek.get(week);
      if(list)list.push(o);else byWeek.set(week,[o]);
    }
    return [...byWeek.entries()].sort((a,b)=>b[0].localeCompare(a[0])).map(([week,list])=>({week,list:list.sort((a,b)=>a.oc.localeCompare(b.oc,'pt-BR',{numeric:true}))}));
  },[rows]);
  const weekQuery=weekSearch.trim().toLocaleUpperCase('pt-BR');
  const matchedWeeks=useMemo(()=>!weekQuery?weekHistory:weekHistory.map(w=>({week:w.week,list:w.list.filter(o=>[o.oc,o.ref,o.model,officeLabel(o.office)].join(' ').toLocaleUpperCase('pt-BR').includes(weekQuery))})).filter(w=>w.list.length),[weekHistory,weekQuery]);
  const shownWeeks=useMemo(()=>weekHistoryOpen?matchedWeeks.slice(0,weekLimit):[],[weekHistoryOpen,matchedWeeks,weekLimit]);
  // Só confere a existência da ficha das semanas que estão abertas na tela.
  const weekSheetOrders=useMemo(()=>shownWeeks.filter(w=>!!weekQuery||openWeeks.includes(w.week)).flatMap(w=>w.list),[shownWeeks,openWeeks,weekQuery]);
  const sheetCandidates=useMemo(()=>[...new Set([...filtered.slice(0,count),...eligible,...weekSheetOrders].filter(hasNewProductionSheet).map(o=>o.id))],[filtered,count,eligible,weekSheetOrders]);
  useEffect(()=>{
    if(!pageActive){return;}
    let canceled=false;
    const unknown=sheetCandidates.filter(id=>!sheetLookupCache.current.has(id));
    const publish=()=>{if(!canceled)setVerifiedSheetIds(new Set(sheetCandidates.filter(id=>sheetLookupCache.current.get(id)===true)))};
    publish();
    if(unknown.length)void Promise.all(unknown.map(async id=>{
      try{
        const snapshot=await getDoc(doc(db,'production_sheets',id));
        sheetLookupCache.current.set(id,snapshot.exists()&&snapshot.data().status==='assigned');
      }catch{sheetLookupCache.current.set(id,false)}
    })).then(publish);
    return()=>{canceled=true};
  },[db,pageActive,sheetCandidates]);
  const hasVerifiedSheet=(o:Order)=>hasNewProductionSheet(o)&&verifiedSheetIds.has(o.id);
  const abrirFicha=async(o:Order)=>{
    if(!hasVerifiedSheet(o))return;
    if(loadingFicha)return;
    setLoadingFicha(o.id);
    setAlert('');setNotice('');
    try{
      const snapshot=await getDoc(doc(db,'production_sheets',o.id));
      if(!snapshot.exists()){
        notify(`A OC ${o.oc} não possui uma ficha vinculada. Apenas OCs criadas pela distribuição das Fichas de Produção têm esse documento.`,true);
        return;
      }
      const sheet=snapshot.data();
      if(sheet.status!=='assigned'){
        notify(`A ficha vinculada à OC ${o.oc} ainda não foi distribuída.`,true);
        return;
      }
      // Se a OC foi renumerada depois da distribuição, a ficha original continua disponível.
      if(String(sheet.oc||'').trim()!==o.oc.trim()){
        setNotice(`Esta OC foi alterada depois da distribuição. A ficha impressa preserva o número original ${String(sheet.oc||'—')}.`);
      }
      const colors=Array.isArray(sheet.colors)?sheet.colors as SheetColorRow[]:[];
      setPrintSheet({
        model:String(sheet.model||''),reference:String(sheet.reference||''),client:String(sheet.client||'MB'),
        pieceType:String(sheet.pieceType||''),fabric:String(sheet.fabric||''),
        composition:String(sheet.composition||''),trims:String(sheet.trims||''),
        officeInstructions:String(sheet.officeInstructions||''),oc:String(sheet.oc||''),
        withdrawalDate:String(sheet.withdrawalDate||''),volumes:String(sheet.volumes||''),
        tailorInstructions:String(sheet.tailorInstructions||''),
        finishingInstructions:String(sheet.finishingInstructions||''),
        colors,assignedTailor:String(sheet.assignedTailor||o.office||''),
        // A OC já foi enviada: mostra a data real de envio e o prazo dela.
        ...(o.sent.trim()?{sentDate:o.sent,dueDate:o.due}:printDates())
      });
    }catch(e){
      const code=String((e as {code?:string})?.code||'');
      notify(code==='permission-denied'
        ?`Sem permissão para consultar a ficha da OC ${o.oc}. Publique as regras do Firestore incluídas nesta versão.`
        :`Não foi possível abrir a ficha da OC ${o.oc}: ${errorText(e)}`,true);
    }finally{setLoadingFicha(null)}
  };
  const removeOrder=async()=>{
    if(!isAdmin||!deleteTarget||busy)return;
    const target=deleteTarget;
    setBusy(true);
    try{
      await deleteDoc(doc(db,'cut_orders',target.id));
      if(editing?.id===target.id){setEditing(null);setDraft(null);}
      setDeleteTarget(null);
      void logActivity(db,user,{action:'oc_excluida',label:'OC '+target.oc,summary:`Excluiu a OC ${target.oc} (${target.model}, ${target.office||'sem costureiro'}, ${target.qty||'?'} peças).`,before:{oc:target.oc,ref:target.ref,modelo:target.model,costureiro:target.office,quantidade:target.qty}});
      notify(`OC ${target.oc} excluída com sucesso.`);
    }catch(e){notify(`Não foi possível excluir a OC ${target.oc}: ${errorText(e)}`,true);}
    finally{setBusy(false);}
  };
  const markPaid=async(items:Order[])=>{if(!canEdit||busy||!items.length)return;
    const invalid=items.find(o=>!done(o)||paid(o)||!paymentAvailable(o,fridayDate)||!toISO(o.deliveredAt)||toISO(o.deliveredAt)>fridayDate
      ||!(num(o.total)>0)||!/^\d{1,12}$/.test(o.qty.trim())||!(Number(o.qty)>0)
      ||(num(o.defects)>0&&!(num(o.discountPiece)>0)));
    if(invalid){
      if(!done(invalid))return notify(`A OC ${invalid.oc} ainda não foi entregue. Confira na Ordem de Corte.`,true);
      if(paid(invalid))return notify(`A OC ${invalid.oc} já foi marcada como paga. Atualize a relação.`,true);
      if(!paymentAvailable(invalid,fridayDate))return notify(`OC ${invalid.oc} adiada para ${toBR(invalid.paymentEligibleFrom||'')}.`,true);
       preparePayment(invalid);
      return notify(`Confira quantidade e valor da OC ${invalid.oc} antes de pagar.`,true);
    }if(!toISO(toBR(fridayDate)))return notify('Selecione uma sexta-feira válida antes de pagar.',true);const sum=items.reduce((a,x)=>a+num(x.total),0);const paymentDate=toBR(fridayDate);if(!window.confirm(`Confirmar pagamento de ${items.length} OC(s) no valor total de ${brl(sum)}? A data ${paymentDate} será registrada em Ordem de Corte e as OCs ficarão com status PAGO.`))return;setBusy(true);
    try{for(let i=0;i<items.length;i+=150){const batch=writeBatch(db);items.slice(i,i+150).forEach(o=>batch.update(doc(db,'cut_orders',o.id),{paymentDone:'OK',paidAt:paymentDate,updatedBy:user.uid,updatedAt:serverTimestamp()}));await batch.commit()}void logActivity(db,user,{action:'oc_paga',label:items.length===1?'OC '+items[0].oc:items.length+' OCs',summary:`Marcou como PAGO em ${paymentDate}: ${items.map(o=>`OC ${o.oc} (${o.office||'sem costureiro'}, ${money(o.total)})`).join('; ')}.`,after:{pagoEm:paymentDate,ocs:items.map(o=>o.oc)}});notify(`${items.length} OC(s) pagas em ${paymentDate}. Pagamento e data atualizados em Ordem de Corte. OCs pagas removidas da lista da semana e mantidas no histórico.`)}catch(e){notify(errorText(e),true)}finally{setBusy(false)}
  };
  const downloadCsv=(list:Order[],prefix:string)=>{const header=[...fields];download([header.map(k=>csvEsc(names[k])).join(';'),...list.map(o=>header.map(k=>csvEsc(o[k])).join(';'))].join('\r\n'),`${prefix}_${today()}.csv`)};
  const downloadJson=()=>download(JSON.stringify({version:1,exportedAt:new Date().toISOString(),rows},null,2),`BACKUP_ORDEM_DE_CORTE_${today()}.json`,'application/json;charset=utf-8');
  const amount=readyForPayment.reduce((a,x)=>a+num(x.total),0);
  const monthlyPaid=useMemo(()=>rows.filter(o=>paid(o)&&monthOfPaid(o)===paymentMonth),[rows,paymentMonth]);
  const monthOptions=useMemo(()=>[...new Set([monthNow(),paymentMonth,...rows.flatMap(o=>[monthOfPaid(o),monthOfPaidDate(o.deliveredAt),monthOfPaidDate(o.sent)]).filter(x=>/^\d{4}-\d{2}$/.test(x))])].sort((a,b)=>b.localeCompare(a)),[rows,paymentMonth]);
  const monthlyTotal=useMemo(()=>monthlyPaid.reduce((sum,o)=>sum+(Number.isFinite(num(o.total))?num(o.total):0),0),[monthlyPaid]);
  return <div className="order-page">
    <header className="order-heading"><div><span className="order-eyebrow">MB REFERENCIAS / CONTROLE DAS OFICINAS</span><h1><ClipboardList size={26}/> Ordem de Corte</h1><p>Planilha compartilhada · 10 dias de prazo · pagamentos na sexta-feira</p></div><div className="order-buttons">{canEdit&&<button className="primary-button" onClick={()=>open()}><Plus size={17}/> Nova OC</button>}<button className="outline-button" onClick={()=>downloadCsv(filtered,'ORDEM_CORTE')}><Download size={15}/> CSV</button><button className="outline-button" onClick={downloadJson}>Backup</button></div></header>
    {alert&&<div className="production-alert" role="alert">{alert}</div>}{notice&&<div className="production-ok"><CheckCircle2 size={16}/>{notice}</div>}
    <div className="order-summary-filters" role="group" aria-label="Filtrar ordens de corte pelo resumo">
      <button type="button" className={`order-stat-button order-stat-all ${!showFriday&&activeSummary('all')?'selected':''}`} aria-pressed={!showFriday&&activeSummary('all')} onClick={()=>summaryFilter('all')} title="Mostrar todas as OCs e limpar filtros">
        <span className="order-stat-title"><ClipboardList size={17}/><small>Ordens cadastradas</small></span><strong>{rows.length.toLocaleString('pt-BR')}</strong><span className="order-stat-hint">Ver todas as OCs</span>
      </button>
      <button type="button" className={`order-stat-button order-stat-progress ${!showFriday&&activeSummary('progress')?'selected':''}`} aria-pressed={!showFriday&&activeSummary('progress')} onClick={()=>summaryFilter('progress')} title="Filtrar OCs em andamento">
        <span className="order-stat-title"><Clock3 size={17}/><small>Em andamento</small></span><strong>{rows.filter(o=>!done(o)).length.toLocaleString('pt-BR')}</strong><span className="order-stat-hint">Ver ordens em andamento</span>
      </button>
      <button type="button" className={`order-stat-button order-stat-overdue ${!showFriday&&activeSummary('overdue')?'selected':''}`} aria-pressed={!showFriday&&activeSummary('overdue')} onClick={()=>summaryFilter('overdue')} title="Filtrar OCs com prazo vencido">
        <span className="order-stat-title"><AlertTriangle size={17}/><small>Pedidos atrasados</small></span><strong>{overdueCount.toLocaleString('pt-BR')}</strong><span className="order-stat-hint">Ver pedidos atrasados</span>
      </button>
      <button type="button" className={`order-stat-button order-stat-done ${!showFriday&&activeSummary('done')?'selected':''}`} aria-pressed={!showFriday&&activeSummary('done')} onClick={()=>summaryFilter('done')} title="Filtrar OCs entregues">
        <span className="order-stat-title"><CheckCircle2 size={17}/><small>Entregues</small></span><strong>{rows.filter(done).length.toLocaleString('pt-BR')}</strong><span className="order-stat-hint">Ver entregas realizadas</span>
      </button>
      <button type="button" className={`order-stat-button order-stat-pending ${!showFriday&&activeSummary('pending')?'selected':''}`} aria-pressed={!showFriday&&activeSummary('pending')} onClick={()=>summaryFilter('pending')} title="Filtrar entregues ainda não pagas">
        <span className="order-stat-title"><Wallet size={17}/><small>Entregues a pagar</small></span><strong>{awaitingPayment.length.toLocaleString('pt-BR')}</strong><span className="order-stat-hint">Ver OCs pendentes</span>
      </button>
    </div>
    <div className="order-tabs"><button className={!showFriday?'active':''} onClick={()=>setShowFriday(false)}><ClipboardList size={15}/> Planilha de OCs</button><button className={showFriday?'active':''} onClick={()=>setShowFriday(true)}><CalendarDays size={15}/> Pagamento de sexta-feira</button></div>
    {showFriday?<section className="order-friday"><div className="order-friday-head"><div><h2>Pagamento da semana</h2><p>As OCs <strong>ENTREGUES e ainda não pagas</strong> aparecem automaticamente por costureiro, inclusive entregas de semanas anteriores. A sexta-feira <strong>{toBR(fridayDate)}</strong> é a data do fechamento, não um filtro de seleção manual.</p></div><label>Sexta-feira<input type="date" value={fridayDate} onChange={e=>{if(!e.target.value)return;const selected=friday(e.target.value);if(selected){setFridayDate(selected);setPaymentMonth(selected.slice(0,7));setPaymentPickerOpen(false);setPaymentSearch('');}}}/></label></div><div className="order-stats"><div><small>A pagar nesta sexta</small><strong>{brl(amount)}</strong></div><div><small>Oficinas</small><strong>{groups.length}</strong></div><div><small>OCs pendentes</small><strong>{eligible.length}</strong></div><div><small>Precisam conferir</small><strong>{review.length}</strong></div></div>
      
            {canEdit&&<div className="order-picker-area">
        <button type="button" className="outline-button order-picker-toggle" aria-expanded={paymentPickerOpen}
          aria-controls="order-picker-panel"
          onClick={()=>{setPaymentPickerOpen(open=>!open);setPaymentSearch('')}}>
          {paymentPickerOpen?<X size={16}/>:<Plus size={16}/>}
          {paymentPickerOpen?'Fechar busca de OCs':'Pesquisar ou conferir uma OC'}
        </button>
        {paymentPickerOpen&&<section id="order-picker-panel" className="order-manual-select" aria-label="Adicionar OC ao pagamento">
        <div className="order-manual-head"><strong><Search size={17}/> Localizar OC</strong><small>As entregues aparecem automaticamente abaixo. Busque uma OC para completar data, quantidades, defeitos ou valores. Isto não marca pagamento.</small></div>
        <label className="order-manual-search"><Search size={17}/><input aria-label="Buscar OC para incluir no pagamento" value={paymentSearch} onChange={e=>setPaymentSearch(e.target.value)} placeholder="Digite o número da OC para selecionar..." autoComplete="off"/></label>
        {paymentSearch.trim()&&<div className="order-manual-results">
          {!paymentMatches.length&&<p>Nenhuma OC encontrada. Confira o número na planilha.</p>}
          {paymentMatches.map(o=><div className="order-manual-row" key={o.id}>
            <div><strong>OC {o.oc}{o.ref?` · REF ${o.ref}`:''} — {o.model}</strong><small>{officeLabel(o.office)} · {o.qty||'Sem quantidade'} peças · Entregue: {o.deliveredAt||'sem data'} · {money(o.total)} · {done(o)?'ENTREGUE':'EM ANDAMENTO'}</small>
              {num(o.defects)>0&&<small>{o.defects} com defeito · Desconto por peça: {money(o.discountPiece)} · Total descontado: {money(o.discountTotal)}</small>}</div>
            {paid(o)?<button type="button" className="outline-button" disabled={busy} onClick={()=>void undoPaid(o)}>Desmarcar pago</button>
              :<button type="button" className="outline-button" disabled={busy} onClick={()=>addPaymentOC(o)}>{eligible.some(item=>item.id===o.id)?'Conferir / localizar':'Adicionar / conferir'}</button>}
          </div>)}
        </div>}
        {!!manualPaymentIds.length&&<div className="order-selected-ocs">
          <strong>OCs selecionadas para esta sexta-feira ({manualPaymentIds.length})</strong>
          {manualPaymentIds.map(id=>{const o=rows.find(row=>row.id===id);return o?<div key={id} className="order-manual-row"><span>OC {o.oc}{o.ref?` · REF ${o.ref}`:''} · {officeLabel(o.office)} · Entregue: {o.deliveredAt||'sem data'} · {money(o.total)}</span><button type="button" className="outline-button" disabled={busy} onClick={()=>preparePayment(o)}>Conferir entrega / defeitos</button><button type="button" className="outline-button" onClick={()=>removeQueuedPayment(id)} disabled={busy}>Remover seleção</button></div>:null})}
          <small>OCs pagas saem da lista. As seleções desta sexta não são transferidas para a próxima semana.</small>
        </div>}
      </section>}</div>}
      <p className="order-payment-guidance">As OCs entregues e pendentes aparecem sem precisar selecionar uma a uma. Confira os valores e clique em <strong>Pago</strong> para confirmar. Apenas essa confirmação registra <strong>Pagamento: Pago</strong> e a data <strong>{toBR(fridayDate)||'—'}</strong>.</p>
      {groups.length===0&&<div className="order-empty">Não há OCs entregues e pendentes até a sexta-feira selecionada. Se a OC estiver marcada como ENTREGUE, confira se a data de entrega é posterior à data do fechamento ou use “Pesquisar ou conferir uma OC”. As OCs pagas permanecem no histórico.</div>}{groups.map(g=>{const pix=pixByOffice.get(norm(g.name))||'';return <details key={norm(g.name)} className="order-office"><summary><span><strong>{g.name}</strong><small>{g.list.length} OCs pendentes</small></span><b>{brl(g.total)}</b><ChevronDown size={16}/></summary><div>
        <div className="order-friday-pix"><span><b>PIX da oficina</b><small>{pix||'Não cadastrado em Configurações → Oficinas'}</small></span>{pix&&<button className="outline-button" type="button" onClick={()=>void copyPix(pix,g.name)}><Copy size={14}/> Copiar PIX</button>}</div>
        {g.list.map(o=><div className="order-office-line order-payment-line" key={o.id}>
          <div className="order-payment-info">
            <header><span className="order-pay-oc">OC {o.oc}</span>{o.ref&&<span className="order-pay-ref">REF {o.ref}</span>}<strong>{o.model}</strong></header>
            <dl>
              <div><dt>Entregue em</dt><dd>{o.deliveredAt||'Não informada'}</dd></div>
              <div><dt>Quantidade</dt><dd>{o.qty||'—'} peças</dd></div>
              <div><dt>Valor por peça</dt><dd>{money(o.piecePrice)}</dd></div>
            </dl>
            {(num(o.defects)>0||num(o.discountTotal)>0)&&<dl className="order-pay-defects">
              <div><dt>Valor bruto</dt><dd>{moneyText(Number.isFinite(num(o.qty))&&Number.isFinite(num(o.piecePrice))?num(o.qty)*num(o.piecePrice):NaN)}</dd></div>
              <div><dt>Com defeito</dt><dd>{o.defects||'0'} peças</dd></div>
              <div><dt>Desconto por peça</dt><dd>{money(o.discountPiece)}</dd></div>
              <div><dt>Total descontado</dt><dd>{money(o.discountTotal)}</dd></div>
            </dl>}
          </div>
          <div className="order-pay-value"><small>A pagar</small><strong className="order-payment-net">{reviewIds.has(o.id)?'A CONFERIR':money(o.total)}</strong></div>
          {reviewIds.has(o.id)&&<span className="order-payment-review-hint" role="status">Conferir data de entrega, quantidade, valor ou descontos</span>}
          <div className="order-pay-actions">
            {canEdit&&<button type="button" className="outline-button" disabled={busy} onClick={()=>preparePayment(o)}>{reviewIds.has(o.id)?'Completar dados para pagar':'Editar entrega / defeitos'}</button>}
            {hasVerifiedSheet(o)&&<button type="button" className="order-ficha-button" disabled={!!loadingFicha} onClick={()=>void abrirFicha(o)}><Download size={14}/> Ficha</button>}
            {canEdit&&!reviewIds.has(o.id)&&<button type="button" className="outline-button order-pay-confirm" disabled={busy} onClick={()=>void markPaid([o])}><CheckCircle2 size={14}/> Pago</button>}
          </div>
        </div>)}
        {canEdit&&g.list.some(o=>!reviewIds.has(o.id))&&<button disabled={busy} className="primary-button" onClick={()=>void markPaid(g.list.filter(o=>!reviewIds.has(o.id)))}>Confirmar pagamento das OCs conferidas da oficina</button>}
      </div></details>})}
      <button className="outline-button" onClick={()=>downloadCsv(eligible,'ENTREGUES_PENDENTES')}>Exportar relação de OCs pendentes</button>
      <details className="pay-weeks" open={weekHistoryOpen} onToggle={e=>{if(e.target===e.currentTarget)setWeekHistoryOpen(e.currentTarget.open)}}>
        <summary><CalendarDays size={18}/><span><strong>Histórico de pagamentos por semana</strong><small>{weekHistory.length} semana(s) com pagamentos registrados</small></span><ChevronDown size={18}/></summary>
        {weekHistoryOpen&&<div className="pay-weeks-body">
          <label className="pay-weeks-search"><Search size={17}/><input aria-label="Pesquisar no histórico de pagamentos" value={weekSearch} onChange={e=>setWeekSearch(e.target.value)} placeholder="Pesquisar OC, REF, modelo ou costureiro..."/></label>
          {!shownWeeks.length&&<p className="pay-weeks-empty">{weekQuery?'Nenhum pagamento encontrado nesta busca.':'Ainda não há pagamentos registrados.'}</p>}
          {shownWeeks.map(w=>{const open=!!weekQuery||openWeeks.includes(w.week);
            const pieces=w.list.reduce((sum,o)=>sum+(Number.isFinite(num(o.qty))?num(o.qty):0),0),total=w.list.reduce((sum,o)=>sum+(Number.isFinite(num(o.total))?num(o.total):0),0);
            return <section className="pay-week" key={w.week}>
              <button type="button" className="pay-week-head" aria-expanded={open} onClick={()=>setOpenWeeks(list=>list.includes(w.week)?list.filter(x=>x!==w.week):[...list,w.week])}>
                <span><strong>Semana de {toBR(after(w.week,-6))} a {toBR(w.week)}</strong><small>Pagamento de sexta-feira, {toBR(w.week)}</small></span>
                <span className="pay-week-numbers"><em>{w.list.length} OC(s)</em><em>{pieces.toLocaleString('pt-BR')} peças</em><b>{brl(total)}</b></span>
                <ChevronDown size={18}/>
              </button>
              {open&&<div className="pay-week-table"><table>
                <thead><tr><th>OC</th><th>REF</th><th>Modelo / costureiro</th><th>Enviada</th><th>Entregue</th><th>Qtd.</th><th>Valor pago</th><th>Ficha</th></tr></thead>
                <tbody>{w.list.map(o=><tr key={o.id}>
                  <td data-label="OC"><b>{o.oc}</b></td><td data-label="REF">{o.ref||'—'}</td>
                  <td data-label="Modelo"><span>{o.model||'—'}<small>{officeLabel(o.office)}</small></span></td>
                  <td data-label="Enviada">{o.sent||'—'}</td><td data-label="Entregue">{o.deliveredAt||'—'}</td>
                  <td data-label="Quantidade">{o.qty||'—'}</td><td data-label="Valor pago"><b>{money(o.total)}</b></td>
                  <td data-label="Ficha">{hasVerifiedSheet(o)?<button type="button" className="order-ficha-button" disabled={!!loadingFicha} onClick={()=>void abrirFicha(o)}><Download size={14}/> Baixar</button>:<span className="pay-week-nosheet" title="Sem ficha">—</span>}</td>
                </tr>)}</tbody>
              </table></div>}
            </section>})}
          {matchedWeeks.length>shownWeeks.length&&<button type="button" className="outline-button" onClick={()=>setWeekLimit(n=>n+8)}>Ver semanas mais antigas ({matchedWeeks.length-shownWeeks.length})</button>}
        </div>}
      </details>
      {false&&review.length>0&&<details className="order-review"><summary><ShieldAlert size={17}/> {review.length} registros para conferir (não entram na soma)</summary>{review.slice(0,150).map(o=><p key={o.id}>OC {o.oc} — {officeLabel(o.office)}: {o.paidAt?'já possui data de pagamento':!toISO(o.deliveredAt)?'data de entrega ausente ou inválida':'valor a pagar ausente ou zerado'}.</p>)}</details>}
    </section>:<>
      <details className="order-history-archive"><summary><CalendarDays size={16}/> Histórico de pagamentos por mês <ChevronDown size={16}/></summary>
      <div className="order-month-history">
        <div className="order-month-history-heading"><div><strong>Histórico de pagamentos por mês</strong><small>Pagamentos concluídos saem da lista da semana e ficam salvos neste histórico e na OC original.</small></div><label>Consultar mês <select aria-label="Mês do histórico de pagamentos" value={paymentMonth} onChange={e=>selectMonth(e.target.value)}>{monthOptions.map(month=><option key={month} value={month}>{monthLabel(month)}{month===monthNow()?' · atual':''}</option>)}</select></label></div>
        <div className="order-month-history-numbers"><div><small>OCs pagas em {monthLabel(paymentMonth)}</small><strong>{monthlyPaid.length}</strong></div><div><small>Total registrado como pago</small><strong>{brl(monthlyTotal)}</strong></div></div>
        <details className="order-month-details" onToggle={e=>setMonthlyDetailsOpen(e.currentTarget.open)}><summary>Ver pagamentos registrados neste mês ({monthlyPaid.length})</summary>
          {monthlyDetailsOpen&&(monthlyPaid.length?monthlyPaid.map(o=><div className="order-office-line" key={o.id}><span>OC {o.oc}{o.ref?` · REF ${o.ref}`:''} · {officeLabel(o.office)} · {o.paidAt}</span><strong>{money(o.total)}</strong>{canEdit&&<button type="button" className="outline-button" disabled={busy} onClick={()=>void undoPaid(o)}>Desmarcar pagamento</button>}</div>):<p>Nenhum pagamento registrado neste mês.</p>)}
        </details>
      </div>

      </details>
      <div className="order-toolbar"><label className="order-search"><Search size={16}/><input value={query} onChange={e=>{setQuery(e.target.value);setCount(PAGE)}} placeholder="Pesquisar OC, REF, bermuda, camisa ou oficina..."/></label><label><Filter size={15}/><select aria-label="Filtrar por tipo de peça" value={typeFilter} onChange={e=>setTypeFilter(e.target.value as ModelType)}>{MODEL_TYPE_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label><Filter size={15}/><select value={office} onChange={e=>setOffice(e.target.value)}><option value="all">Todas as oficinas</option>{offices.map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label><select aria-label="Status da produção" value={production} onChange={e=>setProduction(e.target.value)}><option value="all">Todas as produções</option><option value="progress">Em andamento</option><option value="overdue">Atrasados</option><option value="done">Entregues</option></select><select aria-label="Status do pagamento" value={payFilter} onChange={e=>setPayFilter(e.target.value)}><option value="all">Todos os pagamentos</option><option value="pending">Pendentes</option><option value="paid">Pagos</option></select></div>
      <div className="order-summary-head"><strong>Resumo das OCs</strong><span>Role a barra horizontal para consultar as informações à direita.</span></div>
      <div className="order-helper"><span>{filtered.length} OCs encontradas · exibindo {Math.min(count,filtered.length)} {loading?'· carregando...':''}</span><span><Edit3 size={14}/> Para editar: <strong>3 cliques/toques</strong> no registro ou <strong>Editar</strong> com um toque</span></div>
      <div className="order-scrollbar-top" ref={railRef} tabIndex={0} role="region" onScroll={e=>scrollRail(e.currentTarget.scrollLeft)} aria-label="Barra horizontal para navegar nas colunas"><div style={{width:tableWidth,height:1}}/></div>
      <div className="order-scroll" ref={tableRef} onScroll={e=>scrollBody(e.currentTarget.scrollLeft)}><table className="order-table"><thead><tr>{cols.summary.map(k=><th key={k}>{names[k]}</th>)}<th>Ações</th></tr></thead><tbody>{filtered.slice(0,count).map(o=><tr key={o.id} onClick={e=>unlock(e,o)} title="Três cliques/toques no registro ou use o botão Editar">{cols.summary.map(k=><td key={k} data-label={names[k]} className={k==='model'?'order-model':''}>{k==='paymentDone'?<span className={paid(o)?'order-paid':o.paymentEligibleFrom===NO_PAYMENT?'order-nopay':'order-pending'}>{paid(o)?'Pago':o.paymentEligibleFrom===NO_PAYMENT?'Sem pagamento':'Pendente'}</span>:k==='status'?overdue(o,currentDate)?<span className="order-overdue" title={`Prazo vencido em ${o.due}`}>Atrasado</span>:<span className={done(o)?'order-done':'order-progress'}>{done(o)?'Entregue':'Em andamento'}</span>:moneyKeys.has(k)?money(o[k]):o[k]||'—'}</td>)}<td className="order-editcell">{canEdit&&paid(o)&&<button type="button" className="order-unpay-inline" title="Desmarcar pagamento registrado" disabled={busy} onClick={e=>{e.stopPropagation();void undoPaid(o)}}>Desmarcar pago</button>}{canEdit&&<button type="button" className={done(o)?'order-delivered-inline is-done':'order-delivered-inline'} title={done(o)?`OC ${o.oc} já marcada como entregue`:`Marcar OC ${o.oc} como entregue`} aria-label={`Marcar OC ${o.oc} como entregue`} disabled={busy||done(o)} onClick={e=>{e.stopPropagation();void markDelivered(o)}}><CheckCircle2 size={14}/>{done(o)?'ENTREGUE':'ENTREGAR'}</button>}{canEdit?<button type="button" title="Editar esta OC com um toque" aria-label={`Editar OC ${o.oc}`} onClick={e=>{e.stopPropagation();open(o)}}><Edit3 size={13}/> Editar</button>:<span>Consulta</span>}{hasVerifiedSheet(o)&&<button type="button" className="order-ficha-button" title={`Abrir ficha enviada ao costureiro da OC ${o.oc} para salvar em PDF`} aria-label={`Ficha OC ${o.oc}`} disabled={!!loadingFicha} onClick={e=>{e.stopPropagation();void abrirFicha(o)}}><Download size={13}/> {loadingFicha===o.id?'Abrindo...':'Ficha'}</button>}{isAdmin&&<button type="button" className="order-delete-button" title={`Excluir a OC ${o.oc}`} aria-label={`Excluir OC ${o.oc}`} disabled={busy} onClick={e=>{e.stopPropagation();setDeleteTarget(o)}}><Trash2 size={13}/> Excluir</button>}</td></tr>)}</tbody></table></div>
      <div className="order-foot"><span>Você pode rolar a tabela para ver todas as colunas.</span>{count<filtered.length&&<div><button className="outline-button" onClick={()=>setCount(n=>n+PAGE)}>Mostrar mais 75</button><button className="outline-button" onClick={()=>setCount(filtered.length)}>Mostrar todas ({filtered.length})</button></div>}</div>
    </>}
    {deliveryTarget&&pageActive&&createPortal(<div className="order-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setDeliveryTarget(null)}}><section className="order-drawer" role="dialog" aria-modal="true" aria-label="Confirmar entrega e semana de pagamento"><header><div><span className="order-eyebrow">CONFIRMAR ENTREGA</span><h2>OC {deliveryTarget.oc} · REF {deliveryTarget.ref}</h2><p>{deliveryTarget.model} · {officeLabel(deliveryTarget.office)}</p></div><button type="button" className="outline-button" disabled={busy} onClick={()=>setDeliveryTarget(null)}><X size={17}/></button></header><p>A ficha será marcada como entregue. E o pagamento?</p><footer className="order-delivery-choices"><button type="button" className="outline-button" disabled={busy} onClick={()=>{const order=deliveryTarget;setDeliveryTarget(null);void save({...order,status:'ENTREGUE',deliveredFlag:'OK',deliveredAt:order.deliveredAt||toBR(today()),paymentEligibleFrom:NO_PAYMENT})}}>Entregue e já pago, sem semana</button><button type="button" className="outline-button" disabled={busy} onClick={()=>{const order=deliveryTarget;setDeliveryTarget(null);void save({...order,status:'ENTREGUE',deliveredFlag:'OK',deliveredAt:order.deliveredAt||toBR(today()),paymentEligibleFrom:nextMonday(toISO(order.deliveredAt)||today())})}}>Pagar na próxima semana ({toBR(nextMonday(toISO(deliveryTarget.deliveredAt)||today()))})</button><button type="button" className="primary-button" disabled={busy} onClick={()=>{const order=deliveryTarget;setDeliveryTarget(null);void save({...order,status:'ENTREGUE',deliveredFlag:'OK',deliveredAt:order.deliveredAt||toBR(today()),paymentEligibleFrom:''})}}>Pagar nesta semana</button></footer><small>A escolha não marca a OC como paga.</small></section></div>,document.body)}
    {paymentPrepare&&pageActive&&createPortal(<div className="order-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setPaymentPrepare(null)}}>
      <section className="order-drawer order-payment-preparation" role="dialog" aria-modal="true" aria-label="Conferir entrega e defeitos para pagamento">
        <header><div><span className="order-eyebrow">PAGAMENTO DE SEXTA-FEIRA</span><h2>Entrega e defeitos da OC {paymentPrepare.order.oc}</h2><p>{paymentPrepare.order.model} · {officeLabel(paymentPrepare.order.office)}</p></div>
          <button type="button" className="outline-button" disabled={busy} aria-label="Fechar" onClick={()=>setPaymentPrepare(null)}><X size={17}/></button>
        </header>
        <p>Confira a data em que o corte foi entregue, a quantidade e os defeitos. O desconto será aplicado somente nesta OC. A confirmação aqui não marca o pagamento como pago.</p>
        {alert&&<div className="production-alert" role="alert">{alert}</div>}
        <div className="order-fieldgrid">
          <label>Data em que o corte foi entregue *<input type="date" value={paymentDeliveredAt} max={fridayDate} onChange={e=>setPaymentDeliveredAt(e.target.value)}/></label>
          <label>Quantidade de peças entregues<input type="number" min="1" step="1" value={paymentQty} onChange={e=>{const v=e.target.value;setPaymentQty(v);if(!paymentManualTotal)setPaymentTotal(estimatedPaymentTotal(paymentPrepare.order,v,paymentPiecePrice,paymentDefects,paymentDiscountPiece))}} placeholder="Ex.: 120"/></label>
          <label>Valor por peça (R$)<input type="text" inputMode="decimal" value={paymentPiecePrice} onChange={e=>{const v=e.target.value;setPaymentPiecePrice(v);if(!paymentManualTotal)setPaymentTotal(estimatedPaymentTotal(paymentPrepare.order,paymentQty,v,paymentDefects,paymentDiscountPiece))}} placeholder="Ex.: 4,50"/></label>
          <label>Quantidade de peças com defeito<input type="number" min="0" step="1" max={paymentQty||undefined} value={paymentDefects} onChange={e=>{const v=e.target.value;setPaymentDefects(v);setPaymentManualTotal(false);setPaymentTotal(estimatedPaymentTotal(paymentPrepare.order,paymentQty,paymentPiecePrice,v,paymentDiscountPiece))}} placeholder="Ex.: 5"/></label>
          <label>Desconto por peça defeituosa (R$)<input type="text" inputMode="decimal" value={paymentDiscountPiece} onChange={e=>{const v=e.target.value;setPaymentDiscountPiece(v);setPaymentManualTotal(false);setPaymentTotal(estimatedPaymentTotal(paymentPrepare.order,paymentQty,paymentPiecePrice,paymentDefects,v))}} placeholder="Ex.: 4,00"/></label>
          <div className="order-discount-summary"><span>Desconto desta entrega</span><strong>{moneyText(Number.isFinite(num(paymentDefects||'0'))&&Number.isFinite(num(paymentDiscountPiece||'0'))?num(paymentDefects||'0')*num(paymentDiscountPiece||'0'):NaN)}</strong><small>Quantidade com defeito × desconto por peça. Aplicado somente nesta OC.</small></div>
          <label>Valor final a pagar (R$)<input type="text" inputMode="decimal" value={paymentTotal} onChange={e=>{setPaymentTotal(e.target.value);setPaymentManualTotal(true)}} placeholder="Ex.: 520,00"/></label>
        </div>
        <button type="button" className="outline-button" disabled={busy} onClick={()=>{const value=estimatedPaymentTotal(paymentPrepare.order,paymentQty,paymentPiecePrice,paymentDefects,paymentDiscountPiece);if(value){setPaymentTotal(value);setPaymentManualTotal(false)}else notify('Confira quantidade, valor por peça e desconto para calcular o valor final.',true)}}>Calcular valor final com desconto</button>
        <small>Desconto calculado = peças com defeito × desconto por peça. Se editar o total manualmente, confirme que ele já inclui o desconto. Nenhuma transferência bancária é realizada.</small>
        <footer><button type="button" className="outline-button" disabled={busy} onClick={()=>setPaymentPrepare(null)}>Cancelar</button><button type="button" className="primary-button" disabled={busy} onClick={()=>void savePaymentDetails()}>{busy?'Salvando...':'Salvar entrega, desconto e seleção'}</button></footer>
      </section>
    </div>,document.body)}
    {draft&&pageActive&&createPortal(<div className="order-overlay" onMouseDown={e=>{if(e.currentTarget===e.target)setDraft(null)}}><section className="order-drawer" role="dialog" aria-modal="true" aria-label="Editar Ordem de Corte"><header><div><span className="order-eyebrow">{editing?'EDIÇÃO AUTORIZADA':'NOVO CADASTRO'}</span><h2>{editing?`OC ${editing.oc}`:'Nova Ordem de Corte'}</h2><p>Edite os campos e clique em Salvar. Os descontos são calculados automaticamente.</p></div><button className="outline-button" onClick={()=>setDraft(null)}><X size={17}/></button></header>
      {alert&&<div className="production-alert" role="alert">{alert}</div>}
      {([['Identificação',['oc','ref','model','office','qty','piecePrice']],['Produção e datas',['entry','sent','due','status','deliveredFlag']],['Entrega e defeitos',['deliveredAt','defects','discountPiece','discountTotal','total']],['Pagamento',['paymentDone','paidAt']]] as [string,DataField[]][]).map(([title,sectionFields])=><fieldset key={title} className="order-fieldset"><legend>{title}</legend><div className="order-fieldgrid">{sectionFields.map(k=><label key={k}>{names[k]}{k==='status'?<select value={draft[k]} onChange={e=>fieldChange(k,e.target.value)}><option value="EM ANDAMENTO">Em andamento</option><option value="ENTREGUE">Entregue</option></select>:k==='paymentDone'?<select value={draft[k]==='OK'?'OK':''} onChange={e=>fieldChange(k,e.target.value)}><option value="">Pendente</option><option value="OK">Pago</option></select>:k==='office'&&!!editing?<><input type="text" readOnly={!canReassignTailor} value={draft[k]} onChange={e=>fieldChange(k,e.target.value)} placeholder="Digite o nome do costureiro"/><small>{canReassignTailor?'Digite o nome e salve. Você confirmará a alteração antes de concluir.':'Somente o dono ou usuário autorizado pode trocar o costureiro.'}</small></>:k==='discountTotal'?<input readOnly title="Calculado por quantidade de defeitos × desconto por peça. Valores históricos são preservados se não há dados suficientes." value={draft[k]}/>:dateKeys.has(k)?<><input type="date" value={toISO(draft[k])} onChange={e=>fieldChange(k,toBR(e.target.value))}/>{!!draft[k]&&!toISO(draft[k])&&<small>Data da planilha a corrigir: {draft[k]} <button type="button" onClick={()=>fieldChange(k,'')}>Apagar</button></small>}</>:<input type={numberKeys.has(k)?'number':'text'} min={numberKeys.has(k)?0:undefined} value={draft[k]} onChange={e=>fieldChange(k,e.target.value)} placeholder={moneyKeys.has(k)?'Ex.: 8,50':''}/>}{k==='piecePrice'&&draft.ref.trim()&&<small className="order-price-hint">
      {priceSuggestion
        ?`Sugestão da REF ${draft.ref}: R$ ${priceSuggestion.price} (${priceSuggestion.source==='costureiro'?'preço especial cadastrado':priceSuggestion.source==='mauro_minimo'?'mínimo de R$ 6 para Mauro (sem exceção)':priceSuggestion.source==='referencia'?'tabela cadastrada':'lista inicial'} · ${priceSuggestion.type}). Pode editar.`
        :priceDataLoading?'Consultando preço da referência...':'REF sem preço definido para este tipo de peça. Informe o valor por peça.'}
      {priceLookupWarning&&<span> {priceLookupWarning}</span>}
    </small>}</label>)}</div></fieldset>)}
      {draft.status==='ENTREGUE'&&<label>Quando entra nos pagamentos?<select value={draft.paymentEligibleFrom===NO_PAYMENT?'none':draft.paymentEligibleFrom?'next':'current'} onChange={e=>setDraft(old=>old?{...old,paymentEligibleFrom:e.target.value==='none'?NO_PAYMENT:e.target.value==='next'?nextMonday(toISO(old.deliveredAt)||today()):''}:old)}><option value="current">Nesta semana</option><option value="next">Próxima semana (a partir de {toBR(draft.paymentEligibleFrom&&draft.paymentEligibleFrom!==NO_PAYMENT?draft.paymentEligibleFrom:nextMonday(toISO(draft.deliveredAt)||today()))})</option><option value="none">Marcar como pago, sem semana (não vai para pagamento)</option></select></label>}
      <div className="order-calculation"><span>Total de desconto <strong>{money(draft.discountTotal)}</strong></span><span>Valor previsto <strong>{moneyText(calcNet(draft)??NaN)}</strong></span>{draft.manualTotal&&<button className="outline-button" onClick={()=>setDraft(current=>current?recalc({...current,manualTotal:false}):current)}>Usar valor calculado</button>}{draft.manualTotal&&<small>Valor a pagar definido manualmente. Não será sobrescrito pelo cálculo.</small>}</div>
      {alert&&<div className="production-alert" role="alert">{alert}</div>}<footer>{canReassignTailor&&editing&&<button type="button" className="outline-button" disabled={busy} onClick={()=>void prepareTailorTransfer(editing)}>Trocar costureiro na ficha</button>}{editing&&hasVerifiedSheet(editing)&&<button type="button" className="outline-button" disabled={!!loadingFicha} onClick={()=>void abrirFicha(editing)}><Download size={16}/> {loadingFicha===editing.id?'Abrindo ficha...':'Ficha (PDF)'}</button>}{isAdmin&&editing&&<button type="button" className="order-delete-button" disabled={busy} onClick={()=>setDeleteTarget(editing)}><Trash2 size={16}/> Excluir OC</button>}<button className="outline-button" onClick={()=>setDraft(null)}>Cancelar</button><button className="primary-button" disabled={busy} onClick={()=>void save()}>{busy?'Salvando...':'Salvar alterações'}</button></footer></section></div>,document.body)}
    {transfer&&pageActive&&createPortal(<div className="order-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setTransfer(null)}}><section className="order-drawer" role="dialog" aria-modal="true" aria-label="Transferir costureiro da OC"><header><div><span className="order-eyebrow">TROCA AUTORIZADA</span><h2>Transferir OC {transfer.order.oc}</h2><p>Costureiro na OC: {transfer.order.office}.{transfer.sheetId?' Costureiro na ficha: '+transfer.sheetOffice+'. Os dois serão sincronizados.':' Esta OC não possui ficha; somente o nome no financeiro será alterado.'} Valores, pagamentos e datas serão preservados.</p></div><button type="button" className="outline-button" disabled={busy} onClick={()=>setTransfer(null)}>Fechar</button></header>{alert&&<div className="production-alert" role="alert">{alert}</div>}<div className="order-fieldgrid"><label>Novo costureiro<select value={transferOffice} disabled={busy} onChange={e=>setTransferOffice(e.target.value)}><option value="">Selecione uma oficina</option>{transfer.options.map(name=><option key={workshopKey(name)} value={name}>{name}</option>)}</select></label></div><footer><button type="button" className="outline-button" disabled={busy} onClick={()=>setTransfer(null)}>Cancelar</button><button type="button" className="primary-button" disabled={busy||!transferOffice} onClick={()=>void confirmTailorTransfer()}>{busy?'Salvando...':'Confirmar troca'}</button></footer></section></div>,document.body)}
    {printSheet&&pageActive&&createPortal(<SheetPrint sheet={printSheet}/>,document.body)}
    {deleteTarget&&isAdmin&&pageActive&&createPortal(<div className="order-delete-overlay" role="presentation" onMouseDown={e=>{if(e.currentTarget===e.target&&!busy)setDeleteTarget(null)}}><section className="order-delete-confirm" role="alertdialog" aria-modal="true" aria-labelledby="delete-oc-title" aria-describedby="delete-oc-description"><div className="order-delete-icon"><Trash2 size={23}/></div><h2 id="delete-oc-title">Excluir a OC {deleteTarget.oc}?</h2><p id="delete-oc-description">Tem certeza que deseja excluir a <strong>OC {deleteTarget.oc}</strong> — {deleteTarget.model || 'sem modelo'}?</p><p>Esta ação apaga o registro da Ordem de Corte do Firebase e não pode ser desfeita. A Ficha de Produção vinculada não será apagada.</p><div className="order-delete-actions"><button type="button" className="outline-button" disabled={busy} onClick={()=>setDeleteTarget(null)}>Cancelar</button><button type="button" className="order-delete-button order-delete-confirm-button" disabled={busy} onClick={()=>void removeOrder()}>{busy?'Excluindo...':`Sim, excluir OC ${deleteTarget.oc}`}</button></div></section></div>,document.body)}
  </div>;
}
