// Uma única ficha visual para impressão (Nova Ficha, Distribuição e Ordem de Corte).
// Campos legados permanecem opcionais para não quebrar fichas antigas do Firebase.
export type SheetColorRow = { cor: string; p: string; m: string; g: string; gg: string; xg: string; detalhes: string };
/** Envio = hoje (dia da impressão) e prazo = hoje + 10 dias, em dd/mm/aaaa. */
export const printDates=(now=new Date())=>{const br=(d:Date)=>`${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;return {sentDate:br(now),dueDate:br(new Date(now.getFullYear(),now.getMonth(),now.getDate()+10))};};
export type TrimMode = 'sizes' | 'colors' | 'both';
/** sizes: uma linha só com P a XG; colors: uma quantidade por cor (qty); both: cor × tamanho. */
export type TrimItem = { name: string; mode: TrimMode; rows: { cor: string; p: string; m: string; g: string; gg: string; xg: string; qty?: string }[] };
export type PrintableSheet = {
  model: string; reference: string; client?: string; pieceType?: string; fabric?: string; composition: string; trims: string;
  officeInstructions: string; oc: string; withdrawalDate?: string; volumes?: string;
  tailorInstructions: string; finishingInstructions: string;
  colors: SheetColorRow[]; assignedTailor: string;
  /** Valor por peça já formatado (ex.: R$ 4,50). Aparece junto da O.C. */
  piecePrice?: string;
  /** Envio e prazo em dd/mm/aaaa, ao lado da O.C.: os da OC se já enviada; senão hoje e +10 dias. */
  sentDate?: string; dueDate?: string;
  /** Aviamentos digitados na hora de imprimir: saem numa 2ª folha. */
  trimItems?: TrimItem[];
};
const quantity = (value: string) => { const t=String(value??'').trim(); return /^\d+$/.test(t) && Number.isSafeInteger(Number(t)) ? Number(t) : 0; };
const sizes = ['p','m','g','gg','xg'] as const;
const columns = ['cor','p','m','g','gg','xg','detalhes'] as const;

function TrimTable({item}:{item:TrimItem}){
  const sum=(row:TrimItem['rows'][number])=>sizes.reduce((n,k)=>n+quantity(row[k]),0);
  if(item.mode==='sizes'){const row=item.rows[0]||{cor:'',p:'',m:'',g:'',gg:'',xg:''};
    return <table className="trims-print-table"><thead><tr>{sizes.map(k=><th key={k}>{k.toUpperCase()}</th>)}<th>TOTAL</th></tr></thead><tbody><tr>{sizes.map(k=><td key={k}>{row[k]||''}</td>)}<td><b>{sum(row)||''}</b></td></tr></tbody></table>;}
  if(item.mode==='colors')return <table className="trims-print-table trims-print-colors"><thead><tr><th>COR</th><th>QTD</th></tr></thead><tbody>{item.rows.map((row,i)=><tr key={i}><th>{row.cor}</th><td>{row.qty||''}</td></tr>)}</tbody><tfoot><tr><th>TOTAL</th><td>{item.rows.reduce((n,row)=>n+quantity(row.qty||''),0)}</td></tr></tfoot></table>;
  return <table className="trims-print-table"><thead><tr><th>COR</th>{sizes.map(k=><th key={k}>{k.toUpperCase()}</th>)}<th>TOTAL</th></tr></thead><tbody>{item.rows.map((row,i)=><tr key={i}><th>{row.cor}</th>{sizes.map(k=><td key={k}>{row[k]||''}</td>)}<td>{sum(row)||''}</td></tr>)}</tbody><tfoot><tr><th>TOTAL</th>{sizes.map(k=><td key={k}>{item.rows.reduce((n,row)=>n+quantity(row[k]),0)}</td>)}<td>{item.rows.reduce((n,row)=>n+sum(row),0)}</td></tr></tfoot></table>;
}
// Linhas aproximadas que o aviamento ocupa: se não couber no campo da ficha, vai para uma 2ª folha.
const trimLines=(item:TrimItem)=>item.mode==='sizes'?3:item.rows.length+3;

export default function SheetPrint({sheet}:{sheet:PrintableSheet}) {
  const rows=(sheet.colors||[]).map(row=>({...row}));
  // Mantém a ficha A4 inteira mesmo se CORES, tamanhos e quantidades estiverem vazios.
  const emptyRow=():SheetColorRow=>({cor:'',p:'',m:'',g:'',gg:'',xg:'',detalhes:''});
  while(rows.length<8)rows.push(emptyRow());
  const filled=rows;
  const trimItems=sheet.trimItems||[];
  const inline=trimItems.length>0&&trimItems.reduce((n,item)=>n+trimLines(item),0)<=(sheet.trims?.trim()?15:19);
  const total=filled.reduce((sum,row)=>sum+sizes.reduce((n,key)=>n+quantity(row[key]),0),0);
  return <div className="sheet-print-only"><div className="sheet-paper sheet-paper-a4">
    <div className="sheet-top">
      <div><div className="sheet-field"><strong>CLIENTE:</strong><span>{sheet.client?.trim()||'MB'}</span></div><div className="sheet-field"><strong>Modelo:</strong><span>{sheet.model}</span></div><div className="sheet-field sheet-ref-line"><strong>REF:</strong><span>{sheet.reference}</span>{sheet.piecePrice&&<div className="sheet-ref-price-box"><strong>Valor por peça:</strong><span>{sheet.piecePrice}</span></div>}</div><div className="sheet-field"><strong>Tipo de roupa:</strong><span>{sheet.pieceType||''}</span></div></div>
      <div><div className="sheet-field"><strong>Composição</strong><span>{sheet.composition}</span></div><div className="sheet-field"><strong>Tecido:</strong><span>{sheet.fabric||''}</span></div></div>
    </div>
    <div className="sheet-middle">
      <div className="sheet-field sheet-trims"><strong>Aviamentos</strong><span>{sheet.trims}</span>{inline&&<div className="trims-inline">{sheet.trimItems!.map((item,index)=><section key={index}><h4>{item.name}</h4><TrimTable item={item}/></section>)}</div>}</div>
      <div className="sheet-right">
        <div className="sheet-field"><strong>Oficina - Costureiro</strong><span>{sheet.assignedTailor}</span></div>
        <div className="sheet-field"><strong>Inf. p/ oficina</strong><span>{sheet.officeInstructions}</span></div>
        <div className="sheet-field sheet-oc-line"><strong>O.C:</strong><span>{sheet.oc}</span>{(sheet.sentDate||sheet.dueDate)&&<div className="sheet-oc-dates"><div><strong>Envio:</strong><span>{sheet.sentDate||'—'}</span></div><div><strong>Prazo:</strong><span>{sheet.dueDate||'—'}</span></div></div>}</div>
        <div className="sheet-field"><strong>Informações dos costureiros:</strong><span>{sheet.tailorInstructions}</span></div>
      </div>
    </div>
    <table className="sheet-table sheet-color-table"><colgroup><col className="sheet-col-color"/>{sizes.map(s=><col key={s} className="sheet-col-size"/>)}<col className="sheet-col-details"/></colgroup>
      <thead><tr>{['CORES','P','M','G','GG','XG','DETALHES'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{filled.map((row,i)=><tr key={i}>{columns.map(key=><td key={key}>{row[key]}</td>)}</tr>)}
        <tr className="sheet-total-row"><th>TOTAL</th>{sizes.map(key=><td key={key}>{filled.reduce((sum,row)=>sum+quantity(row[key]),0)}</td>)}<td>GERAL: {total}</td></tr>
      </tbody>
    </table>
    <div className="sheet-field sheet-finishing"><strong>Informações acabamento:</strong><span>{sheet.finishingInstructions}</span></div>
    <div className="sheet-field sheet-volumes"><strong>VOL</strong><span>{sheet.volumes||''}</span></div>
  </div>
  {trimItems.length>0&&!inline&&<div className="sheet-trims-page">
    <div className="trims-print-head"><h1>AVIAMENTOS</h1><div><span><b>O.C:</b> {sheet.oc}</span><span><b>REF:</b> {sheet.reference}</span><span><b>Modelo:</b> {sheet.model}</span><span><b>Costureiro:</b> {sheet.assignedTailor||'—'}</span></div></div>
    {trimItems.map((item,index)=><section className="trims-print-item" key={index}><h2>{item.name}</h2><TrimTable item={item}/></section>)}
  </div>}
  </div>;
}
