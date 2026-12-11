import type { User } from 'firebase/auth';
import { collection, doc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';

/**
 * Registro de atividades (Histórico de alterações).
 * Cada entrada diz quem fez (e-mail), o quê, em qual item e o que mudou.
 * O registro é feito DEPOIS da ação e nunca a impede: se falhar, a ação continua valendo.
 */
export type Activity = {
  /** Código curto da ação, ex.: ficha_enviada. */
  action: string;
  /** Item afetado, ex.: "OC 756". */
  label: string;
  /** Frase pronta, em português, para ler no histórico. */
  summary: string;
  before?: unknown;
  after?: unknown;
};

const plain = (value: unknown) => {
  try { return JSON.parse(JSON.stringify(value ?? null)); } catch { return null; }
};

export async function logActivity(db: Firestore, user: User, activity: Activity): Promise<void> {
  try {
    await setDoc(doc(collection(db, 'audit_log')), {
      actorUid: user.uid,
      actorEmail: user.email || '',
      action: activity.action,
      modelName: activity.label.slice(0, 240),
      summary: activity.summary.slice(0, 900),
      before: plain(activity.before),
      after: plain(activity.after),
      at: serverTimestamp(),
    });
  } catch { /* o histórico não pode travar o trabalho */ }
}

/** "Quantidade: 429 → 500; Valor por peça: 7,00 → 7,50" */
export function describeChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  names: Record<string, string>,
): { text: string; before: Record<string, string>; after: Record<string, string> } {
  const from: Record<string, string> = {};
  const to: Record<string, string> = {};
  const parts: string[] = [];
  for (const key of Object.keys(names)) {
    const a = String(before[key] ?? '').trim();
    const b = String(after[key] ?? '').trim();
    if (a === b) continue;
    from[names[key]] = a;
    to[names[key]] = b;
    parts.push(`${names[key]}: ${a || 'vazio'} → ${b || 'vazio'}`);
  }
  return { text: parts.join('; '), before: from, after: to };
}
