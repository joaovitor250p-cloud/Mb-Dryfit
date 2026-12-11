import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, updateDoc, deleteDoc, type Firestore } from 'firebase/firestore';
import { CheckCircle2, ChevronDown, ImagePlus, Inbox, RotateCcw, Send, Trash2, X } from 'lucide-react';
import PhotoLightbox from './PhotoLightbox';
import { optimizePhoto } from './lib/photos';
import { PageActiveContext } from './lib/pageMemory';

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
/** OCs que já têm pedido esperando, para não adicionar duas vezes. */
export const requestedOcs = (items: SampleRequest[]) => items.filter(item => item.status === 'pending').map(item => item.title.match(OC_PREFIX)?.[1] || '').filter(Boolean);

export function AddSampleDialog({ db, user, sample, onClose }: { db: Firestore; user: User; sample: PickedSample; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const add = async () => {
    setBusy(true); setMessage('');
    try {
      const description = [`REF ${sample.reference || 'sem código'}`, note.trim()].filter(Boolean).join('\n');
      const photo = sample.imageData?.startsWith('data:image/') ? sample.imageData : '';
      await create(db, user, `OC ${sample.oc} · ${sample.name}`.slice(0, 120), description, photo);
      onClose();
    } catch (reason) { setMessage(failure(reason)); setBusy(false); }
  };
  return createPortal(<div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal request-dialog" role="dialog" aria-modal="true" aria-labelledby="add-sample-title">
      <h2 id="add-sample-title">Adicionar para fazer</h2>
      <p><strong>{sample.name}</strong> · OC {sample.oc} · REF {sample.reference || 'sem código'}</p>
      {sample.imageData && <img src={sample.imageData} alt={`Foto de ${sample.name}`} />}
      <label>Observação <small>opcional</small>
        <textarea rows={3} maxLength={1800} value={note} onChange={event => setNote(event.target.value)} placeholder="Cor, tamanho, o que mudar..." />
      </label>
      {message && <div className="production-alert" role="alert">{message}</div>}
      <div className="request-actions">
        <button type="button" className="primary-button request-ready" disabled={busy} onClick={() => void add()}><Send size={17} /> {busy ? 'Aguarde...' : 'Adicionar'}</button>
        <button type="button" className="outline-button" onClick={onClose}>Cancelar</button>
      </div>
    </section>
  </div>, document.body);
}

type SendProps = { db: Firestore; user: User; onSent: () => void };

export function SendSampleRequest({ db, user, onSent }: SendProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [imageData, setImageData] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const choose = async (file?: File) => {
    if (!file) return;
    setBusy(true); setMessage('');
    try { setImageData(await optimizePhoto(file, IMAGE_LIMIT, 1100)); }
    catch (reason: any) { setMessage(reason?.message || 'Não foi possível abrir essa foto.'); }
    finally { setBusy(false); }
  };

  const send = async () => {
    if (!description.trim() && !imageData) { setMessage('Escreva o modelo ou anexe uma imagem.'); return; }
    setBusy(true); setMessage('');
    try {
      await create(db, user, title.trim() || description.trim().split('\n')[0].slice(0, 60) || 'Modelo por imagem', description.trim(), imageData);
      setTitle(''); setDescription(''); setImageData(''); onSent();
    } catch (reason) { setMessage(failure(reason)); }
    finally { setBusy(false); }
  };

  return <section className="request-page">
    <header className="request-head"><h1>Enviar modelo para amostra</h1><p>Descreva por escrito, anexe uma imagem ou faça os dois.</p></header>
    <form className="request-form" onSubmit={event => { event.preventDefault(); void send(); }}>
      <label>Nome do modelo <small>opcional</small>
        <input value={title} maxLength={120} onChange={event => setTitle(event.target.value)} placeholder="Ex.: Regata com recorte lateral" />
      </label>
      <label>Descrição
        <textarea value={description} maxLength={2000} rows={5} onChange={event => setDescription(event.target.value)} placeholder="Tecido, cores, tamanho, detalhes de costura..." />
      </label>
      <div className="request-image">
        {imageData
          ? <div className="request-preview"><img src={imageData} alt="Imagem anexada" /><button type="button" className="outline-button" onClick={() => setImageData('')}><X size={15} /> Tirar imagem</button></div>
          : <label className="request-drop"><ImagePlus size={26} /><strong>Anexar imagem</strong><span>Galeria ou câmera</span>
              <input type="file" accept="image/*" onChange={event => { void choose(event.target.files?.[0]); event.target.value = ''; }} />
            </label>}
      </div>
      {message && <div className="production-alert" role="alert">{message}</div>}
      <button className="primary-button request-submit" disabled={busy}><Send size={17} /> {busy ? 'Aguarde...' : 'Enviar para amostra'}</button>
    </form>
  </section>;
}

type ListProps = { db: Firestore; user: User; items: SampleRequest[]; loading: boolean; error: string; canEdit: boolean; isAdmin: boolean };

export function SampleRequestQueue({ db, user, items, loading, error, canEdit, isAdmin }: ListProps) {
  const active = useContext(PageActiveContext);
  const [open, setOpen] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [photo, setPhoto] = useState<SampleRequest | null>(null);

  const pending = items.filter(item => item.status === 'pending').sort((a, b) => millis(a.createdAt) - millis(b.createdAt));
  const done = items.filter(item => item.status === 'done').sort((a, b) => millis(b.completedAt) - millis(a.completedAt));

  const run = async (id: string, action: () => Promise<unknown>) => {
    setBusy(id); setMessage('');
    try { await action(); } catch (reason) { setMessage(failure(reason)); }
    finally { setBusy(''); }
  };
  const mark = (item: SampleRequest, status: SampleRequest['status']) => run(item.id, () => updateDoc(doc(db, COLLECTION, item.id), {
    status, completedAt: status === 'done' ? serverTimestamp() : null, completedBy: status === 'done' ? user.uid : null,
    updatedAt: serverTimestamp(), updatedBy: user.uid,
  }));
  const remove = (item: SampleRequest) => {
    if (window.confirm(`Excluir o pedido "${item.title}"? Não dá para desfazer.`)) void run(item.id, () => deleteDoc(doc(db, COLLECTION, item.id)));
  };

  const card = (item: SampleRequest) => {
    const expanded = open === item.id;
    return <article key={item.id} className={`request-card${expanded ? ' open' : ''}${item.status === 'done' ? ' done' : ''}`}>
      <button type="button" className="request-summary" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : item.id)}>
        {item.imageData ? <img src={item.imageData} alt="" /> : <span className="request-noimage">Aa</span>}
        <span><strong>{item.title}</strong><small>{item.status === 'done' ? `Pronta em ${when(item.completedAt)}` : `Enviada em ${when(item.createdAt)}`}{item.imageData ? ' · com imagem' : ''}</small></span>
        <ChevronDown size={20} />
      </button>
      {expanded && <div className="request-body">
        {item.description && <p>{item.description}</p>}
        {item.imageData && <button type="button" className="request-photo" onClick={() => setPhoto(item)}><img src={item.imageData} alt={`Imagem de ${item.title}`} /></button>}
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
      : !error && !pending.length ? <div className="request-empty"><Inbox size={30} /><strong>Nenhuma amostra para fazer</strong><span>Escolha um modelo abaixo ou use Enviar modelo.</span></div>
      : <div className="request-list">{pending.map(card)}</div>}
    {done.length > 0 && <div className="request-history">
      <button type="button" className="outline-button" aria-expanded={showDone} onClick={() => setShowDone(value => !value)}><CheckCircle2 size={16} /> {showDone ? 'Esconder prontas' : `Ver prontas (${done.length})`}</button>
      {showDone && <div className="request-list">{done.map(card)}</div>}
    </div>}
    {photo && active && <PhotoLightbox src={photo.imageData} title={photo.title} detail="Pedido de amostra" onClose={() => setPhoto(null)} />}
  </section>;
}
