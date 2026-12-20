import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCheck,
  Clock,
  Download,
  Dumbbell,
  Edit3,
  FileText,
  Forward,
  History,
  ListTodo,
  Lock,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pin,
  PinOff,
  Reply,
  Search,
  Send,
  Smile,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, buildUploadUrl, uploadFile } from '../lib/api';
import { enqueueOfflineOp, isOfflineNetworkError, makeClientTxId } from '../lib/offlineSync';
import type {
  ChatAiActionSummary,
  ChatMessage,
  ChatReplyRef,
  DashboardLayoutId,
  ModulePermissions,
  UserRole,
} from '../types/erp';

interface ChatPanelProps {
  open: boolean;
  docked?: boolean;
  dashboardLayout?: DashboardLayoutId;
  chatStyle?: 'clasico' | 'moderno' | 'burbujas' | 'compacto';
  companyId: string;
  currentUser: string;
  currentRole: UserRole;
  users: Array<{ nombre: string; correo: string; role: UserRole; modulos?: ModulePermissions }>;
  onlineUsers: string[];
  chatSidebar: ChatMessage[];
  noLeidos: Record<string, number>;
  activeChat: string | null;
  chatFontSize: number;
  incomingMessages: ChatMessage[];
  incomingTyping?: { emisor: string; destino: string; typing: boolean; ts: number } | null;
  incomingReadReceipt?: { conversacion: string; lector: string; ts: number } | null;
  onToggleDock?: () => void;
  onSendTyping?: (destino: string, typing: boolean) => void;
  gymOnlyMode?: boolean;
  onClose: () => void;
  onSelectChat: (conv: string | null) => void;
  onClearUnread: (conv: string) => void;
  notify: (title: string, msg: string) => void;
}

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

const EMOJIS = [
  '😀', '😂', '😊', '😍', '🥰', '😎', '🤔', '😭',
  '👍', '👎', '👏', '🙏', '🔥', '❤️', '💯', '✅',
  '⚠️', '📌', '⏰', '💡', '👋', '🎉', '🚀', '✨',
  '📦', '🛒', '💳', '🧾', '🍽️', '☕', '🏋️', '💪',
  '🇲🇽', '🌮', '🎄', '🎆', '💀', '🌼', '🎊', '🌹',
];

function getInitials(name: string): string {
  return name.slice(0, 2).toUpperCase();
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function isImageMime(mime?: string, name?: string): boolean {
  if (mime && mime.startsWith('image/')) return true;
  if (!name) return false;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  open,
  docked = false,
  dashboardLayout = 'clasico',
  chatStyle = 'moderno',
  companyId,
  currentUser,
  currentRole,
  users,
  onlineUsers,
  chatSidebar,
  noLeidos,
  activeChat,
  chatFontSize,
  incomingMessages,
  incomingTyping,
  incomingReadReceipt,
  onToggleDock,
  onSendTyping,
  gymOnlyMode = false,
  onClose,
  onSelectChat,
  onClearUnread,
  notify,
}) => {
  const [search, setSearch] = useState('');
  const [convSearchOpen, setConvSearchOpen] = useState(false);
  const [convSearchQuery, setConvSearchQuery] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [totalMsgs, setTotalMsgs] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loadingHist, setLoadingHist] = useState(false);
  const [draft, setDraft] = useState('');
  const [showEmojis, setShowEmojis] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);

  // Rich WhatsApp/Messenger state
  const [replyTarget, setReplyTarget] = useState<ChatReplyRef | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [menuOpenMsgId, setMenuOpenMsgId] = useState<string | null>(null);
  const [reactOpenMsgId, setReactOpenMsgId] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [highlightMsgId, setHighlightMsgId] = useState<string | null>(null);
  const [typingUser, setTypingUser] = useState<string | null>(null);

  const [aiAuto, setAiAuto] = useState<boolean>(() => {
    try {
      return localStorage.getItem('cistek_chat_ai_auto') !== '0';
    } catch {
      return true;
    }
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);
  const remoteTypingTimerRef = useRef<number | null>(null);
  const recordTimerRef = useRef<number | null>(null);

  const toggleAiAuto = () => {
    setAiAuto((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cistek_chat_ai_auto', next ? '1' : '0');
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const isGymOnlyChat = useMemo(() => {
    if (gymOnlyMode) return true;
    if (!activeChat || activeChat === 'GENERAL') return false;
    const peer = users.find((u) => u.nombre.toLowerCase() === activeChat.toLowerCase());
    return Boolean(peer?.modulos?.gimnasio_cliente);
  }, [gymOnlyMode, activeChat, users]);

  const loadHistory = async (conv: string, newOffset: number, appendOlder: boolean) => {
    setLoadingHist(true);
    try {
      const res = await apiRequest<{
        conversacion: string;
        mensajes: ChatMessage[];
        offset: number;
        total: number;
      }>(`/api/chat/history?conversacion=${encodeURIComponent(conv)}&offset=${newOffset}`);
      setTotalMsgs(res.total);
      setOffset(newOffset);
      if (appendOlder) {
        setMessages((prev) => [...res.mensajes, ...prev]);
      } else {
        setMessages(res.mensajes);
        setTimeout(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }, 50);
      }
      await apiRequest('/api/chat/read', {
        method: 'POST',
        body: JSON.stringify({ conversacion: conv }),
      });
      onClearUnread(conv);
    } catch {
      // Keep UI responsive
    } finally {
      setLoadingHist(false);
    }
  };

  useEffect(() => {
    if (open && activeChat) {
      setReplyTarget(null);
      setEditingMsgId(null);
      setMenuOpenMsgId(null);
      setReactOpenMsgId(null);
      setConvSearchOpen(false);
      setConvSearchQuery('');
      setTypingUser(null);
      void loadHistory(activeChat, 0, false);
    }
  }, [open, activeChat]);

  useEffect(() => {
    if (!open || !activeChat || incomingMessages.length === 0) return;
    const last = incomingMessages[incomingMessages.length - 1];
    const convo =
      last.destino === 'GENERAL'
        ? 'GENERAL'
        : last.emisor === currentUser
        ? last.destino
        : last.emisor;
    if (convo === activeChat) {
      let wasNew = false;
      setMessages((prev) => {
        const idx = prev.findIndex(
          (m) => m.id === last.id || (last.clientTxId && m.clientTxId === last.clientTxId)
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = last;
          return next;
        }
        wasNew = true;
        return [...prev, last];
      });
      if (wasNew) {
        setTotalMsgs((t) => t + 1);
        setTimeout(() => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }, 30);
      }
      if (last.emisor !== currentUser && wasNew) {
        apiRequest('/api/chat/read', {
          method: 'POST',
          body: JSON.stringify({ conversacion: activeChat }),
        }).catch(() => {});
        onClearUnread(activeChat);
      }
    }
  }, [incomingMessages]);

  // Handle remote typing indicator
  useEffect(() => {
    if (!open || !activeChat || !incomingTyping) return;
    const matchesConv =
      activeChat === 'GENERAL'
        ? incomingTyping.destino === 'GENERAL'
        : incomingTyping.emisor === activeChat && incomingTyping.destino === currentUser;
    if (!matchesConv) return;
    if (remoteTypingTimerRef.current) window.clearTimeout(remoteTypingTimerRef.current);
    if (incomingTyping.typing) {
      setTypingUser(incomingTyping.emisor);
      remoteTypingTimerRef.current = window.setTimeout(() => setTypingUser(null), 4000);
    } else {
      setTypingUser(null);
    }
  }, [incomingTyping, open, activeChat, currentUser]);

  // Handle live read receipt
  useEffect(() => {
    if (!open || !activeChat || !incomingReadReceipt) return;
    if (incomingReadReceipt.conversacion !== activeChat) return;
    if (incomingReadReceipt.lector === currentUser) return;
    setMessages((prev) =>
      prev.map((m) => (m.emisor === currentUser && !m.leido ? { ...m, leido: true } : m))
    );
  }, [incomingReadReceipt, open, activeChat, currentUser]);

  // Recording timer
  useEffect(() => {
    if (isRecording) {
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } else if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    };
  }, [isRecording]);

  if (!open) return null;

  const pinnedMessage = messages.find((m) => m.pinned && !m.deletedForAll) || null;
  const filteredMessages = convSearchQuery.trim()
    ? messages.filter((m) =>
        m.mensaje.toLowerCase().includes(convSearchQuery.trim().toLowerCase()) ||
        (m.fileName || '').toLowerCase().includes(convSearchQuery.trim().toLowerCase())
      )
    : messages;

  const mentionMatch = draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
  const mentionCandidates =
    mentionQuery !== null
      ? users
          .filter(
            (u) =>
              u.nombre !== currentUser &&
              (u.nombre.toLowerCase().includes(mentionQuery) ||
                u.correo.toLowerCase().includes(mentionQuery))
          )
          .slice(0, 6)
      : [];

  const insertMention = (name: string) => {
    setDraft((prev) => prev.replace(/(@[^\s@]*)$/, `@${name} `));
    inputRef.current?.focus();
  };

  const emitTyping = (isTyping: boolean) => {
    if (!activeChat || !onSendTyping) return;
    onSendTyping(activeChat, isTyping);
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeChat || editingMsgId) return;
    emitTyping(val.trim().length > 0);
    if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
    typingStopTimerRef.current = window.setTimeout(() => emitTyping(false), 2000);
  };

  const jumpToMessage = (id: string) => {
    const el = document.getElementById(`chat-msg-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setHighlightMsgId(id);
      window.setTimeout(() => setHighlightMsgId((curr) => (curr === id ? null : curr)), 1800);
    }
  };

  const sendMessage = async () => {
    if (!draft.trim() || !activeChat) return;
    const text = draft.trim();
    const target = activeChat;
    emitTyping(false);

    // Inline Edit mode
    if (editingMsgId) {
      const id = editingMsgId;
      setEditingMsgId(null);
      setDraft('');
      try {
        const updated = await apiRequest<ChatMessage>(`/api/chat/message/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({ mensaje: text }),
        });
        setMessages((prev) => prev.map((m) => (m.id === id ? updated : m)));
      } catch (err) {
        notify('Error al editar', (err as Error).message);
      }
      return;
    }

    const clientTxId = makeClientTxId('chat');
    const replyPayload = replyTarget || undefined;
    setDraft('');
    setShowEmojis(false);
    setReplyTarget(null);

    const queueOffline = () => {
      const nowD = new Date();
      enqueueOfflineOp({
        clientTxId,
        companyId,
        kind: 'chat',
        endpoint: '/api/chat/send',
        method: 'POST',
        payload: {
          destino: target,
          mensaje: text,
          tipo: 'text',
          replyTo: replyPayload,
          enableAi: aiAuto,
        },
        summary: `Chat a ${target}: ${text.slice(0, 60)}`,
        total: 0,
        registradoPor: currentUser,
        createdAtIso: nowD.toISOString(),
      });
      const optimistic: ChatMessage = {
        id: clientTxId,
        clientTxId,
        ts: Math.floor(nowD.getTime() / 1000),
        emisor: currentUser,
        destino: target,
        mensaje: text,
        tipo: 'text',
        replyTo: replyPayload,
        hora: nowD.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
        fecha: nowD.toISOString().slice(0, 10),
        leido: false,
        oculto_para: [],
        pending: true,
      };
      setMessages((prev) => [...prev, optimistic]);
      setTimeout(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }, 30);
      notify('Mensaje en Cola', 'Se enviará automáticamente cuando el servidor vuelva a estar disponible.');
    };

    if (!navigator.onLine) {
      queueOffline();
      return;
    }

    try {
      await apiRequest('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({
          destino: target,
          mensaje: text,
          tipo: 'text',
          replyTo: replyPayload,
          clientTxId,
          enableAi: aiAuto,
        }),
      });
    } catch (err) {
      if (isOfflineNetworkError(err)) {
        queueOffline();
      } else {
        notify('Error al enviar', (err as Error).message);
      }
    }
  };

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeChat) return;
    setUploadingFile(true);
    try {
      const uploaded = await uploadFile(file);
      const isImg = isImageMime(file.type, file.name);
      await apiRequest('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({
          destino: activeChat,
          mensaje: isImg ? 'Imagen' : file.name,
          tipo: isImg ? 'image' : 'file',
          fileUrl: uploaded.filename,
          fileName: file.name,
          fileMime: file.type,
          replyTo: replyTarget || undefined,
        }),
      });
      setReplyTarget(null);
    } catch (err) {
      notify('Error al adjuntar', (err as Error).message);
    } finally {
      setUploadingFile(false);
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    setReactOpenMsgId(null);
    try {
      const updated = await apiRequest<ChatMessage>('/api/chat/react', {
        method: 'POST',
        body: JSON.stringify({ messageId, emoji }),
      });
      setMessages((prev) => prev.map((m) => (m.id === messageId ? updated : m)));
    } catch (err) {
      notify('Reacción', (err as Error).message);
    }
  };

  const togglePinMessage = async (messageId: string) => {
    setMenuOpenMsgId(null);
    try {
      const updated = await apiRequest<ChatMessage>(`/api/chat/pin/${encodeURIComponent(messageId)}`, {
        method: 'POST',
      });
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id === messageId) return updated;
          if (updated.pinned && m.pinned) return { ...m, pinned: false };
          return m;
        })
      );
      notify('Mensaje Fijado', updated.pinned ? 'Mensaje fijado en la conversación.' : 'Mensaje desfijado.');
    } catch (err) {
      notify('Fijar Mensaje', (err as Error).message);
    }
  };

  const handleForwardTo = async (dest: string) => {
    if (!forwardMsg) return;
    const src = forwardMsg;
    setForwardMsg(null);
    try {
      await apiRequest('/api/chat/send', {
        method: 'POST',
        body: JSON.stringify({
          destino: dest,
          mensaje: src.mensaje,
          tipo: src.tipo,
          audioUrl: src.audioUrl,
          fileUrl: src.fileUrl,
          fileName: src.fileName,
          fileMime: src.fileMime,
          forwarded: true,
        }),
      });
      notify('Mensaje Reenviado', `Reenviado a ${dest === 'GENERAL' ? 'Chat General' : dest}.`);
    } catch (err) {
      notify('Error al reenviar', (err as Error).message);
    }
  };

  const deleteMessage = async (id: string, scope: 'me' | 'all') => {
    setMenuOpenMsgId(null);
    try {
      const res = await apiRequest<{ ok: boolean; message?: ChatMessage }>(
        `/api/chat/message/${encodeURIComponent(id)}?scope=${scope}`,
        { method: 'DELETE' }
      );
      if (scope === 'me') {
        setMessages((prev) => prev.filter((m) => m.id !== id));
      } else if (res.message) {
        setMessages((prev) => prev.map((m) => (m.id === id ? res.message! : m)));
      }
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const analyzeMessage = async (msgId: string) => {
    if (analyzingId) return;
    setAnalyzingId(msgId);
    try {
      const res = await apiRequest<{
        ok: boolean;
        actions: ChatAiActionSummary[];
        message: ChatMessage;
      }>('/api/chat/analyze-message', {
        method: 'POST',
        body: JSON.stringify({ messageId: msgId }),
      });
      if (res.message) {
        setMessages((prev) => prev.map((m) => (m.id === msgId ? res.message : m)));
      }
      if (!res.actions || res.actions.length === 0) {
        notify(
          'Planificador IA',
          isGymOnlyChat
            ? 'No se detectaron rutinas ni horarios de entrenamiento en este mensaje.'
            : 'No se detectaron tareas, post-its ni eventos en este mensaje.'
        );
      }
    } catch (err) {
      notify('Planificador IA', (err as Error).message);
    } finally {
      setAnalyzingId(null);
    }
  };

  const renderAiActionRow = (act: ChatAiActionSummary) => {
    const Icon =
      act.kind === 'task'
        ? ListTodo
        : act.kind === 'postit'
        ? StickyNote
        : act.kind === 'gym_routine'
        ? Dumbbell
        : CalendarClock;
    const label =
      act.kind === 'task'
        ? 'Tarea'
        : act.kind === 'postit'
        ? 'Post-it'
        : act.kind === 'gym_routine'
        ? 'Rutina'
        : act.kind === 'gym_schedule'
        ? 'Horario rutina'
        : 'Calendario';
    const otherNames = act.targetUsers.filter(
      (u) => u.toLowerCase() !== currentUser.toLowerCase()
    );
    const privacyText = act.privateOnly
      ? otherNames.length > 0
        ? `Privado: tú y ${otherNames.join(', ')}`
        : act.createdBy.toLowerCase() !== currentUser.toLowerCase()
        ? `Privado: tú y ${act.createdBy}`
        : 'Privado: solo tú'
      : 'Equipo general';
    return (
      <div
        key={act.id}
        className="flex items-start gap-2 rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-100"
      >
        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold leading-snug">
            {label}: {act.title}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
            <span>Para: {act.targetUsers.join(', ')}</span>
            {act.when && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{act.when}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-0.5">
              {act.privateOnly && <Lock className="h-2.5 w-2.5" />}
              {privacyText}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const toggleRecording = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        try {
          const uploaded = await uploadFile(file);
          if (activeChat) {
            await apiRequest('/api/chat/send', {
              method: 'POST',
              body: JSON.stringify({
                destino: activeChat,
                mensaje: 'Nota de voz',
                tipo: 'audio',
                audioUrl: uploaded.filename,
                replyTo: replyTarget || undefined,
              }),
            });
            setReplyTarget(null);
          }
        } catch (err) {
          notify('Error de audio', (err as Error).message);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      notify('Micrófono', 'Verifica los permisos de micrófono en tu dispositivo.');
    }
  };

  const clearCurrentChat = async () => {
    if (!activeChat) return;
    if (activeChat === 'GENERAL') {
      if (currentRole !== 'admin' && currentRole !== 'creador') {
        notify('Permisos', 'Solo los administradores pueden vaciar el Chat General.');
        return;
      }
      await apiRequest('/api/chat/clear-general', { method: 'POST' });
    } else {
      await apiRequest('/api/chat/clear-private', {
        method: 'POST',
        body: JSON.stringify({ otro_usuario: activeChat }),
      });
    }
    setMessages([]);
  };

  const otherUsers = users.filter((u) => u.nombre !== currentUser);
  const convList = [
    { id: 'GENERAL', name: 'Chat General', correo: 'Todos los miembros' },
    ...otherUsers.map((u) => ({ id: u.nombre, name: u.nombre, correo: u.correo })),
  ].filter(
    (c) =>
      !search.trim() ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.correo && c.correo.toLowerCase().includes(search.toLowerCase()))
  );

  const getLastSnippet = (id: string) => {
    const found = [...chatSidebar].reverse().find((m) => {
      const c = m.destino === 'GENERAL' ? 'GENERAL' : m.emisor === currentUser ? m.destino : m.emisor;
      return c === id;
    });
    if (!found) return 'Sin mensajes aún';
    const prefix = found.emisor === currentUser ? 'Tú: ' : '';
    if (found.deletedForAll) return `${prefix}Se eliminó este mensaje`;
    if (found.tipo === 'audio') return `${prefix}🎤 Nota de voz`;
    if (found.tipo === 'image') return `${prefix}🖼️ Imagen`;
    if (found.tipo === 'file') return `${prefix}📎 ${found.fileName || 'Archivo'}`;
    return prefix + found.mensaje;
  };

  const asideClassName = docked
    ? `cistek-chat-panel relative z-20 flex flex-col overflow-hidden border-slate-200 dark:border-slate-800 ${
        dashboardLayout === 'tarjetas'
          ? 'm-3 ml-0 h-[calc(100vh-1.5rem)] w-[340px] rounded-3xl border shadow-lg'
          : dashboardLayout === 'ejecutivo'
          ? 'h-[calc(100vh-4rem)] w-[340px] border-l shadow-xs'
          : dashboardLayout === 'compacto'
          ? 'h-[calc(100vh-3rem)] w-[320px] border-l'
          : dashboardLayout === 'comando'
          ? 'h-screen w-[320px] border-l'
          : dashboardLayout === 'operativo'
          ? 'h-screen w-[355px] border-l'
          : dashboardLayout === 'analitico'
          ? 'h-screen w-[340px] border-l-2'
          : 'h-screen w-[345px] border-l'
      }`
    : `cistek-chat-panel fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-slate-200 shadow-2xl dark:border-slate-800 sm:w-[410px]`;

  return (
    <aside className={asideClassName}>
      {!activeChat ? (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Mensajería</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {docked ? 'Chat fijado siempre visible' : 'Chat en vivo · Reacciones, audios y adjuntos'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {onToggleDock && (
                <button
                  type="button"
                  onClick={onToggleDock}
                  title={docked ? 'Desacoplar chat (flotante)' : 'Fijar chat siempre visible'}
                  className="hidden h-9 w-9 items-center justify-center rounded-xl text-blue-600 hover:bg-blue-500/10 lg:flex"
                >
                  {docked ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <div className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar usuario o Gmail..."
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-4">
            {convList.map((item) => {
              const unread = noLeidos[item.id] || 0;
              const isOnline = item.id !== 'GENERAL' && onlineUsers.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectChat(item.id)}
                  className="flex min-h-[58px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-slate-100 dark:hover:bg-slate-800/70"
                >
                  <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
                    {item.id === 'GENERAL' ? <Users className="h-5 w-5" /> : getInitials(item.name)}
                    {isOnline && (
                      <span
                        title="En línea"
                        className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </span>
                      {unread > 0 && (
                        <span className="rounded-full bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                          {unread}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {getLastSnippet(item.id)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex h-full flex-col">
          {/* Header */}
          <div className="flex items-center gap-1.5 border-b border-slate-200 px-2.5 py-2.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onSelectChat(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                  {activeChat === 'GENERAL' ? 'Chat General' : activeChat}
                </span>
                {isGymOnlyChat && (
                  <span className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Rutinas
                  </span>
                )}
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {typingUser ? (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {activeChat === 'GENERAL' ? `${typingUser} está escribiendo...` : 'escribiendo...'}
                  </span>
                ) : activeChat === 'GENERAL' ? (
                  `${onlineUsers.length} conectado(s)`
                ) : onlineUsers.includes(activeChat) ? (
                  <span className="text-emerald-600 dark:text-emerald-400">En línea</span>
                ) : (
                  'Desconectado'
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setConvSearchOpen((v) => !v);
                setConvSearchQuery('');
              }}
              title="Buscar en esta conversación"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                convSearchOpen
                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleAiAuto}
              title={aiAuto ? 'IA automática activa' : 'IA automática desactivada'}
              className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border px-2 text-[11px] font-semibold transition-colors ${
                aiAuto
                  ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={clearCurrentChat}
              title="Vaciar conversación"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            {onToggleDock && (
              <button
                type="button"
                onClick={onToggleDock}
                title={docked ? 'Ocultar panel fijo' : 'Mantener chat siempre visible'}
                className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl text-blue-600 hover:bg-blue-500/10 lg:flex"
              >
                {docked ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Quick-Switch Contact Pills (1-tap jump between General & teammates) */}
          <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 px-2.5 py-1.5 dark:border-slate-800">
            {[{ id: 'GENERAL', name: 'General' }, ...otherUsers.map((u) => ({ id: u.nombre, name: u.nombre }))].map(
              (chip) => {
                const isActive = activeChat === chip.id;
                const unread = noLeidos[chip.id] || 0;
                const online = chip.id !== 'GENERAL' && onlineUsers.includes(chip.id);
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => onSelectChat(chip.id)}
                    className={`relative inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {online && !isActive && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                    <span className="max-w-[78px] truncate">{chip.name}</span>
                    {unread > 0 && !isActive && (
                      <span className="rounded-full bg-red-600 px-1 text-[9px] text-white tabular-nums">
                        {unread}
                      </span>
                    )}
                  </button>
                );
              }
            )}
          </div>

          {/* Search inside conversation */}
          {convSearchOpen && (
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={convSearchQuery}
                  onChange={(e) => setConvSearchQuery(e.target.value)}
                  placeholder="Buscar texto o archivo..."
                  className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900"
                />
                {convSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setConvSearchQuery('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Pinned message banner */}
          {pinnedMessage && (
            <button
              type="button"
              onClick={() => jumpToMessage(pinnedMessage.id)}
              className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-50/90 px-3 py-2 text-left text-xs hover:bg-amber-100/80 dark:bg-amber-950/30 dark:hover:bg-amber-950/50"
            >
              <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  Mensaje fijado · {pinnedMessage.emisor}
                </div>
                <div className="truncate text-[11px] text-slate-700 dark:text-slate-200">
                  {pinnedMessage.mensaje}
                </div>
              </div>
            </button>
          )}

          {/* Messages */}
          <div
            ref={scrollRef}
            onClick={() => {
              if (menuOpenMsgId) setMenuOpenMsgId(null);
              if (reactOpenMsgId) setReactOpenMsgId(null);
            }}
            className={`flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 ${
              chatStyle === 'compacto' ? 'space-y-1.5 p-2' : 'space-y-2.5 p-3'
            }`}
          >
            {messages.length < totalMsgs && !convSearchQuery && (
              <button
                type="button"
                disabled={loadingHist}
                onClick={() => loadHistory(activeChat, offset + 20, true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-medium text-blue-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-blue-400"
              >
                <History className="h-3.5 w-3.5" />
                <span>{loadingHist ? 'Cargando...' : 'Cargar mensajes anteriores'}</span>
              </button>
            )}

            {filteredMessages.length === 0 && !loadingHist && (
              <p className="py-12 text-center text-xs text-slate-500">
                {convSearchQuery ? 'Sin coincidencias en este chat.' : 'Sin mensajes en esta conversación.'}
              </p>
            )}

            {filteredMessages.map((m) => {
              const isMe = m.emisor === currentUser;
              const isDeleted = Boolean(m.deletedForAll);
              const reactionsEntries = Object.entries(m.reactions || {}).filter(
                ([, list]) => Array.isArray(list) && list.length > 0
              );
              const isHighlighted = highlightMsgId === m.id;
              return (
                <div
                  key={m.id}
                  id={`chat-msg-${m.id}`}
                  className={`group flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div className={`relative flex max-w-[88%] items-end gap-1 ${isMe ? 'flex-row-reverse' : 'flex-row'}`}>
                    <div
                      style={{ fontSize: `${chatStyle === 'compacto' ? Math.max(11, chatFontSize - 2) : chatFontSize}px` }}
                      className={`relative min-w-[90px] shadow-xs transition-all ${
                        chatStyle === 'burbujas'
                          ? 'rounded-3xl px-4 py-2.5'
                          : chatStyle === 'clasico'
                          ? 'rounded-lg px-3 py-1.5'
                          : chatStyle === 'compacto'
                          ? 'rounded-xl px-2.5 py-1.5'
                          : 'rounded-2xl px-3.5 py-2'
                      } ${
                        isHighlighted ? 'ring-2 ring-amber-400' : ''
                      } ${
                        isDeleted
                          ? 'border border-slate-200 bg-slate-100 italic text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400'
                          : isMe
                          ? `${chatStyle === 'burbujas' ? 'rounded-br-md' : chatStyle === 'clasico' ? 'rounded-br-none' : 'rounded-br-sm'} bg-blue-600 text-white`
                          : `${chatStyle === 'burbujas' ? 'rounded-bl-md' : chatStyle === 'clasico' ? 'rounded-bl-none' : 'rounded-bl-sm'} border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100`
                      }`}
                    >
                      {!isMe && (
                        <div className="mb-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          {m.emisor}
                        </div>
                      )}

                      {m.forwarded && !isDeleted && (
                        <div
                          className={`mb-1 flex items-center gap-1 text-[10px] italic ${
                            isMe ? 'text-blue-100/90' : 'text-slate-400'
                          }`}
                        >
                          <Forward className="h-2.5 w-2.5" />
                          <span>Reenviado</span>
                        </div>
                      )}

                      {m.replyTo && !isDeleted && (
                        <button
                          type="button"
                          onClick={() => jumpToMessage(m.replyTo!.id)}
                          className={`mb-1.5 block w-full rounded-lg border-l-2 px-2 py-1 text-left text-[11px] ${
                            isMe
                              ? 'border-white/70 bg-black/15 text-blue-50'
                              : 'border-blue-500 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <div className="font-bold">{m.replyTo.emisor}</div>
                          <div className="truncate opacity-90">{m.replyTo.mensaje}</div>
                        </button>
                      )}

                      {isDeleted ? (
                        <p className="text-xs">Se eliminó este mensaje</p>
                      ) : m.tipo === 'audio' && m.audioUrl ? (
                        <audio
                          controls
                          className="h-9 w-52 max-w-full"
                          src={buildUploadUrl(companyId, m.audioUrl)}
                        />
                      ) : m.tipo === 'image' && m.fileUrl ? (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(buildUploadUrl(companyId, m.fileUrl!))}
                          className="block overflow-hidden rounded-xl"
                        >
                          <img
                            src={buildUploadUrl(companyId, m.fileUrl)}
                            alt={m.fileName || 'Imagen'}
                            className="max-h-56 w-auto rounded-xl object-cover"
                          />
                        </button>
                      ) : m.tipo === 'file' && m.fileUrl ? (
                        <a
                          href={buildUploadUrl(companyId, m.fileUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium ${
                            isMe ? 'bg-black/15 text-white hover:bg-black/25' : 'bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100'
                          }`}
                        >
                          <FileText className="h-4 w-4 shrink-0" />
                          <span className="max-w-[160px] truncate">{m.fileName || 'Archivo adjunto'}</span>
                          <Download className="h-3.5 w-3.5 shrink-0 opacity-80" />
                        </a>
                      ) : (
                        <p className="whitespace-pre-wrap break-words">{m.mensaje}</p>
                      )}

                      <div
                        className={`mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                          isDeleted ? 'text-slate-400' : isMe ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {m.pinned && !isDeleted && <Pin className="h-2.5 w-2.5" />}
                        {m.editedAt && !isDeleted && <span className="italic">editado</span>}
                        <span>{m.pending ? 'Enviando...' : m.hora}</span>
                        {isMe &&
                          !isDeleted &&
                          m.tipo === 'text' &&
                          !m.pending &&
                          (!m.aiActions || m.aiActions.length === 0) && (
                            <button
                              type="button"
                              disabled={analyzingId === m.id}
                              onClick={() => void analyzeMessage(m.id)}
                              className="hover:text-indigo-200 disabled:opacity-50"
                              title="Analizar con IA para planificar"
                            >
                              <Sparkles className={`h-3 w-3 ${analyzingId === m.id ? 'animate-pulse' : ''}`} />
                            </button>
                          )}
                        {isMe &&
                          !isDeleted &&
                          (m.pending ? (
                            <Clock className="h-3 w-3 text-amber-200" />
                          ) : m.leido ? (
                            <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                          ) : (
                            <Check className="h-3 w-3" />
                          ))}
                      </div>
                    </div>

                    {/* Quick hover actions (WhatsApp/Messenger style) */}
                    {!isDeleted && !m.pending && (
                      <div
                        className="relative flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setReactOpenMsgId((curr) => (curr === m.id ? null : m.id));
                            setMenuOpenMsgId(null);
                          }}
                          title="Reaccionar"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-500 shadow-xs hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <Smile className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTarget({
                              id: m.id,
                              emisor: m.emisor,
                              mensaje: m.mensaje,
                              tipo: m.tipo,
                            });
                            inputRef.current?.focus();
                          }}
                          title="Responder"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-slate-500 shadow-xs hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <Reply className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpenMsgId((curr) => (curr === m.id ? null : m.id));
                            setReactOpenMsgId(null);
                          }}
                          title="Más opciones"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-500 shadow-xs hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                        >
                          ⋯
                        </button>

                        {/* Quick reaction bar */}
                        {reactOpenMsgId === m.id && (
                          <div
                            className={`absolute bottom-8 z-30 flex items-center gap-0.5 rounded-full border border-slate-200 bg-white px-2 py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
                              isMe ? 'right-0' : 'left-0'
                            }`}
                          >
                            {QUICK_REACTIONS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void toggleReaction(m.id, em)}
                                className="flex h-7 w-7 items-center justify-center rounded-full text-base transition-transform hover:scale-125"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Context menu */}
                        {menuOpenMsgId === m.id && (
                          <div
                            className={`absolute bottom-8 z-30 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
                              isMe ? 'right-0' : 'left-0'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpenMsgId(null);
                                setForwardMsg(m);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <Forward className="h-3.5 w-3.5" />
                              <span>Reenviar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void togglePinMessage(m.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {m.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                              <span>{m.pinned ? 'Desfijar' : 'Fijar mensaje'}</span>
                            </button>
                            {isMe && m.tipo === 'text' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpenMsgId(null);
                                  setEditingMsgId(m.id);
                                  setDraft(m.mensaje);
                                  inputRef.current?.focus();
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Editar</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void deleteMessage(m.id, 'me')}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Eliminar para mí</span>
                            </button>
                            {isMe && (
                              <button
                                type="button"
                                onClick={() => void deleteMessage(m.id, 'all')}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Eliminar para todos</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Reaction Pills */}
                  {reactionsEntries.length > 0 && !isDeleted && (
                    <div className={`mt-0.5 flex flex-wrap gap-1 ${isMe ? 'justify-end' : 'justify-start'}`}>
                      {reactionsEntries.map(([em, list]) => {
                        const iReacted = list.includes(currentUser);
                        return (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void toggleReaction(m.id, em)}
                            title={list.join(', ')}
                            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] transition-colors ${
                              iReacted
                                ? 'border-blue-500/60 bg-blue-500/15 font-bold text-blue-700 dark:text-blue-300'
                                : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <span>{em}</span>
                            <span className="font-mono text-[10px] tabular-nums">{list.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {m.aiActions && m.aiActions.length > 0 && (
                    <div className="mt-1 max-w-[85%] space-y-1">
                      {m.aiActions.map((act) => renderAiActionRow(act))}
                    </div>
                  )}
                </div>
              );
            })}

            {typingUser && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:120ms]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:240ms]" />
                </div>
              </div>
            )}
          </div>

          {/* Emoji Picker */}
          {showEmojis && (
            <div className="grid max-h-40 grid-cols-8 gap-1 overflow-y-auto border-t border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
              {EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => handleDraftChange(draft + em)}
                  className="flex h-9 items-center justify-center rounded-lg text-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* Mentions */}
          {mentionCandidates.length > 0 && (
            <div className="border-t border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Mencionar usuario
              </div>
              <div className="flex flex-wrap gap-1">
                {mentionCandidates.map((u) => (
                  <button
                    key={u.nombre}
                    type="button"
                    onClick={() => insertMention(u.nombre)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:border-blue-500 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    @{u.nombre}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Reply / Edit Bar */}
          {(replyTarget || editingMsgId) && (
            <div className="flex items-center justify-between gap-2 border-t border-blue-500/30 bg-blue-50 px-3 py-1.5 text-xs dark:bg-blue-950/30">
              <div className="min-w-0 flex-1 border-l-2 border-blue-600 pl-2">
                <div className="font-bold text-blue-700 dark:text-blue-300">
                  {editingMsgId ? 'Editando mensaje' : `Respondiendo a ${replyTarget?.emisor}`}
                </div>
                <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                  {editingMsgId ? draft : replyTarget?.mensaje}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(null);
                  setEditingMsgId(null);
                  if (editingMsgId) setDraft('');
                }}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Recording indicator */}
          {isRecording && (
            <div className="flex items-center justify-between border-t border-red-500/30 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-600" />
                Grabando nota de voz...
              </span>
              <span className="font-mono tabular-nums">{formatDuration(recordSeconds)}</span>
            </div>
          )}

          {/* Composer */}
          <div className="flex items-center gap-1 border-t border-slate-200 bg-white p-2 pb-safe dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setShowEmojis((s) => !s)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Emojis"
            >
              <Smile className="h-5 w-5" />
            </button>
            <button
              type="button"
              disabled={uploadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
              title="Adjuntar imagen o archivo"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => void handleAttachFile(e)}
            />
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void sendMessage();
              }}
              placeholder={
                editingMsgId
                  ? 'Edita tu mensaje...'
                  : isGymOnlyChat
                  ? 'Escribe o usa @ para asignar rutinas...'
                  : 'Escribe un mensaje...'
              }
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-blue-500 dark:border-slate-800 dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={toggleRecording}
              title={isRecording ? 'Detener grabación' : 'Grabar nota de voz'}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors ${
                isRecording
                  ? 'bg-red-600 text-white'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {isRecording ? <Square className="h-4 w-4" /> : <Mic className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => void sendMessage()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white hover:bg-blue-700"
            >
              {editingMsgId ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      )}

      {/* Forward Modal */}
      {forwardMsg && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setForwardMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Reenviar mensaje a...</h3>
              <button type="button" onClick={() => setForwardMsg(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="truncate rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {forwardMsg.mensaje}
            </p>
            <div className="max-h-60 space-y-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => void handleForwardTo('GENERAL')}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Users className="h-4 w-4 text-blue-600" />
                <span>Chat General</span>
              </button>
              {otherUsers.map((u) => (
                <button
                  key={u.nombre}
                  type="button"
                  onClick={() => void handleForwardTo(u.nombre)}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-[10px] text-white">
                    {getInitials(u.nombre)}
                  </span>
                  <span className="truncate">{u.nombre}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Vista previa"
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </aside>
  );
};
