import { useMemo, useState } from 'react';
import { History, Search, X } from 'lucide-react';

export type AuditEntry = {
  id: string; actorEmail: string; action: string; modelName: string;
  before?: any; after?: any; summary?: string; at?: any;
};

/** Nome em português de cada tipo de ação. O que não estiver aqui aparece com o código "limpo". */
const LABELS: Record<string, string> = {
  ficha_rascunho: 'Rascunho de ficha salvo',
  ficha_enfesto: 'Ficha enviada ao Enfesto',
  ficha_enviada: 'Ficha enviada ao costureiro',
  production_sheet_revision: 'Ficha revisada',
  tailor_reassignment: 'Costureiro trocado',
  oc_criada: 'OC criada',
  oc_editada: 'OC editada',
  oc_entregue: 'OC marcada como entregue',
  oc_paga: 'OC marcada como paga',
  oc_excluida: 'OC excluída',
  conferiu_entrega_defeitos_oc: 'Entrega e defeitos conferidos',
  desmarcou_pagamento_oc: 'Pagamento desmarcado',
  corte_pronto: 'Corte marcado como pronto',
  preco_ref_cadastrado: 'Preço de REF cadastrado',
  pedido_amostra_criado: 'Pedido adicionado em A fazer',
  pedido_amostra_pronto: 'Pedido de amostra marcado como pronto',
  pedido_amostra_voltou: 'Pedido de amostra voltou para A fazer',
  pedido_amostra_excluido: 'Pedido de amostra excluído',
  excluiu_oc: 'Corte excluído',
  excluiu_oc_em_lote: 'Cortes excluídos em lote',
  padronizou_costureiros_amostras: 'Nomes de costureiros padronizados',
  importacao_csv_inicial_ocs: 'Importação inicial de OCs',
  adicionou: 'Modelo adicionado',
  editou: 'Modelo editado',
  excluiu: 'Modelo excluído',
  excluiu_em_lote: 'Modelos excluídos em lote',
  importou: 'Modelos importados',
  importou_atualizacao: 'Modelos atualizados por importação',
};

const GROUPS: [string, string, RegExp][] = [
  ['fichas', 'Fichas e distribuição', /^(ficha_|production_sheet|tailor_|preco_)/],
  ['ocs', 'OCs e pagamentos', /^(oc_|conferiu_|desmarcou_|importacao_csv)/],
  ['amostras', 'Amostras e cortes', /^(pedido_amostra|corte_|excluiu_oc|padronizou_)/],
  ['modelos', 'Catálogo de modelos', /^(adicionou|editou|excluiu|importou)/],
];
const groupOf = (action: string) => GROUPS.find(([, , test]) => test.test(action))?.[0] || 'outros';

export const actionLabel = (action: string) => LABELS[action]
  || (action || 'Ação').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

const stamp = (entry: AuditEntry) => entry.at?.toDate?.() as Date | undefined;
const dayOf = (date?: Date) => date ? date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : 'Data pendente';

const show = (value: unknown) => value === null || value === undefined || value === '' ? 'vazio'
  : typeof value === 'object' ? JSON.stringify(value) : String(value);

/** Lista "campo: antes → depois" quando antes/depois são objetos simples. */
function Changes({ entry }: { entry: AuditEntry }) {
  const before = entry.before && typeof entry.before === 'object' ? entry.before as Record<string, unknown> : {};
  const after = entry.after && typeof entry.after === 'object' ? entry.after as Record<string, unknown> : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  if (!keys.length) return <p className="history-empty-detail">Sem detalhes além do resumo.</p>;
  return <ul className="history-changes">{keys.slice(0, 40).map(key => <li key={key}>
    <strong>{key}</strong>
    <span className="from">{show(before[key])}</span>
    <span className="arrow">→</span>
    <span className="to">{show(after[key])}</span>
  </li>)}</ul>;
}

type Props = { audit: AuditEntry[]; onClose: () => void; onMore: () => void; canMore: boolean };

export default function ActivityHistory({ audit, onClose, onMore, canMore }: Props) {
  const [text, setText] = useState('');
  const [person, setPerson] = useState('');
  const [group, setGroup] = useState('');
  const people = useMemo(() => [...new Set(audit.map(entry => entry.actorEmail).filter(Boolean))].sort(), [audit]);
  const shown = useMemo(() => {
    const needle = text.trim().toLocaleLowerCase('pt-BR');
    return audit.filter(entry => (!person || entry.actorEmail === person)
      && (!group || groupOf(entry.action) === group)
      && (!needle || [entry.action, actionLabel(entry.action), entry.modelName, entry.summary, entry.actorEmail].join(' ').toLocaleLowerCase('pt-BR').includes(needle)));
  }, [audit, text, person, group]);
  const days = useMemo(() => {
    const map = new Map<string, AuditEntry[]>();
    for (const entry of shown) map.set(dayOf(stamp(entry)), [...(map.get(dayOf(stamp(entry))) || []), entry]);
    return [...map.entries()];
  }, [shown]);

  return <>
    <div className="modal-head"><div><h2>Histórico de alterações</h2><p>Tudo o que foi feito no sistema: quem fez, quando e o que mudou. Os mais novos aparecem primeiro.</p></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X /></button></div>
    <div className="history-filters">
      <label className="history-search"><Search size={16} /><input value={text} onChange={event => setText(event.target.value)} placeholder="Buscar OC, e-mail, ação..." /></label>
      <select aria-label="Filtrar por pessoa" value={person} onChange={event => setPerson(event.target.value)}><option value="">Todas as pessoas</option>{people.map(email => <option key={email} value={email}>{email}</option>)}</select>
      <select aria-label="Filtrar por área" value={group} onChange={event => setGroup(event.target.value)}><option value="">Todas as áreas</option>{GROUPS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}<option value="outros">Outros</option></select>
    </div>
    <p className="history-count">{shown.length} registro(s){shown.length !== audit.length ? ` de ${audit.length}` : ''}</p>
    <div className="history-list history-days">
      {days.length ? days.map(([day, entries]) => <section key={day} className="history-day">
        <h3>{day}</h3>
        {entries.map(entry => <article className="history-item" key={entry.id}>
          <div className="history-icon"><History size={18} /></div>
          <div className="history-body">
            <div className="history-top"><span className={`history-tag tag-${groupOf(entry.action)}`}>{actionLabel(entry.action)}</span><strong>{entry.modelName}</strong></div>
            {entry.summary && <p className="history-summary">{entry.summary}</p>}
            <p className="history-who"><b>{entry.actorEmail || 'sem e-mail'}</b> · {stamp(entry)?.toLocaleTimeString('pt-BR') || 'Data pendente'}</p>
            <details><summary>O que mudou</summary><Changes entry={entry} /><details className="history-raw"><summary>Dados completos</summary><pre>{JSON.stringify({ antes: entry.before, depois: entry.after }, null, 2)}</pre></details></details>
          </div>
        </article>)}
      </section>) : <div className="empty-state"><History /><strong>Nenhum evento encontrado</strong></div>}
    </div>
    <div className="modal-actions">{canMore && <button className="outline-button" onClick={onMore}>Ver registros mais antigos</button>}<button className="outline-button" onClick={onClose}>Fechar</button></div>
  </>;
}
