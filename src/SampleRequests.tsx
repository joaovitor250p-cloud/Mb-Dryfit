import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc, deleteDoc, type Firestore } from 'firebase/firestore';
import { CheckCircle2, ChevronDown, ImagePlus, Inbox, RotateCcw, Send, Trash2, X, ZoomIn } from 'lucide-react';
import PhotoLightbox from './PhotoLightbox';
import { optimizePhoto } from './lib/photos';
import { PageActiveContext } from './lib/pageMemory';
import { suggestionModels, warmSuggestionPhotos } from './lib/suggestionPhotos';
import type { Model } from './lib/catalog';
import { logActivity } from './lib/activityLog';

const COLLECTION = 'sample_requests';
const IMAGE_LIMIT = 190000;

export type SampleRequest = {
  id: string; title: string; description: string; imageData: string;
  status: 'pending' | 'done'; createdAt?: any; completedAt?: any;
};

const millis = (value: any) => value?.toMillis?.() ?? (value?.seconds ? value.seconds * 1000 : Date.now());
const when = (value: any) => value ? new Date(millis(value)).toLocaleDateString('pt-BR') : 'agora';
const failure = (error: any) => error?.code === 'permission-denied'
  ? 'O Firebase ainda não liberou os pedidos de amostra para esta conta. Publique a regra "sample_requests".'
  : 'Não foi possível concluir. Confira a internet e tente de novo.';

export function useSampleRequests(db: Firestore, enabled: boolean) {
  const [items, setItems] = useState<SampleRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    return onSnapshot(collection(db, COLLECTION), snapshot => {
      setItems(snapshot.docs.map(item => ({ ...(item.data() as Omit<SampleRequest, 'id'>), id: item.id })));
      setError(''); setLoading(false);
    }, reason => { setError(failure(reason)); setLoading(false); });
  }, [db, enabled]);
  return { items, loading, error };
}

const create = (db: Firestore, user: User, title: string, description: string, imageData: string) => setDoc(doc(collection(db, COLLECTION)), {
  title, description, imageData, status: 'pending',
  createdAt: serverTimestamp(), createdBy: user.uid,
  updatedAt: serverTimestamp(), updatedBy: user.uid,
  completedAt: null, completedBy: null,
});

export type PickedSample = { oc: string; name: string; reference: string; imageData: string };
const OC_PREFIX = /^OC (\S+) · /;
/** A foto do modelo de reposição fica como link na descrição (linha "FOTO https://...") e não conta como observação. */
const splitDescription = (description: string) => {
  const photo: string[] = [];
  const lines = (description || '').split('\n').filter(line => {
    const link = line.match(/^FOTO (https:\/\/\S+)$/)?.[1];
    if (link) { photo.push(link); return false; }
    return true;
  });
  return { text: lines.join('\n'), replenishPhoto: photo[0] || '' };
};
/** OCs que já têm pedido esperando, para não adicionar duas vezes. */
export const requestedOcs = (items: SampleRequest[]) => items.filter(item => item.status === 'pending').map(item => item.title.match(OC_PREFIX)?.[1] || '').filter(Boolean);

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(Error('Não foi possível abrir a imagem.'));
  image.src = src;
});

/** Foto do catálogo (data: ou link) vira uma imagem pequena o bastante para o pedido. */
async function imageToData(source: string) {
  let url = source, temporary = '';
  if (!source.startsWith('data:')) { url = temporary = URL.createObjectURL(await (await fetch(source)).blob()); }
  try {
    const image = await load(url);
    const scale = Math.min(1, 1100 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale)); canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('Não foi possível usar a foto dessa sugestão.');
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5, 0.35]) {
      const webp = canvas.toDataURL('image/webp', quality);
      const encoded = webp.startsWith('data:image/webp;') ? webp : canvas.toDataURL('image/jpeg', quality);
      if (encoded.length <= IMAGE_LIMIT) return encoded;
    }
    throw Error('A foto dessa sugestão ficou grande demais.');
  } finally { if (temporary) URL.revokeObjectURL(temporary); }
}

/** O pedido guarda uma imagem só: junta a enviada e a do modelo lado a lado, com legenda. */
async function sideBySide(art: string, model: string, replenishment = false) {
  const parts = await Promise.all([load(art), load(model)]);
  const labels = [replenishment ? 'REPOSIÇÃO' : 'IMAGEM ENVIADA', 'MODELO DA AMOSTRA'];
  for (const height of [760, 600, 460, 340]) {
    const widths = parts.map(image => Math.round(image.width * height / image.height));
    const gap = 12, bar = 44;
    const canvas = document.createElement('canvas');
    canvas.width = widths[0] + gap + widths[1]; canvas.height = height + bar;
    const context = canvas.getContext('2d');
    if (!context) break;
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = 'bold 20px sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle';
    let x = 0;
    parts.forEach((image, index) => {
      context.fillStyle = '#222'; context.fillText(labels[index], x + widths[index] / 2, bar / 2, widths[index] - 8);
      context.drawImage(image, x, bar, widths[index], height);
      x += widths[index] + gap;
    });
    for (const quality of [0.76, 0.6, 0.45]) {
      const webp = canvas.toDataURL('image/webp', quality);
      const encoded = webp.startsWith('data:image/webp;') ? webp : canvas.toDataURL('image/jpeg', quality);
      if (encoded.length <= IMAGE_LIMIT) return encoded;
    }
  }
  throw Error('A imagem ficou grande demais. Tente outra foto.');
}

export function AddSampleDialog({ db, user, sample, models, onClose }: { db: Firestore; user: User; sample: PickedSample; models: Model[]; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [art, setArt] = useState('');
  // Reposição: o modelo do catálogo escolhido nas sugestões. Vazio = pedido normal (modelo novo ou escrito).
  const [replenish, setReplenish] = useState<Model | null>(null);
  const [zoomSource, setZoomSource] = useState('');
  const sourceOf = (item: Model | null) => (item?.imageData || item?.fallbackImageData || '');
  const allSuggestions = suggestionModels(sample.reference, models).filter(item => item.imageData || item.fallbackImageData);
  // As fotos do catálogo são grandes: mostra poucas de início e baixa uma de cada vez, com prioridade.
  const [showAll, setShowAll] = useState(false);
  const suggestions = showAll ? allSuggestions : allSuggestions.slice(0, 6);
  useEffect(() => warmSuggestionPhotos(suggestions, true), [sample.reference, models, showAll]);
  const pickSuggestion = async (item: Model) => {
    setBusy(true); setMessage('');
    try {
      const source = sourceOf(item);
      // Fotos do catálogo ficam num endereço de outro site: não dá para copiá-las, então vão como link.
      // Só as fotos pequenas guardadas dentro do sistema (data:) são copiadas para o pedido.
      setArt(source.startsWith('data:') ? await imageToData(source) : '');
      setReplenish(item);
    } catch (reason: any) { setMessage(reason?.message || 'Não foi possível usar a foto dessa sugestão.'); }
    finally { setBusy(false); }
  };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const choose = async (file?: File) => {
    if (!file) return;
    setBusy(true); setMessage('');
    try { setArt(await optimizePhoto(file, IMAGE_LIMIT, 1100)); setReplenish(null); }
    catch (reason: any) { setMessage(reason?.message || 'Não foi possível abrir essa foto.'); }
    finally { setBusy(false); }
  };
  const add = async () => {
    setBusy(true); setMessage('');
    try {
      const link = sourceOf(replenish).startsWith('https://') ? sourceOf(replenish) : '';
      const description = [`REF ${sample.reference || 'sem código'}`, replenish ? `REPOSIÇÃO de ${replenish.name}` : '', link ? `FOTO ${link}` : '', note.trim()].filter(Boolean).join('\n');
      const model = sample.imageData?.startsWith('data:image/') ? sample.imageData : '';
      const photo = art && model ? await sideBySide(art, model, !!replenish) : art || model;
      await create(db, user, (replenish ? `OC ${sample.oc} · REPOSIÇÃO · ${sample.name}` : `OC ${sample.oc} · ${sample.name}`).slice(0, 120), description, photo);
      void logActivity(db, user, { action: 'pedido_amostra_criado', label: `OC ${sample.oc} · ${sample.name}`, summary: `${replenish ? 'Adicionou em A fazer a REPOSIÇÃO' : 'Adicionou em A fazer a amostra'} da OC ${sample.oc} (${sample.name}, REF ${sample.reference || 'sem código'})${note.trim() ? ` com a observação: ${note.trim()}` : ''}${art ? '. Com imagem anexada' : ''}.`, after: { oc: sample.oc, ref: sample.reference, observacao: note.trim(), comImagem: !!art } });
      onClose();
    } catch (reason: any) { setMessage(reason?.code ? failure(reason) : reason?.message || failure(reason)); setBusy(false); }
  };
  return createPortal(<div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal request-dialog" role="dialog" aria-modal="true" aria-labelledby="add-sample-title">
      <h2 id="add-sample-title">Adicionar para fazer</h2>
      <p><strong>{sample.name}</strong> · OC {sample.oc} · REF {sample.reference || 'sem código'}</p>
      {sample.imageData && <img src={sample.imageData} alt={`Foto de ${sample.name}`} />}
      {suggestions.length > 0 && <section className="request-suggestions">
        <h3>Sugestão de reposição</h3>
        <p>Modelos do catálogo com a mesma REF. Toque no nome para escolher como reposição, ou em “Ver foto” para ampliar.</p>
        <div className="request-suggestion-list">{suggestions.map(item => <div key={item.id} className={`request-suggestion ${replenish?.id === item.id ? 'selected' : ''}`}><button type="button" className="request-suggestion-pick" disabled={busy} onClick={() => void pickSuggestion(item)}><img src={sourceOf(item)} alt={`Modelo ${item.name}`} loading="eager" decoding="async" /><span>{item.name}</span></button><button type="button" className="request-suggestion-zoom" onClick={() => setZoomSource(sourceOf(item))}><ZoomIn size={13} /> Ver foto</button></div>)}{!showAll && allSuggestions.length > suggestions.length && <button type="button" className="request-suggestion-more" onClick={() => setShowAll(true)}>Ver mais {allSuggestions.length - suggestions.length}</button>}</div>
      </section>}
      {replenish && <div className="request-replenish-tag">Este pedido será salvo como <strong>REPOSIÇÃO</strong> de {replenish.name}.</div>}
      <div className="request-image">
        {replenish
          ? <div className="request-preview"><button type="button" className="request-preview-zoom" onClick={() => setZoomSource(sourceOf(replenish))} aria-label="Ampliar o modelo de reposição"><img src={sourceOf(replenish)} alt={`Reposição: ${replenish.name}`} /></button><button type="button" className="outline-button" onClick={() => { setArt(''); setReplenish(null); }}><X size={15} /> Tirar reposição</button></div>
          : art
          ? <div className="request-preview"><img src={art} alt="Imagem anexada" /><button type="button" className="outline-button" onClick={() => { setArt(''); setReplenish(null); }}><X size={15} /> Tirar imagem</button></div>
          : <label className="request-drop"><ImagePlus size={24} /><strong>Anexar sua imagem</strong><span>Arte, estampa ou foto de como quer</span>
              <input type="file" accept="image/*" onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
            </label>}
      </div>
      <label>Observação <small>opcional</small>
        <textarea rows={3} maxLength={1800} value={note} onChange={event => setNote(event.target.value)} placeholder="Cor, tamanho, o que mudar..." />
      </label>
      {message && <div className="production-alert" role="alert">{message}</div>}
      {zoomSource && <PhotoLightbox src={zoomSource} title={replenish ? `Reposição: ${replenish.name}` : 'Modelo do catálogo'} detail={`REF ${sample.reference || 'sem código'}`} onClose={() => setZoomSource('')} />}
      <div className="request-actions">
        <button type="button" className="primary-button request-ready" disabled={busy} onClick={() => void add()}><Send size={17} /> {busy ? 'Aguarde...' : 'Adicionar'}</button>
        <button type="button" className="outline-button" onClick={onClose}>Cancelar</button>
      </div>
    </section>
  </div>, document.body);
}

/** Pedidos marcados como prontos, com os dados separados para aparecer em Cortes > Prontos. */
export const madeSamples = (items: SampleRequest[]) => items.filter(item => item.status === 'done')
  .sort((a, b) => millis(b.completedAt) - millis(a.completedAt))
  .map(item => {
    const split = splitDescription(item.description);
    const lines = split.text.split('\n');
    const reference = lines[0]?.startsWith('REF ') ? lines.shift()!.slice(4) : '';
    return {
      id: item.id, oc: item.title.match(OC_PREFIX)?.[1] || '', name: item.title.replace(OC_PREFIX, ''),
      reference, note: lines.join('\n').trim(), imageData: item.imageData, replenishPhoto: split.replenishPhoto, completed: when(item.completedAt),
    };
  });
export type MadeSample = ReturnType<typeof madeSamples>[number];

export function MadeSampleCard({ db, user, sample, canReopen, onOpen }: { db: Firestore; user: User; sample: MadeSample; canReopen: boolean; onOpen: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const reopen = async () => {
    setBusy(true); setMessage('');
    try {
      await updateDoc(doc(db, COLLECTION, sample.id), { status: 'pending', completedAt: null, completedBy: null, updatedAt: serverTimestamp(), updatedBy: user.uid });
      void logActivity(db, user, { action: 'pedido_amostra_voltou', label: `OC ${sample.oc} · ${sample.name}`, summary: `Voltou para A fazer o pedido da OC ${sample.oc} (${sample.name}), a partir de Cortes > Prontos.`, before: { situacao: 'Pronto' }, after: { situacao: 'A fazer' } });
    } catch (reason) { setMessage(failure(reason)); setBusy(false); }
  };
  return <article className="production-card made-sample-card">
    <div className="production-photo">
      {(sample.replenishPhoto || sample.imageData)
        ? <button type="button" className="made-sample-photo" onClick={onOpen} aria-label={`Ampliar foto de ${sample.name}`}><img src={sample.replenishPhoto || sample.imageData} alt={`Foto de ${sample.name}`} loading="lazy" decoding="async" /></button>
        : <div className="model-photo-placeholder"><ImagePlus size={28} /><span>Sem foto</span></div>}
      <span className="production-status done">PRONTO</span>
    </div>
    <div className="production-details">
      {sample.oc && <div className="production-oc">OC {sample.oc}</div>}
      <h3>{sample.name}</h3>
      <dl>
        {sample.reference && <div><dt>REF</dt><dd>{sample.reference}</dd></div>}
        <div><dt>Pronto em</dt><dd>{sample.completed}</dd></div>
      </dl>
      <p className="made-sample-note"><strong>Observação</strong>{sample.note || 'Sem observação'}</p>
      {message && <div className="production-alert" role="alert">{message}</div>}
      {canReopen && <div className="production-actions"><button type="button" className="outline-button" disabled={busy} onClick={() => void reopen()}><RotateCcw size={16} /> Voltar para A fazer</button></div>}
    </div>
  </article>;
}

type ListProps = { db: Firestore; user: User; items: SampleRequest[]; loading: boolean; error: string; canEdit: boolean; isAdmin: boolean };

export function SampleRequestQueue({ db, user, items, loading, error, canEdit, isAdmin }: ListProps) {
  const active = useContext(PageActiveContext);
  const [open, setOpen] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState<{ title: string; images: string[] } | null>(null);

  const pending = items.filter(item => item.status === 'pending').sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
  const done = items.filter(item => item.status === 'done').sort((a, b) => millis(b.completedAt) - millis(a.completedAt));

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id); setMessage('');
    try { await action(); } catch (reason) { setMessage(failure(reason)); }
    finally { setBusy(''); }
  };
  const mark = (item: SampleRequest, status: SampleRequest['status']) => run(item.id, async () => {
    await updateDoc(doc(db, COLLECTION, item.id), {
      status, completedAt: status === 'done' ? serverTimestamp() : null, completedBy: status === 'done' ? user.uid : null,
      updatedAt: serverTimestamp(), updatedBy: user.uid,
    });
    void logActivity(db, user, { action: status === 'done' ? 'pedido_amostra_pronto' : 'pedido_amostra_voltou', label: item.title, summary: status === 'done' ? `Marcou como PRONTO o pedido: ${item.title}.` : `Voltou para A fazer o pedido: ${item.title}.`, before: { situacao: status === 'done' ? 'A fazer' : 'Pronto' }, after: { situacao: status === 'done' ? 'Pronto' : 'A fazer' } });
  });
  const remove = (item: SampleRequest) => {
    if (window.confirm(`Excluir o pedido "${item.title}"? Não dá para desfazer.`)) void run(item.id, async () => { await deleteDoc(doc(db, COLLECTION, item.id)); void logActivity(db, user, { action: 'pedido_amostra_excluido', label: item.title, summary: `Excluiu o pedido: ${item.title}.`, before: { situacao: item.status === 'done' ? 'Pronto' : 'A fazer' } }); });
  };

  const card = (item: SampleRequest) => {
    const expanded = open === item.id;
    const { text, replenishPhoto } = splitDescription(item.description);
    const gallery = [replenishPhoto, item.imageData].filter(Boolean);
    return <article key={item.id} className={`request-card${expanded ? ' open' : ''}${item.status === 'done' ? ' done' : ''}`}>
      <button type="button" className="request-summary" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : item.id)}>
        {(replenishPhoto || item.imageData) ? <img src={replenishPhoto || item.imageData} alt="" loading="lazy" decoding="async" /> : <span className="request-noimage">Aa</span>}
        <span><strong>{item.title}</strong><small>{item.status === 'done' ? `Pronta em ${when(item.completedAt)}` : `Enviada em ${when(item.createdAt)}`}{gallery.length ? ' · com imagem' : ''}</small></span>
        <ChevronDown size={20} />
      </button>
      {expanded && <div className="request-body">
        {text && <p>{text}</p>}
        {replenishPhoto && <button type="button" className="request-photo" onClick={() => setPhoto({ title: item.title, images: gallery })}><img src={replenishPhoto} alt={`Modelo de reposição de ${item.title}`} loading="lazy" decoding="async" /><small>Modelo de reposição — toque para ampliar</small></button>}
        {item.imageData && <button type="button" className="request-photo" onClick={() => setPhoto({ title: item.title, images: [item.imageData, replenishPhoto].filter(Boolean) })}><img src={item.imageData} alt={`Imagem de ${item.title}`} /></button>}
        <div className="request-actions">
          {canEdit && item.status === 'pending' && <button type="button" className="primary-button request-ready" disabled={busy === item.id} onClick={() => void mark(item, 'done')}><CheckCircle2 size={18} /> Pronto</button>}
          {canEdit && item.status === 'done' && <button type="button" className="outline-button" disabled={busy === item.id} onClick={() => void mark(item, 'pending')}><RotateCcw size={16} /> Voltar para A fazer</button>}
          {isAdmin && <button type="button" className="danger-button" disabled={busy === item.id} onClick={() => remove(item)}><Trash2 size={16} /> Excluir</button>}
        </div>
      </div>}
    </article>;
  };

  return <section className="request-page">
    <header className="request-head"><h1>A fazer</h1><p>Toque em um pedido para abrir. Os mais antigos aparecem primeiro.</p></header>
    {(error || message) && <div className="production-alert" role="alert">{error || message}</div>}
    {loading ? <div className="empty-state">Carregando...</div>
      : !error && !pending.length ? <div className="request-empty"><Inbox size={30} /><strong>Nenhuma amostra para fazer</strong><span>Escolha um modelo abaixo.</span></div>
      : <div className="request-list">{pending.map(card)}</div>}
    {done.length > 0 && <div className="request-history">
      <button type="button" className="outline-button" aria-expanded={showDone} onClick={() => setShowDone(value => !value)}><CheckCircle2 size={16} /> {showDone ? 'Esconder prontas' : `Ver prontas (${done.length})`}</button>
      {showDone && <div className="request-list">{done.map(card)}</div>}
    </div>}
    {photo && active && <PhotoLightbox images={photo.images} title={photo.title} detail="Pedido de amostra" onClose={() => setPhoto(null)} />}
  </section>;
}
