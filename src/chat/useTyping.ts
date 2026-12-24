import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { useMe } from '../auth/AuthProvider';

const SHOW_FOR_MS = 4000;
const SEND_EVERY_MS = 2500;

/** "X is typing…" over the private conv:<id> channel. */
export function useTyping(conversationId: string) {
  const { id: me } = useMe();
  const [typing, setTyping] = useState<Record<string, number>>({}); // user id -> hide at
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lastSent = useRef(0);

  useEffect(() => {
    const channel = supabase
      .channel(`conv:${conversationId}`, { config: { private: true } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const uid = (payload as { user_id: string }).user_id;
        if (uid !== me) setTyping((t) => ({ ...t, [uid]: Date.now() + SHOW_FOR_MS }));
      })
      .on('broadcast', { event: 'stop_typing' }, ({ payload }) => {
        const uid = (payload as { user_id: string }).user_id;
        setTyping((t) => {
          if (!(uid in t)) return t;
          const next = { ...t };
          delete next[uid];
          return next;
        });
      })
      .subscribe();
    channelRef.current = channel;

    const timer = setInterval(() => {
      setTyping((t) => {
        const now = Date.now();
        const keep = Object.entries(t).filter(([, until]) => until > now);
        return keep.length === Object.keys(t).length ? t : Object.fromEntries(keep);
      });
    }, 1000);

    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
      channelRef.current = null;
      lastSent.current = 0;
      setTyping({});
    };
  }, [conversationId, me]);

  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastSent.current < SEND_EVERY_MS) return;
    lastSent.current = now;
    channelRef.current?.send({ type: 'broadcast', event: 'typing', payload: { user_id: me } });
  }, [me]);

  const stopTyping = useCallback(() => {
    if (lastSent.current === 0) return;
    lastSent.current = 0;
    channelRef.current?.send({ type: 'broadcast', event: 'stop_typing', payload: { user_id: me } });
  }, [me]);

  return { typingIds: Object.keys(typing), notifyTyping, stopTyping };
}
