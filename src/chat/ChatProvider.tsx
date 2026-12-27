import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { supabase } from '../lib/supabase';
import { useMe } from '../auth/AuthProvider';
import { APP_NAME } from '../lib/config';
import { pushWanted, syncPush } from '../lib/push';
import { isNative } from '../lib/platform';
import { registerNativePush } from '../lib/nativePush';
import { conversationName, displayName, messagePreview } from '../lib/format';
import type { Conversation, Game, Member, Message } from '../lib/types';
import { putGame, refreshGames } from '../games/store';
import { keepRecentMedia } from '../lib/storage';
import { clearStatuses, loadStatuses, scheduleStatuses } from './status';
import { tr, useLang } from '../lib/i18n';
import { errorMessage } from '../lib/errors';
import { setReactions, type Reaction } from './reactions';

export type MessageEvent =
  | { type: 'new' | 'updated'; message: Message }
  /** The live connection dropped and came back: refetch what may have been missed. */
  | { type: 'resync' };

/** What this account gets notified about, on all its devices. */
export type NotificationPrefs = { messages: boolean; reactions: boolean; games: boolean; preview: boolean };
const ALL_ON: NotificationPrefs = { messages: true, reactions: true, games: true, preview: true };

type Listener = (e: MessageEvent) => void;

type ChatContextValue = {
  conversations: Conversation[];
  loading: boolean;
  online: Set<string>;
  totalUnread: number;
  setActiveId: (id: string | null) => void;
  refresh: () => Promise<void>;
  /** Listen for live message events (used by the open chat). */
  subscribe: (l: Listener) => () => void;
  markRead: (conversationId: string) => void;
  /** People I have blocked. */
  blocked: Set<string>;
  setBlocked: (userId: string, block: boolean) => Promise<string | null>;
  /** Chats whose notifications I turned off. */
  muted: Set<string>;
  setMuted: (conversationId: string, mute: boolean) => Promise<string | null>;
  prefs: NotificationPrefs;
  setPrefs: (change: Partial<NotificationPrefs>) => Promise<string | null>;
};

const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}

const CONVERSATION_SELECT = `
  id, is_group, title, created_by, created_at, last_message_at,
  members:conversation_members (
    conversation_id, user_id, role, joined_at, last_read_at,
    profile:profiles (*)
  )
`;

type ConversationRow = Omit<Conversation, 'unread' | 'lastMessage'>;
type SummaryRow = { conversation_id: string; unread_count: number; last_message: Message | null };

function sortConversations(list: Conversation[]) {
  const key = (c: Conversation) => c.last_message_at ?? c.created_at;
  return [...list].sort((a, b) => key(b).localeCompare(key(a)));
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { id: me, profile } = useMe();
  const lang = useLang();
  const hidden = profile?.hide_last_seen;
  // useNavigate() changes identity on every navigation; keep it in a ref so
  // the realtime subscriptions below are not torn down when the route changes.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState<Set<string>>(new Set());
  const [blocked, setBlockedSet] = useState<Set<string>>(new Set());

  // Refs so realtime handlers (registered once) always see current values.
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const activeIdRef = useRef<string | null>(null);
  const listeners = useRef(new Set<Listener>());
  const lastMarked = useRef(new Map<string, number>());
  const pendingMark = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const emit = useCallback((e: MessageEvent) => {
    listeners.current.forEach((l) => l(e));
  }, []);

  const subscribe = useCallback((l: Listener) => {
    listeners.current.add(l);
    return () => { listeners.current.delete(l); };
  }, []);

  const setActiveId = useCallback((id: string | null) => {
    activeIdRef.current = id;
  }, []);

  // ---------------------------------------------------------------- loading

  const refresh = useCallback(async () => {
    const [convRes, sumRes] = await Promise.all([
      supabase.from('conversations').select(CONVERSATION_SELECT),
      supabase.rpc('conversation_summaries'),
    ]);
    if (convRes.error || sumRes.error) {
      console.error(convRes.error ?? sumRes.error);
      setLoading(false);
      return;
    }
    const summaries = new Map((sumRes.data as SummaryRow[]).map((s) => [s.conversation_id, s]));
    const list = (convRes.data as unknown as ConversationRow[]).map((c) => {
      const s = summaries.get(c.id);
      return {
        ...c,
        unread: activeIdRef.current === c.id ? 0 : (s?.unread_count ?? 0),
        lastMessage: s?.last_message ?? null,
      };
    });
    setConversations(sortConversations(list));
    setLoading(false);
  }, []);

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleRefresh = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(refresh, 250);
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Keep a device copy of recent files before the server deletes them (30 days).
  useEffect(() => {
    const t = setTimeout(() => { keepRecentMedia().catch(() => {}); }, 8000);
    return () => clearTimeout(t);
  }, [me]);

  // Notifications come from the server, which needs to know the language.
  const savedLang = profile?.lang;
  useEffect(() => {
    if (savedLang === undefined || savedLang === lang) return;
    supabase.from('profiles').update({ lang }).eq('id', me).then(({ error }) => { if (error) console.error(error); });
  }, [me, lang, savedLang]);

  useEffect(() => () => clearStatuses(), [me]);

  // ---------------------------------------------------------------- blocking

  useEffect(() => {
    supabase.from('blocks').select('blocked_id').then(({ data }) => {
      if (data) setBlockedSet(new Set(data.map((r) => r.blocked_id as string)));
    });
  }, [me]);

  /** Returns an error message, or null when it worked. */
  const setBlocked = useCallback(async (userId: string, block: boolean) => {
    const { error } = await supabase.rpc(block ? 'block_user' : 'unblock_user', { target: userId });
    if (error) return error.message;
    scheduleStatuses(me);
    setBlockedSet((prev) => {
      const next = new Set(prev);
      if (block) next.add(userId); else next.delete(userId);
      return next;
    });
    return null;
  }, [me]);

  // ---------------------------------------------------------------- notification choices

  const [muted, setMutedSet] = useState<Set<string>>(new Set());
  const [prefs, setPrefsState] = useState<NotificationPrefs>(ALL_ON);
  const quiet = useRef({ muted, prefs });
  quiet.current = { muted, prefs };

  useEffect(() => {
    supabase.from('muted_chats').select('conversation_id').then(({ data }) => {
      if (data) setMutedSet(new Set(data.map((r) => r.conversation_id as string)));
    });
    supabase.from('notification_prefs').select('messages, reactions, games, preview').maybeSingle().then(({ data }) => {
      if (data) setPrefsState(data as NotificationPrefs);
    });
  }, [me]);

  /** Both return an error message, or null when it worked. */
  const setMuted = useCallback(async (conversationId: string, mute: boolean) => {
    const { error } = mute
      ? await supabase.from('muted_chats').upsert({ user_id: me, conversation_id: conversationId }, { ignoreDuplicates: true })
      : await supabase.from('muted_chats').delete().eq('conversation_id', conversationId);
    if (error) return errorMessage(error);
    setMutedSet((prev) => {
      const next = new Set(prev);
      if (mute) next.add(conversationId); else next.delete(conversationId);
      return next;
    });
    return null;
  }, [me]);

  const setPrefs = useCallback(async (change: Partial<NotificationPrefs>) => {
    const before = quiet.current.prefs;
    const next = { ...before, ...change };
    setPrefsState(next);
    const { error } = await supabase.from('notification_prefs').upsert({ user_id: me, ...next });
    if (error) setPrefsState(before);
    return error ? errorMessage(error) : null;
  }, [me]);

  // ---------------------------------------------------------------- read state

  const markRead = useCallback((conversationId: string) => {
    setConversations((prev) =>
      prev.some((c) => c.id === conversationId && c.unread > 0)
        ? prev.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c))
        : prev);
    // At most once a second per chat, but never drop the last call: a message
    // that arrives inside the window still gets marked when the window ends.
    // (The server ignores the call when nothing is new.)
    const send = () => {
      lastMarked.current.set(conversationId, Date.now());
      supabase.rpc('mark_read', { conv: conversationId }).then(({ error }) => {
        if (error) console.error(error);
      });
    };
    if (pendingMark.current.has(conversationId)) return;
    const wait = 1000 - (Date.now() - (lastMarked.current.get(conversationId) ?? 0));
    if (wait <= 0) return send();
    pendingMark.current.set(conversationId, setTimeout(() => {
      pendingMark.current.delete(conversationId);
      send();
    }, wait));
  }, []);

  // ---------------------------------------------------------------- notifications

  const notify = useCallback((m: Message) => {
    if (document.visibilityState === 'visible') return;
    if (localStorage.getItem('notify') !== 'on') return;
    if (pushWanted()) return; // the service worker shows it instead
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const { muted, prefs } = quiet.current;
    if (muted.has(m.conversation_id) || !(m.game_id ? prefs.games : prefs.messages)) return;
    const c = conversationsRef.current.find((x) => x.id === m.conversation_id);
    if (!c) return;
    const sender = displayName(c.members.find((x) => x.user_id === m.sender_id)?.profile);
    const title = c.is_group ? `${sender} · ${conversationName(c, me)}` : sender;
    const n = new Notification(title, { body: prefs.preview || m.game_id ? messagePreview(m) : tr('New message'), tag: m.conversation_id, icon: '/favicon.svg' });
    n.onclick = () => {
      window.focus();
      navigateRef.current(`/c/${m.conversation_id}`);
      n.close();
    };
  }, [me]);

  // Push: refresh this device's subscription, and open chats tapped in a notification.
  useEffect(() => {
    syncPush();
    // In the app, notifications are on unless turned off in Settings.
    if (isNative && localStorage.getItem('push') !== 'off') {
      registerNativePush((url) => navigateRef.current(url)).then((ok) => { if (ok) localStorage.setItem('push', 'on'); });
    }
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: globalThis.MessageEvent) => {
      const url = e.data?.type === 'open' ? e.data.url : null;
      if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) navigateRef.current(url);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [me]);

  // ---------------------------------------------------------------- live feed

  useEffect(() => {
    const onMessage = (m: Message, kind: 'new' | 'updated') => {
      emit({ type: kind, message: m });
      if (!conversationsRef.current.some((c) => c.id === m.conversation_id)) {
        scheduleRefresh(); // a chat we have not loaded yet
        return;
      }
      const viewing = activeIdRef.current === m.conversation_id && document.visibilityState === 'visible';
      setConversations((prev) => {
        const next = prev.map((c) => {
          if (c.id !== m.conversation_id) return c;
          if (kind === 'updated') {
            return c.lastMessage?.id === m.id ? { ...c, lastMessage: m } : c;
          }
          return {
            ...c,
            lastMessage: m,
            last_message_at: m.created_at,
            unread: m.sender_id !== me && !viewing ? Math.min(c.unread + 1, 100) : c.unread,
          };
        });
        return kind === 'new' ? sortConversations(next) : next;
      });
      if (kind === 'new' && m.sender_id !== me) notify(m);
    };

    const onRead = (p: { conversation_id: string; user_id: string; last_read_at: string }) => {
      setConversations((prev) =>
        prev.map((c) => {
          if (c.id !== p.conversation_id) return c;
          const members: Member[] = c.members.map((x) =>
            x.user_id === p.user_id ? { ...x, last_read_at: p.last_read_at } : x);
          // Read on another device: clear the badge here too.
          return { ...c, members, unread: p.user_id === me ? 0 : c.unread };
        }));
    };

    let joinedBefore = false;
    let closing = false;
    const channel = supabase
      .channel(`user:${me}`, { config: { private: true } })
      .on('broadcast', { event: 'message_new' }, ({ payload }) => onMessage(payload as Message, 'new'))
      .on('broadcast', { event: 'message_updated' }, ({ payload }) => onMessage(payload as Message, 'updated'))
      .on('broadcast', { event: 'read' }, ({ payload }) => onRead(payload as Parameters<typeof onRead>[0]))
      .on('broadcast', { event: 'conversation_changed' }, () => scheduleRefresh())
      .on('broadcast', { event: 'status_changed' }, () => scheduleStatuses(me))
      .on('broadcast', { event: 'game_updated' }, ({ payload }) => putGame(payload as Game))
      .on('broadcast', { event: 'reaction_changed' }, ({ payload }) => {
        const p = payload as { message_id: string; reactions: Reaction[] };
        setReactions(p.message_id, p.reactions);
      })
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED') {
          if (!closing) console.warn(`[realtime] user feed: ${status}`, err?.message ?? '');
          return;
        }
        if (import.meta.env.DEV) console.info('[realtime] user feed: SUBSCRIBED');
        // Catch up on anything sent before (or while) we were joining.
        refresh();
        void loadStatuses(me);
        if (joinedBefore) { emit({ type: 'resync' }); refreshGames(); }
        joinedBefore = true;
      });

    return () => {
      closing = true;
      supabase.removeChannel(channel);
    };
  }, [me, emit, notify, refresh, scheduleRefresh]);

  // ---------------------------------------------------------------- presence

  useEffect(() => {
    if (hidden === undefined) return; // profile not loaded yet
    const channel = supabase.channel('online', { config: { private: true, presence: { key: me } } });
    channel
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(channel.presenceState()))))
      .subscribe((status) => {
        // "Hide when I'm online": listen, but don't announce ourselves.
        if (status === 'SUBSCRIBED' && !hidden) channel.track({ since: new Date().toISOString() });
      });

    // "Last seen" for when we are offline.
    const beat = () => { supabase.rpc('heartbeat').then(() => {}); };
    beat();
    const timer = setInterval(beat, 60_000);
    const onVisibility = () => { if (document.visibilityState === 'hidden') beat(); };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      supabase.removeChannel(channel);
    };
  }, [me, hidden]);

  // ---------------------------------------------------------------- tab title

  const totalUnread = useMemo(() => conversations.reduce((n, c) => n + c.unread, 0), [conversations]);

  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread > 99 ? '99+' : totalUnread}) ${APP_NAME}` : APP_NAME;
  }, [totalUnread]);

  const value = useMemo<ChatContextValue>(() => ({
    conversations, loading, online, totalUnread, setActiveId, refresh, subscribe, markRead, blocked, setBlocked,
    muted, setMuted, prefs, setPrefs,
  }), [conversations, loading, online, totalUnread, setActiveId, refresh, subscribe, markRead, blocked, setBlocked, muted, setMuted, prefs, setPrefs]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
