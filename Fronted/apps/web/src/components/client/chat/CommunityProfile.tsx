'use client';

import { confirmAction } from '@/components/AppDialogs';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BellOff, LogOut, Tag, Trash2, Users } from 'lucide-react';
import { getSupabase } from '@beeapp/api-client';
import { CommunityItem, loadCommunityCategoryLabels, CommunityMember } from '@/lib/client/communities';
import { useAuth } from '@/lib/auth/AuthProvider';
import { contactColor, contactInitials } from '@/lib/client/contacts';
import type { GroupMember } from '@/lib/client/chats';
import MemberListSection from './MemberListSection';
import AddMemberModal from './modals/AddMemberModal';

interface CommunityProfileProps {
  community: CommunityItem;
  onBack: () => void;
  onCommunityRemoved: () => void;
  onDetailsSaved: (details: Pick<CommunityItem, 'name' | 'description' | 'category'>) => void;
}

export default function CommunityProfile({ community, onBack, onCommunityRemoved, onDetailsSaved }: CommunityProfileProps) {
  const isAdmin = community.isAdmin;
  const userId = useAuth().profile?.id;

  const [name, setName] = useState(community.name);
  const [description, setDescription] = useState(community.description);
  const [categoryLabels, setCategoryLabels] = useState<string[]>([]);
  const [category, setCategory] = useState(community.category);
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsFeedback, setDetailsFeedback] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    void loadCommunityCategoryLabels().then((labels) => {
      setCategoryLabels(labels);
    });
  }, []);
  const [members, setMembers] = useState<CommunityMember[]>(community.members || []);
  const [muted, setMuted] = useState<boolean | null>(null);
  const [savingAction, setSavingAction] = useState(false);
  const [actionError, setActionError] = useState('');
  const [addMemberVisible, setAddMemberVisible] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<Array<{ id: string; userId: string; name: string }>>([]);
  const [inviteError, setInviteError] = useState('');
  const [cancellingInvite, setCancellingInvite] = useState<string | null>(null);

  const loadMemberships = useCallback(async () => {
    const supabase = getSupabase();
    const { data: rows, error } = await supabase.from('conversation_members')
      .select('id, user_id, role, status, muted')
      .eq('conversation_id', community.id)
      .in('status', ['active', 'invited']);
    if (error) throw new Error(error.message);
    setMuted(rows.find((row) => row.user_id === userId && row.status === 'active')?.muted ?? null);
    const { data: profiles } = rows.length
      ? await supabase.from('profiles').select('id, first_name, last_name').in('id', rows.map((row) => row.user_id))
      : { data: [] };
    const names = new Map(profiles?.map((profile) => [
      profile.id, [profile.first_name, profile.last_name].filter(Boolean).join(' '),
    ]));
    setPendingInvites((previous) => rows.filter((row) => row.status === 'invited').map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: names.get(row.user_id) || previous.find((invite) => invite.id === row.id)?.name || 'Usuario Buddy',
    })));
    setMembers((previous) => rows.filter((row) => row.status === 'active').map((row) => {
      const isCurrentUser = row.user_id === userId;
      const name = names.get(row.user_id) || previous.find((member) => member.id === row.user_id)?.name || 'Miembro';
      return {
        id: row.user_id, name, initials: contactInitials(name), color: contactColor(row.user_id),
        role: row.role === 'owner' || row.role === 'admin' ? 'admin' : 'member',
        isCurrentUser,
      };
    }));
  }, [community.id, userId]);

  useEffect(() => {
    void loadMemberships().catch(() => setInviteError('No fue posible cargar las invitaciones.'));
  }, [loadMemberships]);

  const openInvitations = async () => {
    setInviteError('');
    try {
      await loadMemberships();
      setAddMemberVisible(true);
    } catch {
      setInviteError('No fue posible cargar las invitaciones. Intenta de nuevo.');
    }
  };

  const sendInvitations = async (selected: GroupMember[]) => {
    const table = () => getSupabase().from('conversation_members');
    const { data: existing, error: readError } = await table().select('user_id, status')
      .eq('conversation_id', community.id).in('user_id', selected.map((member) => member.id));
    if (readError) throw new Error(readError.message);
    const statusByUser = new Map(existing.map((row) => [row.user_id, row.status]));
    const returning = selected.filter((member) => statusByUser.get(member.id) === 'left');
    const newInvites = selected.filter((member) => !statusByUser.has(member.id));

    try {
      if (returning.length) {
        const { error } = await table().update({ status: 'invited', role: 'member' })
          .eq('conversation_id', community.id).eq('status', 'left').in('user_id', returning.map((member) => member.id));
        if (error) throw new Error(error.message);
      }
      if (newInvites.length) {
        const { error } = await table().upsert(newInvites.map((member) => ({
          conversation_id: community.id, user_id: member.id, role: 'member', status: 'invited',
        })), { onConflict: 'conversation_id,user_id', ignoreDuplicates: true });
        if (error) throw new Error(error.message);
      }
    } finally {
      await loadMemberships();
    }
    setAddMemberVisible(false);
  };

  const cancelInvitation = async (id: string) => {
    setCancellingInvite(id);
    setInviteError('');
    try {
      const { data, error } = await getSupabase().from('conversation_members').delete()
        .eq('id', id).eq('conversation_id', community.id).eq('status', 'invited')
        .select('id').maybeSingle();
      if (error) throw new Error(error.message);
      if (data) setPendingInvites((previous) => previous.filter((invite) => invite.id !== id));
      await loadMemberships();
    } catch {
      setInviteError('No fue posible actualizar las invitaciones. Intenta de nuevo.');
    } finally {
      setCancellingInvite(null);
    }
  };

  const handleMute = async () => {
    if (!userId || muted === null || savingAction) return;
    setSavingAction(true);
    setActionError('');
    try {
      const { data, error } = await getSupabase().from('conversation_members')
        .update({ muted: !muted })
        .eq('conversation_id', community.id).eq('user_id', userId).eq('status', 'active')
        .select('muted').maybeSingle();
      if (error || !data) throw new Error('No fue posible guardar la preferencia de notificaciones.');
      setMuted(data.muted);
    } catch {
      setActionError('No fue posible guardar la preferencia de notificaciones.');
    } finally {
      setSavingAction(false);
    }
  };

  const removeCommunity = async (action: 'leave' | 'delete') => {
    if (!userId || savingAction || (action === 'delete' && !isAdmin)) return;
    setSavingAction(true);
    setActionError('');
    try {
      const confirmed = await confirmAction(action === 'leave'
        ? '¿Seguro que quieres salir de esta comunidad?'
        : 'Esta acción eliminará la comunidad para todos sus miembros. ¿Deseas continuar?');
      if (!confirmed) return;

      const supabase = getSupabase();
      const { data, error } = action === 'leave'
        ? await supabase.from('conversation_members').delete()
          .eq('conversation_id', community.id).eq('user_id', userId).eq('status', 'active')
          .select('id').maybeSingle()
        : await supabase.from('conversations').delete()
          .eq('id', community.id).eq('kind', 'community')
          .select('id').maybeSingle();
      if (error || !data) {
        setActionError(action === 'leave' ? 'No fue posible salir de la comunidad.' : 'No fue posible eliminar la comunidad.');
        return;
      }
      onCommunityRemoved();
    } catch {
      setActionError(action === 'leave' ? 'No fue posible salir de la comunidad.' : 'No fue posible eliminar la comunidad.');
    } finally {
      setSavingAction(false);
    }
  };

  const hasDetailsChanges = name.trim() !== community.name
    || description.trim() !== community.description
    || category !== community.category;

  const handleSaveDetails = async () => {
    if (!isAdmin || !userId || !name.trim() || !hasDetailsChanges || savingDetails || savingAction) return;
    setSavingDetails(true);
    setDetailsFeedback(null);
    try {
      const { data, error } = await getSupabase().from('conversations')
        .update({ name: name.trim(), description: description.trim(), category })
        .eq('id', community.id).eq('kind', 'community').eq('owner_id', userId)
        .select('name, description, category').maybeSingle();
      if (error || !data) throw new Error('No se pudo guardar.');
      const details = { name: data.name ?? '', description: data.description ?? '', category: data.category ?? '' };
      setName(details.name);
      setDescription(details.description);
      setCategory(details.category);
      onDetailsSaved(details);
      setDetailsFeedback({ text: 'Cambios guardados.', error: false });
    } catch {
      setDetailsFeedback({ text: 'No fue posible guardar los cambios. Intenta de nuevo.', error: true });
    } finally {
      setSavingDetails(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F8F6FB]">
      <div className="flex items-center gap-2 border-b border-neutral-100 bg-white px-4 py-3">
        <button
          type="button"
          aria-label="Volver a la comunidad"
          onClick={onBack}
          className="p-1.5 rounded-full text-neutral-600 hover:bg-neutral-100"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="ml-1 min-w-0 flex-1 text-sm font-semibold text-neutral-900">Perfil de la comunidad</h1>
        {isAdmin && (
          <button
            type="button"
            disabled={!userId || !hasDetailsChanges || !name.trim() || savingDetails || savingAction}
            onClick={() => void handleSaveDetails()}
            className="shrink-0 rounded-xl bg-brand-primary px-3 py-2 text-xs font-semibold text-white enabled:hover:bg-brand-dark disabled:bg-neutral-100 disabled:text-neutral-500"
          >
            {savingDetails ? 'Guardando…' : 'Guardar cambios'}
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 sm:px-6">
          <section className="flex items-start gap-4 rounded-2xl border border-[#E4D8F2] bg-gradient-to-br from-[#EFE6FC] to-white p-4 sm:gap-5 sm:p-6">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-brand-primary ring-2 ring-white sm:h-20 sm:w-20 sm:text-3xl"
              style={{ backgroundColor: community.color }}
            >
              {community.initials}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              {isAdmin ? (
                <input
                  type="text"
                  aria-label="Nombre de la comunidad"
                  value={name}
                  disabled={savingDetails}
                  onChange={(e) => { setName(e.target.value); setDetailsFeedback(null); }}
                  placeholder="Nombre de la comunidad"
                  className="w-full rounded-lg border border-white/80 bg-white/70 px-2.5 py-1.5 text-base font-bold text-neutral-900 outline-none focus:border-brand-primary sm:text-xl"
                />
              ) : (
                <h2 className="break-words text-xl font-bold text-neutral-900">{name}</h2>
              )}

              {isAdmin ? (
                <textarea
                  aria-label="Descripción de la comunidad"
                  value={description}
                  disabled={savingDetails}
                  onChange={(e) => { setDescription(e.target.value); setDetailsFeedback(null); }}
                  placeholder="¿De qué trata la comunidad?"
                  rows={2}
                  className="block w-full resize-y rounded-lg border border-white/80 bg-white/70 px-2.5 py-1.5 text-sm text-neutral-700 outline-none focus:border-brand-primary"
                />
              ) : (
                description ? <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-700">{description}</p> : null
              )}

              <p className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-brand-primary">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {members.length} {members.length === 1 ? 'miembro' : 'miembros'}
              </p>
            </div>
          </section>
          {detailsFeedback && (
            <p role={detailsFeedback.error ? 'alert' : 'status'} className={detailsFeedback.error ? 'text-sm text-red-700' : 'text-sm text-emerald-700'}>
              {detailsFeedback.text}
            </p>
          )}

          <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
            <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-neutral-900">
                <Tag className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                Categoría
              </h3>
              <div className="flex flex-wrap gap-2">
                {categoryLabels.map((option) => {
                  const isActive = category === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        setCategory(option);
                        setDetailsFeedback(null);
                      }}
                      disabled={!isAdmin || savingDetails}
                      aria-pressed={isActive}
                      className={`px-3.5 py-2 rounded-xl text-xs font-normal transition-colors ${
                        isActive
                          ? 'bg-brand-primary text-white font-semibold'
                          : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                      }`}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="rounded-2xl border border-neutral-200 bg-white px-4 py-2">
              <MemberListSection
                members={members}
                canManage={isAdmin}
                onAdd={() => void openInvitations()}
                onRemove={(memberId) => {
                  setMembers((list) => list.filter((m) => m.id !== memberId));
                  void getSupabase()
                    .from('conversation_members')
                    .delete()
                    .eq('conversation_id', community.id)
                    .eq('user_id', memberId);
                }}
              />
              {isAdmin && pendingInvites.length > 0 && (
                <div className="border-t border-neutral-100 py-3">
                  <h3 className="text-sm font-semibold text-neutral-900">Invitaciones pendientes</h3>
                  <ul className="mt-2 divide-y divide-neutral-100">
                    {pendingInvites.map((invite) => (
                      <li key={invite.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="min-w-0 break-words text-sm text-neutral-700">{invite.name}</span>
                        <button type="button" disabled={cancellingInvite !== null}
                          onClick={() => void cancelInvitation(invite.id)}
                          className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                          {cancellingInvite === invite.id ? 'Cancelando…' : 'Cancelar invitación'}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {inviteError && <p role="alert" className="py-2 text-sm text-red-700">{inviteError}</p>}
            </section>
          </div>

          <div className="divide-y divide-neutral-100 rounded-2xl border border-neutral-200 bg-white px-4">
            <div className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <BellOff className="w-5 h-5 text-neutral-500" />
                <span className="text-xs font-semibold text-neutral-800">Silenciar notificaciones</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Silenciar notificaciones"
                aria-checked={muted === true}
                disabled={savingAction || muted === null}
                onClick={() => void handleMute()}
                className={`w-9 h-5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                  muted ? 'bg-brand-primary' : 'bg-neutral-300'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform ${
                    muted ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            <div className="flex flex-wrap gap-2 py-3">
              <button
                type="button"
                disabled={savingAction || muted === null}
                onClick={() => void removeCommunity('leave')}
                className="flex items-center justify-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50"
              >
                <LogOut className="w-4 h-4" />
                <span>Salir de la comunidad</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() => void removeCommunity('delete')}
                  className="flex items-center justify-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Eliminar comunidad</span>
                </button>
              )}
            </div>
            {actionError && <p role="alert" className="py-3 text-sm text-red-700">{actionError}</p>}
          </div>
        </div>
      </div>

      <AddMemberModal
        visible={addMemberVisible}
        registeredOnly
        memberIds={[...members.map((m) => m.id), ...pendingInvites.map((invite) => invite.userId)]}
        onAdd={sendInvitations}
        onClose={() => setAddMemberVisible(false)}
      />
    </div>
  );
}
