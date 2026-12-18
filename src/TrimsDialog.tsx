import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Printer, Trash2, X } from 'lucide-react';
import type { SheetColorRow, TrimItem, TrimMode } from './SheetPrint';

// Aviamentos da ficha: a pessoa só digita quantidades. Cada aviamento pode ser
// só por tamanho (etiqueta de composição), só por cor (cadarço) ou cor e tamanho.
// O resultado sai dentro do campo "Aviamentos" da própria ficha.
const SIZES = ['p', 'm', 'g', 'gg', 'xg'] as const;
type Size = (typeof SIZES)[number];
const LABELS: Record<Size, string> = { p: 'P', m: 'M', g: 'G', gg: 'GG', xg: 'XG' };
const MODES: { id: TrimMode; label: string }[] = [
  { id: 'sizes', label: 'Só tamanhos' },
  { id: 'colors', label: 'Só cores' },
  { id: 'both', label: 'Cores e tamanhos' },
];
const SUGGESTIONS: { name: string; mode: TrimMode }[] = [
  { name: 'Etiqueta de composição', mode: 'sizes' },
  { name: 'Cadarço', mode: 'colors' },
  { name: 'Etiqueta de tamanho', mode: 'sizes' },
  { name: 'Botão', mode: 'colors' },
  { name: 'Zíper', mode: 'colors' },
  { name: 'Elástico', mode: 'colors' },
  { name: 'Linha', mode: 'colors' },
];
const STORAGE = 'mb_aviamentos_itens_v2';

type Qty = Record<Size, string>;
type Draft = { id: number; name: string; mode: TrimMode; grid: Qty[]; single: Qty; byColor: string[] };
const blank = (): Qty => ({ p: '', m: '', g: '', gg: '', xg: '' });
const num = (v: string | undefined) => Number(v) || 0;
const sum = (q: Qty) => SIZES.reduce((n, k) => n + num(q[k]), 0);

const modeFor = (name: string): TrimMode => {
  const key = name.trim().toLowerCase();
  return SUGGESTIONS.find(s => s.name.toLowerCase() === key)?.mode ?? 'both';
};
const remembered = (): { name: string; mode: TrimMode }[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || '[]');
    return Array.isArray(saved)
      ? saved.filter((v): v is { name: string; mode: TrimMode } => !!v && typeof v.name === 'string' && !!v.name.trim() && ['sizes', 'colors', 'both'].includes(v.mode)).slice(0, 12)
      : [];
  } catch { return []; }
};

export default function TrimsDialog({ colors, header, onCancel, onPrint }: {
  colors: SheetColorRow[];
  header: { oc: string; reference: string; model: string };
  onCancel: () => void;
  onPrint: (items: TrimItem[]) => void;
}) {
  const sheetRows = useMemo(() => colors.filter(c => c.cor.trim()), [colors]);
  const names = useMemo(() => sheetRows.map(c => c.cor.trim()), [sheetRows]);
  const make = (id: number, name: string, mode: TrimMode): Draft => ({ id, name, mode, grid: names.map(blank), single: blank(), byColor: names.map(() => '') });
  const [items, setItems] = useState<Draft[]>(() => {
    const saved = remembered();
    const base = saved.length ? saved.slice(0, 2) : [{ name: 'Etiqueta de composição', mode: 'sizes' as TrimMode }, { name: 'Cadarço', mode: 'colors' as TrimMode }];
    return base.map((s, i) => make(i + 1, s.name, s.mode));
  });
  const [nextId, setNextId] = useState(10);
  const [custom, setCustom] = useState('');

  const update = (id: number, fn: (d: Draft) => Draft) => setItems(list => list.map(d => (d.id === id ? fn(d) : d)));
  const add = (name: string, mode?: TrimMode) => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    setItems(list => [...list, make(nextId, clean, mode ?? modeFor(clean))]);
    setNextId(n => n + 1);
    setCustom('');
  };
  const fromSheet = (id: number) => update(id, d => {
    const grid = sheetRows.map(c => ({ p: c.p || '', m: c.m || '', g: c.g || '', gg: c.gg || '', xg: c.xg || '' }));
    const single = blank();
    for (const row of grid) for (const k of SIZES) single[k] = String(num(single[k]) + num(row[k]) || '');
    return { ...d, grid, single, byColor: grid.map(r => String(sum(r) || '')) };
  });
  const total = (d: Draft) => d.mode === 'sizes' ? sum(d.single) : d.mode === 'colors' ? d.byColor.reduce((n, v) => n + num(v), 0) : d.grid.reduce((n, r) => n + sum(r), 0);
  const filled = items.filter(d => d.name.trim() && total(d) > 0);

  const confirm = () => {
    try { localStorage.setItem(STORAGE, JSON.stringify(items.map(d => ({ name: d.name.trim(), mode: d.mode })).filter(d => d.name).slice(0, 12))); } catch { /* sem armazenamento */ }
    onPrint(filled.map((d): TrimItem => ({
      name: d.name.trim(), mode: d.mode,
      rows: d.mode === 'sizes' ? [{ cor: '', ...d.single }]
        : d.mode === 'colors' ? names.map((cor, i) => ({ cor, ...blank(), qty: d.byColor[i] || '' }))
        : names.map((cor, i) => ({ cor, ...d.grid[i] })),
    })));
  };
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  const sizeHead = <>{SIZES.map(k => <th key={k}>{LABELS[k]}</th>)}</>;

  return createPortal(
    <div className="trims-overlay" role="presentation">
      <div className="trims-dialog" role="dialog" aria-modal="true" aria-labelledby="trims-title">
        <header className="trims-head">
          <div>
            <span className="trims-eyebrow">AVIAMENTOS DA FICHA</span>
            <h2 id="trims-title">OC {header.oc} · REF {header.reference}</h2>
            <p>{header.model || 'Modelo não informado'}. Digite só as quantidades: sai no campo Aviamentos da ficha. As cores vêm da ficha.</p>
          </div>
          <button type="button" className="icon-button" aria-label="Fechar" onClick={onCancel}><X size={18} /></button>
        </header>

        <div className="trims-body">
          {!names.length && <p className="trims-warning">Esta ficha ainda não tem cores. Os aviamentos por cor precisam das cores da ficha.</p>}
          {items.map(d => (
            <section className="trims-item" key={d.id}>
              <div className="trims-item-head">
                <input aria-label="Nome do aviamento" value={d.name} maxLength={60} onChange={e => update(d.id, x => ({ ...x, name: e.target.value }))} />
                <select aria-label={`Como contar ${d.name}`} value={d.mode} onChange={e => update(d.id, x => ({ ...x, mode: e.target.value as TrimMode }))}>
                  {MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
                <button type="button" className="outline-button" onClick={() => fromSheet(d.id)} title="Copia as quantidades da ficha para este aviamento">Usar quantidades da ficha</button>
                <button type="button" className="icon-button" aria-label={`Remover ${d.name}`} onClick={() => setItems(list => list.filter(x => x.id !== d.id))}><Trash2 size={16} /></button>
              </div>
              <div className="trims-table-wrap">
                {d.mode === 'sizes' && (
                  <table className="trims-table">
                    <thead><tr>{sizeHead}<th>TOTAL</th></tr></thead>
                    <tbody><tr>
                      {SIZES.map(k => <td key={k}><input inputMode="numeric" aria-label={`${d.name} ${LABELS[k]}`} value={d.single[k]} onChange={e => update(d.id, x => ({ ...x, single: { ...x.single, [k]: digits(e.target.value) } }))} /></td>)}
                      <td className="trims-sum">{sum(d.single)}</td>
                    </tr></tbody>
                  </table>
                )}
                {d.mode === 'colors' && (
                  <table className="trims-table trims-table-colors">
                    <thead><tr><th>COR</th><th>QUANTIDADE</th></tr></thead>
                    <tbody>{names.map((cor, i) => (
                      <tr key={cor + i}><th scope="row">{cor}</th>
                        <td><input inputMode="numeric" aria-label={`${d.name} ${cor}`} value={d.byColor[i] ?? ''} onChange={e => update(d.id, x => ({ ...x, byColor: x.byColor.map((v, j) => (j === i ? digits(e.target.value) : v)) }))} /></td></tr>
                    ))}</tbody>
                    <tfoot><tr><th>TOTAL</th><td className="trims-sum">{total(d)}</td></tr></tfoot>
                  </table>
                )}
                {d.mode === 'both' && (
                  <table className="trims-table">
                    <thead><tr><th>COR</th>{sizeHead}<th>TOTAL</th></tr></thead>
                    <tbody>{names.map((cor, i) => (
                      <tr key={cor + i}><th scope="row">{cor}</th>
                        {SIZES.map(k => <td key={k}><input inputMode="numeric" aria-label={`${d.name} ${cor} ${LABELS[k]}`} value={d.grid[i]?.[k] ?? ''} onChange={e => update(d.id, x => ({ ...x, grid: x.grid.map((r, j) => (j === i ? { ...r, [k]: digits(e.target.value) } : r)) }))} /></td>)}
                        <td className="trims-sum">{sum(d.grid[i] ?? blank())}</td></tr>
                    ))}</tbody>
                    <tfoot><tr><th>TOTAL</th>{SIZES.map(k => <td key={k}>{d.grid.reduce((n, r) => n + num(r[k]), 0)}</td>)}<td className="trims-sum">{total(d)}</td></tr></tfoot>
                  </table>
                )}
              </div>
            </section>
          ))}

          <div className="trims-add">
            <strong>Adicionar aviamento</strong>
            <div className="trims-chips">
              {SUGGESTIONS.filter(s => !items.some(d => d.name.trim().toLowerCase() === s.name.toLowerCase())).map(s => <button type="button" key={s.name} onClick={() => add(s.name, s.mode)}><Plus size={13} /> {s.name}</button>)}
            </div>
            <form onSubmit={e => { e.preventDefault(); add(custom); }}>
              <input aria-label="Outro aviamento" placeholder="Outro aviamento (ex.: Etiqueta de lavagem)" value={custom} maxLength={60} onChange={e => setCustom(e.target.value)} />
              <button type="submit" className="outline-button" disabled={!custom.trim()}>Adicionar</button>
            </form>
          </div>
        </div>

        <footer className="trims-foot">
          <button type="button" className="outline-button" onClick={() => onPrint([])}><Printer size={16} /> Imprimir só a ficha</button>
          <button type="button" className="primary-button" disabled={!filled.length} onClick={confirm}><Printer size={16} /> Imprimir ficha + aviamentos{filled.length ? ` (${filled.length})` : ''}</button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
