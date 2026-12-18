import { workshopKey } from './workshopNames';
export type ReferencePrice={reference:string;type:string;price:string};
export const TYPES=['Camiseta','M.L.','Regata','Bermuda','Calça'];
export const STARTER_PRICES:ReferencePrice[]=[
  {reference:'10219',type:'Calça',price:'10'},
  {reference:'10221',type:'Calça',price:'10'},
  {reference:'10232',type:'Calça',price:'12'},
  {reference:'10011',type:'Calça',price:'10'},
  {reference:'10222',type:'Calça',price:'11'},
  {reference:'10234',type:'Calça',price:'10'},
  {reference:'10039',type:'Bermuda',price:'6,5'},
  {reference:'10211',type:'Bermuda',price:'8'},
  {reference:'10055',type:'Bermuda',price:'6,5'},
  {reference:'10118',type:'Bermuda',price:'7'},
  {reference:'10128',type:'Bermuda',price:'8'},
  {reference:'10223',type:'Bermuda',price:'7,5'},
  {reference:'10226',type:'Bermuda',price:'6,5'},
  {reference:'10166',type:'Bermuda',price:'7'},
  {reference:'10171',type:'Bermuda',price:'7'},
  {reference:'10217',type:'Bermuda',price:'7'},
  {reference:'10141',type:'Bermuda',price:'8'},
  {reference:'10030',type:'Bermuda',price:'10'},
  {reference:'10105',type:'Bermuda',price:'7'},
  {reference:'11003',type:'Bermuda',price:'7'},
  {reference:'10121',type:'Bermuda',price:'7'},
  {reference:'10235',type:'Bermuda',price:'8'},
  {reference:'10242',type:'Bermuda',price:'6,5'},
  {reference:'10132',type:'Bermuda',price:'8'},
  {reference:'10148',type:'Bermuda',price:'8'},
  {reference:'10062',type:'Bermuda',price:'8'},
  {reference:'10246',type:'Bermuda',price:'7,5'},
  {reference:'10169',type:'Bermuda',price:'8'},
  {reference:'10119',type:'Bermuda',price:'7,5'},
  {reference:'10241',type:'Bermuda',price:'8'},
  {reference:'10264',type:'Bermuda',price:'7,5'},
  {reference:'10101',type:'Bermuda',price:'7'},
  {reference:'10265',type:'Bermuda',price:'7,5'},
  {reference:'10266',type:'Bermuda',price:'7'},
  {reference:'10165',type:'Bermuda',price:'8'},
  {reference:'10192',type:'Bermuda',price:'7,5'},
  {reference:'10272',type:'Bermuda',price:'7'},
  {reference:'1225',type:'Bermuda',price:'6,5'},
  {reference:'10255',type:'Bermuda',price:'8'},
  {reference:'10170',type:'Bermuda',price:'7'},
  {reference:'10280',type:'Bermuda',price:'7'},
  {reference:'10278',type:'Bermuda',price:'7'},
  {reference:'10275',type:'Bermuda',price:'8'},
  {reference:'10291',type:'Bermuda',price:'7'},
  {reference:'10251',type:'Bermuda',price:'7'},
  {reference:'1227',type:'Bermuda',price:'8'},
  {reference:'10238',type:'Camiseta',price:'3,5'},
  {reference:'10253',type:'Camiseta',price:'5'},
  {reference:'10263',type:'Camiseta',price:'5'},
  {reference:'10178',type:'Camiseta',price:'4'},
  {reference:'10271',type:'Camiseta',price:'5'},
  {reference:'10273',type:'Camiseta',price:'5'},
  {reference:'10277',type:'Camiseta',price:'4'},
  {reference:'10089',type:'Camiseta',price:'3,5'},
  {reference:'1228',type:'Camiseta',price:'4,5'},
  {reference:'1226',type:'Camiseta',price:'4,5'},
  {reference:'10282',type:'Camiseta',price:'5'},
  {reference:'10284',type:'Camiseta',price:'5'},
  {reference:'10283',type:'Camiseta',price:'5,5'},
  {reference:'10285',type:'Camiseta',price:'4'},
  {reference:'10288',type:'Camiseta',price:'5'},
  {reference:'10286',type:'Camiseta',price:'3,5'},
  {reference:'10279',type:'Camiseta',price:'3,5'},
  {reference:'10287',type:'Camiseta',price:'5'},
  {reference:'10295',type:'Camiseta',price:'4'},
  {reference:'10296',type:'Camiseta',price:'5'},
  {reference:'10290',type:'Camiseta',price:'4,5'},
  {reference:'10297',type:'Camiseta',price:'4'},
  {reference:'10357',type:'Camiseta',price:'3'},
  {reference:'10088',type:'Camiseta',price:'3,5'},
  {reference:'10216',type:'Camiseta',price:'3,5'},
  {reference:'10001',type:'Camiseta',price:'4,5'},
  {reference:'10025',type:'Camiseta',price:'6'},
  {reference:'10239',type:'Camiseta',price:'4,5'},
  {reference:'10230',type:'Camiseta',price:'5'},
  {reference:'10243',type:'Camiseta',price:'4'},
  {reference:'10127',type:'Camiseta',price:'4,5'},
  {reference:'10161',type:'Camiseta',price:'5'},
  {reference:'10139',type:'Camiseta',price:'4,5'},
  {reference:'10249',type:'Camiseta',price:'4,5'},
  {reference:'10204',type:'Camiseta',price:'4,5'},
  {reference:'10206',type:'Camiseta',price:'4,5'},
  {reference:'10235',type:'Camiseta',price:'4,5'},
  {reference:'10245',type:'Camiseta',price:'4,5'},
  {reference:'10215',type:'Regata',price:'3,5'},
  {reference:'10212',type:'Regata',price:'4'},
  {reference:'10281',type:'Regata',price:'5'},
  {reference:'10294',type:'Regata',price:'4'},
  {reference:'10300',type:'Regata',price:'4'},
  {reference:'10306',type:'Regata',price:'3,5'},
  {reference:'10302',type:'Regata',price:'4'},
  {reference:'10279',type:'Regata',price:'4,5'},
  {reference:'10308',type:'Regata',price:'4,5'},
  {reference:'10309',type:'Regata',price:'4,5'},
  {reference:'10236',type:'M.L.',price:'8'},
  {reference:'10233',type:'M.L.',price:'7'},
  {reference:'10221',type:'M.L.',price:'6,5'},
  {reference:'10237',type:'M.L.',price:'7'},
  {reference:'10162',type:'M.L.',price:'6'},
  {reference:'10002',type:'M.L.',price:'5'}
];
/** Preço padrão já cadastrado para a REF (e o tipo, quando informado). Vazio se não houver. */
export const registeredPrice=(prices:ReferencePrice[],reference:string,type=''):string=>{
  const key=String(reference||'').trim().toUpperCase();
  if(!key)return '';
  const kind=type?normalizedGarmentType(type):'';
  const found=prices.find(p=>p.reference.trim().toUpperCase()===key&&(!kind||normalizedGarmentType(p.type)===kind)&&Number.isFinite(parsePrice(String(p.price||''))));
  return found?String(found.price):'';
};
export const KEY=(type:string,reference:string)=>`${type.trim().toLowerCase().replace(/\./g,'')}__${reference.trim().toUpperCase()}`;
// Aceita 4,50 / 4.50 / R$ 1.234,56; nunca interpreta 4.50 como 450.
export const parsePrice=(raw:string):number=>{
  const value=String(raw??'').trim().replace(/^R\$\s*/i,'').replace(/\s/g,'');
  if(!value)return NaN;
  let normalized:string;
  if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value))normalized=value.replace(/\./g,'').replace(',','.');
  else if(/^\d+(?:,\d{1,2})?$/.test(value))normalized=value.replace(',','.');
  else if(/^\d+(?:\.\d{1,2})?$/.test(value))normalized=value;
  else return NaN;
  const amount=Number(normalized);
  return Number.isFinite(amount)&&amount>0?amount:NaN;
};
export const currency=(n:number)=>n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
/**
 * MAURO: piso de R$ 6,00 apenas quando NÃO existir preço especial
 * cadastrado para esta REF e tipo de peça.
 *
 * Os preços especiais do costureiro sempre têm prioridade, mesmo abaixo
 * de R$ 6,00; preços padrão de R$ 6,00 ou acima permanecem intactos.
 * Não inventa preço para REF sem preço padrão válido.
 */
export const priceWithMauroMinimum=(tailor:string,regularPrice:string,explicitSpecial=false):string=>{
  if(explicitSpecial)return regularPrice;
  const amount=parsePrice(regularPrice);
  if(workshopKey(tailor)==='MAURO'&&Number.isFinite(amount)&&amount<6)return '6,00';
  return regularPrice;
};

export const eligibleTypes=(name:string)=>['MAURO','DARIO MEDINA','JHONY','RODRIGO'].includes(workshopKey(name))?(workshopKey(name)==='RODRIGO'?TYPES:TYPES.slice(0,3)):['Bermuda','Calça'];
export const TAILORS=['Mauro','Dario Medina','Jony','Rodrigo','Dona Francisca','Ramiro','Victor','Theodoro','Virgílio'];


// Um costureiro só pode ser escolhido para tipos que produz.
// Para os 9 costureiros iniciais, o cadastro conhecido funciona como
// alternativa quando o campo "types" ainda não foi preenchido no Firebase.
// Uma oficina nova sem tipos cadastrados não é liberada para todas as peças.
export const normalizedGarmentType=(input:string):string=>{
  const key=String(input||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
  if(['CAMISA','CAMISETA','CAMISETA / CAMISA','CAMISA / CAMISETA'].includes(key))return 'Camiseta';
  if(['M.L.','M.L','ML','MANGA LONGA','CAMISETA MANGA LONGA','CAMISA MANGA LONGA'].includes(key))return 'M.L.';
  if(key==='REGATA')return 'Regata';
  if(key==='BERMUDA')return 'Bermuda';
  if(key==='CALCA')return 'Calça';
  // Tipos personalizados podem ser cadastrados em Oficinas. Não liberar costureiros
  // sem a categoria correspondente, mas preservar o texto digitado.
  return key.slice(0,80);
};
export const canSewType=(name:string,type:string,registeredTypes:string[]=[]):boolean=>{
  const kind=normalizedGarmentType(type);
  if(!kind)return false;
  const listed=registeredTypes.map(normalizedGarmentType).filter(Boolean);
  if(listed.length)return listed.includes(kind);
  if(!TAILORS.some(t=>workshopKey(t)===workshopKey(name)))return false;
  return eligibleTypes(name).includes(kind);
};
