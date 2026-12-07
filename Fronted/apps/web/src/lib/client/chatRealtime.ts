'use client';

import { getSupabase } from '@beeapp/api-client';
import { ASSISTANT_CHAT_ID } from './chats';

export function subscribeChatSync(
  userId: string,
  onChange: (conversationId?: string, inboxOnly?: boolean) => void,
): () => void {
  const supabase = getSupabase();
  let active = true;
  const channel = supabase.channel(`chat:user:${userId}`, { config: { private: true } })
    .on('broadcast', { event: 'chat.sync' }, ({ payload }) => {
      if (!active || typeof payload?.type !== 'string') return;
      const conversationId = typeof payload.conversation_id === 'string' ? payload.conversation_id : undefined;
      onChange(conversationId, !conversationId);
    })
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'assistant_messages', filter: `user_id=eq.${userId}`,
    }, () => {
      if (active) onChange(ASSISTANT_CHAT_ID);
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: row }) => {
      if (active && typeof row.conversation_id === 'string') onChange(row.conversation_id);
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, ({ new: row }) => {
      if (active && typeof row.conversation_id === 'string') onChange(row.conversation_id);
    })
    .on('postgres_changes', {
      event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${userId}`,
    }, ({ new: row }) => {
      if (active && typeof row.conversation_id === 'string') onChange(row.conversation_id, true);
    })
    .on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${userId}`,
    }, ({ new: row }) => {
      if (active && typeof row.conversation_id === 'string') onChange(row.conversation_id, true);
    });

  void supabase.auth.getSession().then(async ({ data, error }) => {
    if (!active || error || data.session?.user.id !== userId) return;
    await supabase.realtime.setAuth();
    if (active) channel.subscribe((status) => {
      if (active && status === 'SUBSCRIBED') onChange();
    });
  }).catch(() => undefined);

  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}

export type RealtimeMessageRow = {
  id: string;
  sender_id?: string | null;
  sender_business_id?: string | null;
  sender_identity_id?: string | null;
  body: string | null;
  content?: string | null;
  kind?: string | null;
  message_type?: string | null;
  status?: string | null;
  ai_generated?: boolean | null;
  reference_type?: string | null;
  reference_id?: string | null;
  metadata?: Record<string, unknown> | null;
  created_at: string;
};

export function subscribeConversationMessages(
  conversationId: string,
  onMessage: (row: RealtimeMessageRow, eventType: 'INSERT' | 'UPDATE') => void,
): () => void {
  const channel = getSupabase()
    .channel(`web-messages:${conversationId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        const row = payload.new as RealtimeMessageRow;
        if (row?.id) onMessage(row, 'INSERT');
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'messages',
        filter: `conversation_id=eq.${conversationId}`,
      },
      (payload) => {
        const row = payload.new as RealtimeMessageRow;
        if (row?.id) onMessage(row, 'UPDATE');
      },
    )
    .subscribe();

  return () => {
    void getSupabase().removeChannel(channel);
  };
}
