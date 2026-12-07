import { useCallback, useId, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getLatestAssistantMessage, getSupabase } from '@beeapp/api-client';
import { getValidAuthSession } from '../services/authSession';

type AssistantPreview = Awaited<ReturnType<typeof getLatestAssistantMessage>>;

export function useAssistantInboxPreview(enabled: boolean): AssistantPreview {
  const channelId = useId();
  const [preview, setPreview] = useState<AssistantPreview>(null);

  useFocusEffect(useCallback(() => {
    if (!enabled) return;

    let active = true;
    let pending = false;
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const supabase = getSupabase();
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let refreshOnForeground: (() => void) | undefined;

    const start = async () => {
      const session = await getValidAuthSession();
      if (!active || !session) return;
      const userId = session.user.id;

      const refresh = async () => {
        pending = true;
        if (refreshing) return;
        refreshing = true;
        try {
          while (active && pending) {
            pending = false;
            try {
              const next = await getLatestAssistantMessage(userId);
              if (active) setPreview(next);
            } catch {
              // Keep the current preview while reconnecting.
            }
          }
        } finally {
          refreshing = false;
        }
      };

      const schedule = () => {
        if (!active || timer !== undefined) return;
        timer = setTimeout(() => {
          timer = undefined;
          void refresh();
        }, 150);
      };

      refreshOnForeground = schedule;
      channel = supabase.channel(`assistant-inbox:${userId}:${channelId}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'assistant_messages',
          filter: `user_id=eq.${userId}`,
        }, schedule)
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') schedule();
        });
      void refresh();
    };

    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshOnForeground?.();
    });
    void start().catch(() => undefined);

    return () => {
      active = false;
      foreground.remove();
      clearTimeout(timer);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [channelId, enabled]));

  return enabled ? preview : null;
}
