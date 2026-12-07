import { getSupabase } from './supabase';

export type ContactCallRecord = {
  id: string;
  started_by: string;
  kind: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  connected_at?: string | null;
};

type SharedMessage = {
  id: string;
  created_at: string;
  fileId: string;
  name?: string;
};

async function currentUserId() {
  const { data, error } = await getSupabase().auth.getUser();
  if (error || !data.user) throw new Error('Inicia sesión para continuar.');
  return data.user.id;
}

export async function loadContactPreferences(ownerContactId: string | null, peerId: string | null) {
  const ownerId = await currentUserId();
  const db = getSupabase();
  const saved = db.from('contacts').select('id, display_name, phone, email')
    .eq('owner_id', ownerId).eq('kind', 'contact');
  const block = db.from('contacts').select('id').eq('owner_id', ownerId).eq('kind', 'block');
  const [contact, blocked] = await Promise.all([
    ownerContactId ? saved.eq('id', ownerContactId).maybeSingle()
      : peerId ? saved.eq('linked_user_id', peerId).maybeSingle() : null,
    peerId ? block.eq('linked_user_id', peerId).maybeSingle() : null,
  ]);
  if (contact?.error || blocked?.error) throw new Error('No fue posible cargar las opciones del contacto.');
  return { ownerId, contact: contact?.data ?? null, blocked: Boolean(blocked?.data) };
}

export async function setContactBlocked(peerId: string, blocked: boolean) {
  const db = getSupabase();
  const ownerId = await currentUserId();
  const result = blocked
    ? await db.from('contacts').insert({ owner_id: ownerId, linked_user_id: peerId, kind: 'block' })
    : await db.from('contacts').delete().eq('owner_id', ownerId).eq('linked_user_id', peerId).eq('kind', 'block');
  if (result.error && !(blocked && result.error.code === '23505')) throw new Error(result.error.message);
}

export async function removeSavedContact(contactId: string) {
  const { data, error } = await getSupabase().from('contacts').delete()
    .eq('id', contactId).eq('owner_id', await currentUserId()).eq('kind', 'contact')
    .select('id').maybeSingle();
  if (error || !data) throw new Error(error?.message || 'El contacto ya no está en tu agenda.');
}

export async function loadDirectContactConversations(ownerId: string, peerId: string) {
  const { data, error } = await getSupabase().from('conversations')
    .select('id, mine:conversation_members!inner(muted), peer:conversation_members!inner(user_id)')
    .eq('kind', 'direct').is('business_id', null)
    .eq('mine.user_id', ownerId).eq('mine.status', 'active')
    .is('mine.business_id', null)
    .eq('peer.user_id', peerId).eq('peer.status', 'active').is('peer.business_id', null)
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: String(row.id), muted: Boolean(row.mine?.[0]?.muted) }));
}

export async function loadContactCallHistory(conversationIds: string[]) {
  const rows: ContactCallRecord[] = [];
  if (!conversationIds.length) return rows;
  const db = getSupabase();
  const loadPage = (offset: number, columns: string) => db.from('calls')
      .select(columns)
      .in('conversation_id', conversationIds)
      .order('started_at', { ascending: false }).order('id').range(offset, offset + 199);
  const baseColumns = 'id, started_by, kind, status, started_at, ended_at';
  let columns = baseColumns + ', connected_at';
  for (let offset = 0; ; offset += 200) {
    let { data, error } = await loadPage(offset, columns);
    if (offset === 0 && error?.code === '42703') {
      columns = baseColumns;
      ({ data, error } = await loadPage(offset, columns));
    }
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []) as unknown as ContactCallRecord[]);
    if ((data?.length ?? 0) < 200) return rows;
  }
}

export async function loadContactSharedMessages(conversationIds: string[]) {
  const rows: SharedMessage[] = [];
  if (!conversationIds.length) return rows;
  const db = getSupabase();
  for (let offset = 0; ; offset += 200) {
    const { data, error } = await db.from('messages').select('id, created_at, attachments')
      .in('conversation_id', conversationIds).is('deleted_at', null).not('attachments', 'eq', '[]')
      .order('created_at', { ascending: false }).order('id').range(offset, offset + 199);
    if (error) throw new Error(error.message);
    for (const message of data ?? []) {
      const fileId = Array.isArray(message.attachments) ? message.attachments[0]?.file_id : null;
      if (typeof fileId === 'string' && fileId) {
        rows.push({ id: message.id, created_at: message.created_at, fileId });
      }
    }
    if ((data?.length ?? 0) < 200) break;
  }
  const fileIds = [...new Set(rows.map(({ fileId }) => fileId))];
  const names = new Map<string, string>();
  for (let offset = 0; offset < fileIds.length; offset += 100) {
    const { data } = await db.from('files').select('id, name').in('id', fileIds.slice(offset, offset + 100));
    for (const file of data ?? []) names.set(file.id, file.name);
  }
  return rows.map((row) => ({ ...row, name: names.get(row.fileId) }));
}

export async function loadContactActivity(ownerContactId: string | null, peerId: string | null) {
  const preferences = await loadContactPreferences(ownerContactId, peerId);
  const conversations = peerId ? await loadDirectContactConversations(preferences.ownerId, peerId) : [];
  const ids = conversations.map(({ id }) => id);
  const [calls, sharedMessages] = await Promise.all([
    loadContactCallHistory(ids),
    loadContactSharedMessages(ids),
  ]);
  return { ...preferences, conversations, calls, sharedMessages };
}

export function contactTalkTime(calls: ContactCallRecord[]) {
  let seconds = 0;
  let missing = 0;
  for (const call of calls) {
    if (call.status !== 'ended') continue;
    const duration = call.ended_at && call.connected_at
      ? (Date.parse(call.ended_at) - Date.parse(call.connected_at)) / 1000
      : NaN;
    if (Number.isFinite(duration) && duration >= 0) seconds += Math.floor(duration);
    else missing += 1;
  }
  const formatted = `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return missing ? (seconds > 0 ? `${formatted} (parcial)` : 'Sin duración registrada') : formatted;
}
