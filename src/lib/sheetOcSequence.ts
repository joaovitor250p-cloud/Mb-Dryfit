// As OCs 752, 753 e 754 devem continuar preservadas em qualquer limpeza.
export const protectedProductionOcs = ['752','753','754'] as const;
export const normalizeOcNumber=(value:unknown):number=>{
 const text=String(value??'').trim().replace(/^(?:O\.?\s*C\.?|ORDEM\s+DE\s+CORTE)\s*[:#-]?\s*/i,'');
 if(!/^\d{1,12}$/.test(text))return 0;
 const number=Number(text);
 return Number.isSafeInteger(number)&&number>0?number:0;
};
export function nextProductionOc(...collections:ReadonlyArray<ReadonlyArray<{oc:unknown}>>):string{
 const all=collections.flat().map(item=>normalizeOcNumber(item.oc));
 return String(Math.max(754,...all)+1);
}
export function isProtectedProductionOc(value:unknown):boolean{
 return protectedProductionOcs.includes(String(normalizeOcNumber(value)) as typeof protectedProductionOcs[number]);
}

// Compara números de OC ignorando zeros à esquerda e prefixos ("OC 0812" = "812").
export function sameOcNumber(a:unknown,b:unknown):boolean{
 const na=normalizeOcNumber(a),nb=normalizeOcNumber(b);
 if(na&&nb)return na===nb;
 const ta=String(a??'').trim().toUpperCase(),tb=String(b??'').trim().toUpperCase();
 return !!ta&&ta===tb;
}
// Pagamento confirmado (Pago com data) é definitivo: não pode ser desfeito,
// alterado nem excluído. "Sem pagamento" (Pago sem data) não é um pagamento.
export function isPaymentLocked(order:{paymentDone?:unknown;paidAt?:unknown}):boolean{
 return String(order.paymentDone??'').trim().toUpperCase()==='OK'&&String(order.paidAt??'').trim()!=='';
}
