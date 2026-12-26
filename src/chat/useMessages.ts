import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useMe } from '../auth/AuthProvider';
import { useChat } from './ChatProvider';
import { useToast } from '../components/Toast';
import { PAGE_SIZE } from '../lib/config';
import { errorMessage } from '../lib/errors';
import { safeFileName } from '../lib/format';
import type { LocalMessage, Message } from '../lib/types';
import { loadReactions } from './reactions';
import { forgetMedia, keepMedia } from '../lib/storage';

/** Merge rows by id (incoming wins) and keep confirmed messages in time order, unsent ones last. */
function merge(existing: LocalMessage[], incoming: Message[]): LocalMessage[] {
  if (incoming.length === 0) return existing;
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  const all = [...byId.values()];
  const confirmed = all.filter((m) => !m.pending).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const unsent = existing.filter((m) => m.pending && byId.get(m.id)?.pending);
  return [...confirmed, ...unsent];
}

export type SendInput = { body: string; file?: File | null; replyTo?: string | null };

export function useMessages(conversationId: string) {
  const { id: me } = useMe();
  const { subscribe } = useChat();
  const toast = useToast();

  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Messages that are replied to but not loaded (older than the loaded page).
  const [replyTargets, setReplyTargets] = useState<Record<string, Message>>({});
  const requested = useRef(new Set<string>());

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const fetchPage = useCallback(async (before?: string) => {
    let q = supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (before) q = q.lt('created_at', before);
    const { data, error } = await q;
    if (error) throw error;
    void loadReactions((data as Message[]).map((m) => m.id));
    return (data as Message[]).reverse();
  }, [conversationId]);

  // Initial page whenever the chat changes.
  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setReplyTargets({});
    requested.current.clear();
    setLoading(true);
    setError(null);
    fetchPage()
      .then((rows) => {
        if (cancelled) return;
        setMessages((prev) => merge(prev, rows));
        setHasMore(rows.length === PAGE_SIZE);
      })
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [fetchPage]);

  // Live updates.
  useEffect(() => subscribe((e) => {
    if (e.type === 'resync') {
      fetchPage().then((rows) => setMessages((prev) => merge(prev, rows))).catch(() => {});
      return;
    }
    if (e.message.conversation_id !== conversationId) return;
    setMessages((prev) => merge(prev, [e.message]));
  }), [subscribe, fetchPage, conversationId]);

  // Fetch reply targets that are not on screen.
  useEffect(() => {
    const loaded = new Set(messages.map((m) => m.id));
    const missing = [...new Set(messages.map((m) => m.reply_to_id).filter((id): id is string => !!id))]
      .filter((id) => !loaded.has(id) && !requested.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requested.current.add(id));
    supabase.from('messages').select('*').in('id', missing).then(({ data }) => {
      if (data) setReplyTargets((prev) => ({ ...prev, ...Object.fromEntries((data as Message[]).map((m) => [m.id, m])) }));
    });
  }, [messages]);

  const loadOlder = useCallback(async () => {
    const oldest = messagesRef.current.find((m) => !m.pending);
    if (!oldest || loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    try {
      const rows = await fetchPage(oldest.created_at);
      setMessages((prev) => merge(prev, rows));
      setHasMore(rows.length === PAGE_SIZE);
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setLoadingOlder(false);
    }
  }, [fetchPage, hasMore, loadingOlder, toast]);

  const deliver = useCallback(async (local: LocalMessage) => {
    try {
      let attachment_path: string | null = null;
      if (local.localFile) {
        const path = `${conversationId}/${local.id}/${safeFileName(local.localFile.name)}`;
        const { error } = await supabase.storage.from('attachments').upload(path, local.localFile, {
          contentType: local.localFile.type || 'application/octet-stream',
        });
        // "already exists" means an earlier attempt uploaded it before failing.
        if (error && !/exists/i.test(error.message)) throw error;
        attachment_path = path;
        void keepMedia(path, local.localFile); // our own copy stays on this device
      }
      const { data, error } = await supabase
        .from('messages')
        .insert({
          id: local.id,
          conversation_id: conversationId,
          body: local.body,
          reply_to_id: local.reply_to_id,
          attachment_path,
          attachment_name: local.attachment_name,
          attachment_type: local.attachment_type,
          attachment_size: local.attachment_size,
        })
        .select()
        .single();
      if (error) {
        if (error.code !== '23505') throw error; // 23505: it was saved on an earlier try
        const { data: saved } = await supabase.from('messages').select('*').eq('id', local.id).single();
        if (saved) setMessages((prev) => merge(prev, [saved as Message]));
        return;
      }
      setMessages((prev) => merge(prev, [data as Message]));
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === local.id ? { ...m, pending: 'failed' } : m)));
      toast(errorMessage(e));
    }
  }, [conversationId, toast]);

  const send = useCallback(({ body, file, replyTo }: SendInput) => {
    const text = body.trim() ? body.replace(/^\n+|\s+$/g, '') : null;
    if (!text && !file) return;
    const local: LocalMessage = {
      id: crypto.randomUUID(),
      conversation_id: conversationId,
      sender_id: me,
      body: text,
      reply_to_id: replyTo ?? null,
      attachment_path: null,
      attachment_name: file?.name ?? null,
      attachment_type: file ? file.type || 'application/octet-stream' : null,
      attachment_size: file?.size ?? null,
      created_at: new Date().toISOString(),
      edited_at: null,
      deleted_at: null,
      pending: 'sending',
      localFile: file ?? undefined,
    };
    setMessages((prev) => [...prev, local]);
    void deliver(local);
  }, [conversationId, me, deliver]);

  const retry = useCallback((id: string) => {
    const local = messagesRef.current.find((m) => m.id === id && m.pending === 'failed');
    if (!local) return;
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, pending: 'sending' } : m)));
    void deliver(local);
  }, [deliver]);

  const discard = useCallback((id: string) => {
    setMessages((prev) => prev.filter((m) => !(m.id === id && m.pending)));
  }, []);

  const edit = useCallback(async (id: string, body: string) => {
    const before = messagesRef.current.find((m) => m.id === id);
    if (!before || before.body === body.trim()) return;
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, body: body.trim() || null, edited_at: new Date().toISOString() } : m)));
    const { error } = await supabase.rpc('edit_message', { message_id: id, new_body: body });
    if (error) {
      setMessages((prev) => prev.map((m) => (m.id === id ? before : m)));
      toast(errorMessage(error));
    }
  }, [toast]);

  const remove = useCallback(async (id: string) => {
    const before = messagesRef.current.find((m) => m.id === id);
    if (!before) return;
    setMessages((prev) => prev.map((m) => (m.id === id
      ? { ...m, deleted_at: new Date().toISOString(), body: null, attachment_path: null, attachment_name: null, attachment_type: null, attachment_size: null }
      : m)));
    const { data: path, error } = await supabase.rpc('delete_message', { message_id: id });
    if (error) {
      setMessages((prev) => prev.map((m) => (m.id === id ? before : m)));
      toast(errorMessage(error));
      return;
    }
    if (path) {
      await supabase.storage.from('attachments').remove([path as string]);
      void forgetMedia(path as string);
    }
  }, [toast]);

  const findMessage = useCallback(
    (id: string) => messagesRef.current.find((m) => m.id === id) ?? replyTargets[id] ?? null,
    [replyTargets],
  );

  return { messages, loading, loadingOlder, hasMore, error, loadOlder, send, retry, discard, edit, remove, findMessage };
}
