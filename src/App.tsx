import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  Check,
  ChevronDown,
  Copy,
  Download,
  Laptop,
  Loader2,
  Menu,
  Mic,
  Moon,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { DesktopAppModal } from './components/DesktopAppModal';
import { MarkdownContent } from './components/MarkdownContent';
import { ProvidersModal } from './components/ProvidersModal';
import { SkydiveVoiceModal } from './components/SkydiveVoiceModal';
import { VoiceStudioModal } from './components/VoiceStudioModal';
import {
  cleanTextForSpeech,
  playWavBase64,
  requestGeminiTts,
  requestLocalPiperTts,
  requestOpenAiTts,
  speakLocalSpeech,
  transcribeAudioBlob,
  type ActiveAudioController,
} from './lib/audio';
import { detectOllamaModels, streamChatCompletion } from './lib/providers';
import { isDesktopMode } from './lib/runtime';
import {
  loadConversations,
  loadProviderConfig,
  loadTheme,
  loadVoiceSettings,
  saveConversations,
  saveProviderConfig,
  saveTheme,
  saveVoiceSettings,
} from './lib/storage';
import {
  PROVIDER_META,
  type Attachment,
  type ChatMessage,
  type Conversation,
  type ProviderConfig,
  type ProviderId,
  type VoiceSettings,
} from './types';

const APP_ICON_URL = '/src/assets/images/opendive_app_icon_1797979203871.jpg';

const STARTER_PROMPTS = [
  {
    title: 'Explain a concept simply',
    prompt: 'Explain how running a local LLM on my laptop works compared to cloud APIs, in plain language.',
  },
  {
    title: 'Practice a conversation aloud',
    prompt: 'Give me a crisp 3-sentence introduction I can listen to and refine in voice mode.',
  },
  {
    title: 'Draft a clean README',
    prompt: 'Write a concise README section explaining how Windows and Mac users can install Ollama and run local models free.',
  },
  {
    title: 'Brainstorm app ideas',
    prompt: 'Suggest 4 practical desktop automations I can build with a local AI assistant running offline.',
  },
];

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatGroupLabel(timestamp: number): 'Today' | 'Yesterday' | 'Earlier' {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  if (timestamp >= startToday) return 'Today';
  if (timestamp >= startYesterday) return 'Yesterday';
  return 'Earlier';
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
  const desktop = isDesktopMode();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(() => {
    const initial = loadConversations();
    return initial[0]?.id ?? null;
  });
  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(() => {
    const loaded = loadProviderConfig();
    if (isDesktopMode() && loaded.activeProvider === 'gemini') {
      return {
        ...loaded,
        activeProvider: 'ollama',
        activeModel: loaded.ollamaModels[0] || 'llama3.2',
      };
    }
    return loaded;
  });
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => {
    const loaded = loadVoiceSettings();
    if (
      isDesktopMode() &&
      (loaded.engine === 'gemini-lite' || loaded.engine === 'gemini-expressive')
    ) {
      return { ...loaded, engine: 'local' };
    }
    return loaded;
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [voiceStudioOpen, setVoiceStudioOpen] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingSpeechId, setLoadingSpeechId] = useState<string | null>(null);
  const [recordingDictation, setRecordingDictation] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [deferredInstall, setDeferredInstall] = useState<BeforeInstallPromptEvent | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<ActiveAudioController | null>(null);
  const dictationRecorderRef = useRef<MediaRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);

  // Apply theme class on root <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveProviderConfig(providerConfig);
  }, [providerConfig]);

  useEffect(() => {
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  // In standalone desktop mode, silently discover locally running Ollama models at startup
  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    detectOllamaModels(providerConfig.ollamaUrl)
      .then((models) => {
        if (cancelled || models.length === 0) return;
        setProviderConfig((prev) => ({
          ...prev,
          ollamaModels: models,
          ...(prev.activeProvider === 'ollama' && !models.includes(prev.activeModel)
            ? { activeModel: models[0] }
            : {}),
        }));
      })
      .catch(() => {
        // Silent when Ollama isn't running yet
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop]);

  // Capture PWA install prompt if supported
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Close model dropdown on outside click
  useEffect(() => {
    if (!modelMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [modelMenuOpen]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  const messages = activeConversation?.messages ?? [];

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages.length, isStreaming]);

  // Auto-grow composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const stopSpeaking = useCallback(() => {
    audioRef.current?.stop();
    audioRef.current = null;
    setSpeakingId(null);
    setLoadingSpeechId(null);
  }, []);

  const createNewChat = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    stopSpeaking();
    setActiveId(null);
    setInput('');
    setAttachments([]);
    setMobileDrawerOpen(false);
  }, [stopSpeaking]);

  const appendMessagesToActive = useCallback(
    (newMsgs: ChatMessage[]) => {
      if (newMsgs.length === 0) return;
      setConversations((prev) => {
        const existingId = activeId;
        if (existingId && prev.some((c) => c.id === existingId)) {
          return prev
            .map((c) => {
              if (c.id !== existingId) return c;
              const combined = [...c.messages, ...newMsgs];
              const firstUser = combined.find((m) => m.role === 'user')?.content || 'New chat';
              const nextTitle =
                c.title === 'New chat' ? firstUser.slice(0, 44).trim() : c.title;
              return {
                ...c,
                title: nextTitle,
                messages: combined,
                updatedAt: Date.now(),
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
        }

        const firstUser = newMsgs.find((m) => m.role === 'user')?.content || 'Voice conversation';
        const convId = makeId();
        setActiveId(convId);
        return [
          {
            id: convId,
            title: firstUser.slice(0, 44).trim(),
            messages: newMsgs,
            updatedAt: Date.now(),
            provider: providerConfig.activeProvider,
            model: providerConfig.activeModel,
          },
          ...prev,
        ];
      });
    },
    [activeId, providerConfig.activeModel, providerConfig.activeProvider]
  );

  const sendMessage = useCallback(
    async (overrideText?: string, baseHistory?: ChatMessage[], targetConvId?: string | null) => {
      const text = (overrideText ?? input).trim();
      const currentAttachments = overrideText ? [] : attachments;
      if ((!text && currentAttachments.length === 0) || isStreaming) return;

      stopSpeaking();

      const convId = targetConvId ?? activeId ?? makeId();
      const userMsg: ChatMessage = {
        id: makeId(),
        role: 'user',
        content: text,
        createdAt: Date.now(),
        attachments: currentAttachments.length > 0 ? currentAttachments : undefined,
      };
      const assistantId = makeId();
      const assistantPlaceholder: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        provider: providerConfig.activeProvider,
        model: providerConfig.activeModel,
      };

      const historyForApi = baseHistory ? [...baseHistory, userMsg] : [...messages, userMsg];

      if (!overrideText) {
        setInput('');
        setAttachments([]);
      }

      setActiveId(convId);
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === convId);
        if (exists) {
          return prev
            .map((c) => {
              if (c.id !== convId) return c;
              const nextMessages = baseHistory
                ? [...baseHistory, userMsg, assistantPlaceholder]
                : [...c.messages, userMsg, assistantPlaceholder];
              return {
                ...c,
                messages: nextMessages,
                updatedAt: Date.now(),
                provider: providerConfig.activeProvider,
                model: providerConfig.activeModel,
              };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
        }

        return [
          {
            id: convId,
            title: (text || 'Image conversation').slice(0, 44).trim(),
            messages: [userMsg, assistantPlaceholder],
            updatedAt: Date.now(),
            provider: providerConfig.activeProvider,
            model: providerConfig.activeModel,
          },
          ...prev,
        ];
      });

      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);

      let acc = '';
      try {
        await streamChatCompletion({
          config: providerConfig,
          provider: providerConfig.activeProvider,
          model: providerConfig.activeModel,
          messages: historyForApi,
          signal: controller.signal,
          onDelta: (chunk) => {
            acc += chunk;
            setConversations((prev) =>
              prev.map((c) =>
                c.id !== convId
                  ? c
                  : {
                      ...c,
                      messages: c.messages.map((m) =>
                        m.id === assistantId ? { ...m, content: acc } : m
                      ),
                    }
              )
            );
          },
        });
      } catch (err) {
        if (!controller.signal.aborted) {
          const message = err instanceof Error ? err.message : 'Could not complete request.';
          setConversations((prev) =>
            prev.map((c) =>
              c.id !== convId
                ? c
                : {
                    ...c,
                    messages: c.messages.map((m) =>
                      m.id === assistantId
                        ? { ...m, content: acc || message, error: true }
                        : m
                    ),
                  }
            )
          );
        }
      } finally {
        setIsStreaming(false);
        abortRef.current = null;
      }
    },
    [activeId, attachments, input, isStreaming, messages, providerConfig, stopSpeaking]
  );

  const handleRegenerate = (assistantMsgIndex: number) => {
    if (!activeConversation || isStreaming) return;
    const priorUserMsg = [...activeConversation.messages.slice(0, assistantMsgIndex)]
      .reverse()
      .find((m) => m.role === 'user');
    if (!priorUserMsg) return;
    const priorIdx = activeConversation.messages.findIndex((m) => m.id === priorUserMsg.id);
    const trimmedHistory = activeConversation.messages.slice(0, priorIdx);
    void sendMessage(priorUserMsg.content, trimmedHistory, activeConversation.id);
  };

  const handleSpeakMessage = async (msg: ChatMessage) => {
    if (speakingId === msg.id || loadingSpeechId === msg.id) {
      stopSpeaking();
      return;
    }

    stopSpeaking();
    const speakable = cleanTextForSpeech(msg.content).slice(0, 2600);
    if (!speakable) return;

    if (voiceSettings.engine === 'local') {
      setSpeakingId(msg.id);
      audioRef.current = speakLocalSpeech(speakable, voiceSettings, {
        onEnded: () => setSpeakingId(null),
      });
      return;
    }

    setLoadingSpeechId(msg.id);
    try {
      const result =
        voiceSettings.engine === 'openai-tts'
          ? await requestOpenAiTts({
              apiKey: providerConfig.openaiKey,
              text: speakable,
              voice: voiceSettings.openaiVoice,
            })
          : voiceSettings.engine === 'local-piper'
            ? await requestLocalPiperTts({
                baseUrl: voiceSettings.localPiperUrl,
                text: speakable,
              })
            : await requestGeminiTts({
                text: speakable,
                voice: voiceSettings.geminiVoice,
                style: voiceSettings.voiceStyle,
                expressive: voiceSettings.engine === 'gemini-expressive',
              });
      setLoadingSpeechId(null);
      setSpeakingId(msg.id);
      audioRef.current = playWavBase64(result.audioBase64, result.mimeType, {
        rate: voiceSettings.speechRate,
        onEnded: () => setSpeakingId(null),
        onError: (e) => {
          setSpeakingId(null);
          showToast(e.message);
        },
      });
    } catch (err) {
      setLoadingSpeechId(null);
      showToast(err instanceof Error ? err.message : 'TTS failed — using local voice.');
      setSpeakingId(msg.id);
      audioRef.current = speakLocalSpeech(speakable, voiceSettings, {
        onEnded: () => setSpeakingId(null),
      });
    }
  };

  const handleToggleDictation = async () => {
    if (recordingDictation && dictationRecorderRef.current) {
      dictationRecorderRef.current.stop();
      setRecordingDictation(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setTranscribing(true);
        try {
          const text = await transcribeAudioBlob(blob, voiceSettings);
          if (text) setInput((prev) => (prev ? `${prev} ${text}` : text));
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not transcribe audio.');
        } finally {
          setTranscribing(false);
        }
      };
      dictationRecorderRef.current = recorder;
      recorder.start();
      setRecordingDictation(true);
    } catch {
      showToast('Microphone permission denied.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    for (const file of files.slice(0, 4)) {
      if (!file.type.startsWith('image/')) {
        showToast('Currently image attachments (PNG, JPEG, WebP) are supported.');
        continue;
      }
      if (file.size > 6 * 1024 * 1024) {
        showToast(`${file.name} exceeds 6 MB.`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const previewUrl = typeof reader.result === 'string' ? reader.result : '';
        const comma = previewUrl.indexOf(',');
        const data = comma >= 0 ? previewUrl.slice(comma + 1) : '';
        setAttachments((prev) => [
          ...prev,
          { id: makeId(), name: file.name, mimeType: file.type, data, previewUrl },
        ]);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleExportMarkdown = () => {
    if (!activeConversation || activeConversation.messages.length === 0) {
      showToast('No messages to export yet.');
      return;
    }
    const md = [
      `# ${activeConversation.title}`,
      '',
      ...activeConversation.messages.map(
        (m) => `### ${m.role === 'user' ? 'You' : 'OpenDive'}\n\n${m.content}\n`
      ),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeConversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'chat'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleDeleteConversation = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeId === id) setActiveId(null);
  };

  const handleInstallPwa = async () => {
    if (!deferredInstall) return;
    await deferredInstall.prompt();
    const { outcome } = await deferredInstall.userChoice;
    if (outcome === 'accepted') setDeferredInstall(null);
  };

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, searchQuery]);

  const groupedConversations = useMemo(() => {
    const groups: Record<'Today' | 'Yesterday' | 'Earlier', Conversation[]> = {
      Today: [],
      Yesterday: [],
      Earlier: [],
    };
    for (const c of filteredConversations) {
      groups[formatGroupLabel(c.updatedAt)].push(c);
    }
    return groups;
  }, [filteredConversations]);

  const quickModelOptions = useMemo(() => {
    const items: Array<{ provider: ProviderId; model: string; label: string; group: string }> =
      desktop
        ? []
        : [
            { provider: 'gemini', model: 'gemini-helium', label: 'Gemini Helium', group: 'Built-in' },
            { provider: 'gemini', model: 'gemini-3.5-flash-lite', label: 'Gemini Flash Lite', group: 'Built-in' },
          ];
    for (const m of providerConfig.ollamaModels.length ? providerConfig.ollamaModels : ['llama3.2']) {
      items.push({ provider: 'ollama', model: m, label: m, group: 'Ollama (Local)' });
    }
    for (const m of providerConfig.lmstudioModels.length ? providerConfig.lmstudioModels : ['local-model']) {
      items.push({ provider: 'lmstudio', model: m, label: m, group: 'LM Studio (Local)' });
    }
    if (providerConfig.openaiKey.trim()) {
      items.push({ provider: 'openai', model: providerConfig.openaiModel, label: providerConfig.openaiModel, group: 'OpenAI' });
    }
    if (providerConfig.anthropicKey.trim()) {
      items.push({ provider: 'anthropic', model: providerConfig.anthropicModel, label: providerConfig.anthropicModel, group: 'Claude' });
    }
    if (providerConfig.openrouterKey.trim()) {
      items.push({ provider: 'openrouter', model: providerConfig.openrouterModel, label: providerConfig.openrouterModel, group: 'OpenRouter' });
    }
    return items;
  }, [desktop, providerConfig]);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#F3F4F6] dark:bg-[#0F141F]">
      {/* Brand + new chat */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
        <button
          type="button"
          onClick={createNewChat}
          className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-left cursor-pointer"
        >
          <img
            src={APP_ICON_URL}
            alt="OpenDive"
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-lg object-cover shadow-xs"
          />
          <span className="font-display text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white">
            OpenDive
          </span>
        </button>

        <button
          type="button"
          onClick={createNewChat}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/75 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
          aria-label="New chat"
          title="New chat"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      {/* Search */}
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats"
            className="w-full rounded-lg border border-transparent bg-slate-200/60 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-300 focus:bg-white focus:outline-none dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-slate-700 dark:focus:bg-slate-900"
          />
        </div>
      </div>

      {/* Conversation list */}
      <div className="flex-1 overflow-y-auto px-2.5 py-1 space-y-4">
        {(['Today', 'Yesterday', 'Earlier'] as const).map((group) => {
          const items = groupedConversations[group];
          if (items.length === 0) return null;
          return (
            <div key={group}>
              <p className="px-2 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                {group}
              </p>
              <div className="space-y-0.5">
                {items.map((c) => {
                  const selected = c.id === activeId;
                  return (
                    <div
                      key={c.id}
                      onClick={() => {
                        setActiveId(c.id);
                        setMobileDrawerOpen(false);
                      }}
                      className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer ${
                        selected
                          ? 'bg-slate-200/90 font-medium text-slate-950 dark:bg-slate-800 dark:text-white'
                          : 'text-slate-700 hover:bg-slate-200/55 dark:text-slate-300 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="truncate">{c.title || 'New chat'}</span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteConversation(c.id, e)}
                        className="opacity-0 transition-opacity group-hover:opacity-100 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label={`Delete ${c.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {filteredConversations.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            {searchQuery ? 'No matching chats.' : 'Your conversations appear here.'}
          </p>
        )}
      </div>

      {/* Bottom utility menu */}
      <div className="border-t border-slate-200/80 p-2.5 space-y-0.5 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => {
            setProvidersOpen(true);
            setMobileDrawerOpen(false);
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          <SlidersHorizontal className="h-4 w-4 text-slate-500" />
          <span className="flex-1 truncate text-left">Providers & Models</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setVoiceStudioOpen(true);
            setMobileDrawerOpen(false);
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          <AudioLines className="h-4 w-4 text-slate-500" />
          <span className="flex-1 truncate text-left">Voice Studio</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setDesktopModalOpen(true);
            setMobileDrawerOpen(false);
          }}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          <Laptop className="h-4 w-4 text-slate-500" />
          <span className="flex-1 truncate text-left">Get Desktop App</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-slate-700 transition-colors hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-slate-400" />
          ) : (
            <Moon className="h-4 w-4 text-slate-500" />
          )}
          <span className="flex-1 truncate text-left">
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </span>
        </button>
      </div>
    </div>
  );

  const activeProviderMeta = PROVIDER_META[providerConfig.activeProvider];

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-[#FAFAFA] text-[#111827] dark:bg-[#0B0F17] dark:text-[#F1F5F9]">
      {/* Desktop sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200/80 transition-all duration-200 md:block dark:border-slate-800/80 ${
          sidebarOpen ? 'w-[264px]' : 'w-0 overflow-hidden border-r-0'
        }`}
      >
        <div className="h-full w-[264px]">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 h-full w-[280px] shadow-2xl">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean single-row top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200/70 bg-[#FAFAFA]/90 px-4 backdrop-blur dark:border-slate-800/70 dark:bg-[#0B0F17]/90">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768) setMobileDrawerOpen(true);
                else setSidebarOpen((o) => !o);
              }}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Toggle sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Quick model switcher */}
            <div className="relative" ref={modelMenuRef}>
              <button
                type="button"
                onClick={() => setModelMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-200/70 dark:text-white dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <span className="truncate max-w-[190px] sm:max-w-[260px]">
                  {activeProviderMeta.shortName} · {providerConfig.activeModel}
                </span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>

              {modelMenuOpen && (
                <div className="absolute left-0 top-full z-30 mt-1.5 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  <div className="max-h-72 overflow-y-auto p-1.5">
                    {quickModelOptions.map((opt) => {
                      const active =
                        providerConfig.activeProvider === opt.provider &&
                        providerConfig.activeModel === opt.model;
                      return (
                        <button
                          key={`${opt.provider}:${opt.model}`}
                          type="button"
                          onClick={() => {
                            setProviderConfig((prev) => ({
                              ...prev,
                              activeProvider: opt.provider,
                              activeModel: opt.model,
                            }));
                            setModelMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{opt.label}</div>
                            <div className="text-[11px] text-slate-400">{opt.group}</div>
                          </div>
                          {active && <Check className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="border-t border-slate-200 p-1.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setModelMenuOpen(false);
                        setProvidersOpen(true);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-sky-600 hover:bg-slate-100 dark:text-sky-400 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span>Configure local models & keys</span>
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white whitespace-nowrap cursor-pointer"
                title="Export conversation as Markdown"
              >
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Export</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setVoiceModeOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-sky-700 whitespace-nowrap cursor-pointer"
            >
              <AudioLines className="h-4 w-4" />
              <span>Voice Mode</span>
            </button>
          </div>
        </header>

        {/* Scrollable chat canvas */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-12 text-center">
              <img
                src={APP_ICON_URL}
                alt="OpenDive emblem"
                referrerPolicy="no-referrer"
                className="mb-6 h-16 w-16 rounded-2xl object-cover shadow-md"
              />
              <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white [text-wrap:balance] sm:text-4xl">
                Where should we dive in?
              </h1>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                <span>{activeProviderMeta.shortName}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="font-mono">{providerConfig.activeModel}</span>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span>
                  Voice:{' '}
                  {voiceSettings.engine === 'local'
                    ? 'Local Free'
                    : voiceSettings.engine === 'local-piper'
                      ? 'Local Piper'
                      : voiceSettings.engine === 'openai-tts'
                        ? `OpenAI ${voiceSettings.openaiVoice}`
                        : `Gemini ${voiceSettings.geminiVoice}`}
                </span>
              </p>

              {desktop &&
                providerConfig.activeProvider === 'ollama' &&
                providerConfig.ollamaModels.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setProvidersOpen(true)}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-100 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-200 cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Connect Ollama, LM Studio, or a cloud provider to begin</span>
                  </button>
                )}

              <div className="mt-8 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => void sendMessage(item.prompt)}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 transition-colors hover:border-sky-300 hover:bg-sky-50/40 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-sky-700/70 dark:hover:bg-slate-800/80 cursor-pointer"
                  >
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {item.title}
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[760px] space-y-6 py-8">
              {messages.map((msg, idx) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex flex-col items-end' : 'flex flex-col items-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] space-y-2">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-2">
                          {msg.attachments.map(
                            (att) =>
                              att.previewUrl && (
                                <img
                                  key={att.id}
                                  src={att.previewUrl}
                                  alt={att.name}
                                  className="h-32 w-auto rounded-xl border border-slate-200 object-cover dark:border-slate-800"
                                />
                              )
                          )}
                        </div>
                      )}
                      {msg.content && (
                        <div className="rounded-2xl bg-slate-200/75 px-4 py-2.5 text-[15px] leading-relaxed text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                          {msg.content}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="group w-full space-y-2">
                      {msg.content ? (
                        msg.error ? (
                          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                            {msg.content}
                          </div>
                        ) : (
                          <MarkdownContent content={msg.content} />
                        )
                      ) : (
                        <div className="inline-flex items-center gap-2 py-1 text-xs text-slate-400">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                          <span>Thinking…</span>
                        </div>
                      )}

                      {msg.content && (
                        <div className="flex items-center gap-1 pt-0.5 text-slate-400">
                          <button
                            type="button"
                            onClick={() => void handleSpeakMessage(msg)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                            title="Read aloud"
                          >
                            {loadingSpeechId === msg.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-500" />
                            ) : speakingId === msg.id ? (
                              <Square className="h-3.5 w-3.5 fill-sky-500 text-sky-500" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                            <span>{speakingId === msg.id ? 'Stop' : 'Listen'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content).catch(() => {});
                              setCopiedId(msg.id);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                            title="Copy"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-3.5 w-3.5 text-sky-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                          </button>

                          {idx === messages.length - 1 && !isStreaming && (
                            <button
                              type="button"
                              onClick={() => handleRegenerate(idx)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                              title="Regenerate response"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </main>

        {/* Bottom composer */}
        <footer className="shrink-0 px-4 pb-4 pt-2 sm:px-6">
          <div className="mx-auto w-full max-w-[760px]">
            {toastMsg && (
              <div className="mb-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                {toastMsg}
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm transition-colors focus-within:border-sky-400 dark:border-slate-800 dark:bg-slate-900 dark:focus-within:border-sky-600">
              {attachments.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2 px-1">
                  {attachments.map((att) => (
                    <div key={att.id} className="relative">
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-14 w-14 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                        }
                        className="absolute -right-1.5 -top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-white cursor-pointer"
                        aria-label={`Remove ${att.name}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={`Message ${activeProviderMeta.shortName}...`}
                className="max-h-44 w-full resize-none bg-transparent px-1.5 py-1 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white"
              />

              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                    aria-label="Attach image"
                    title="Attach image"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleDictation()}
                    disabled={transcribing}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      recordingDictation
                        ? 'bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                    }`}
                    aria-label={recordingDictation ? 'Stop dictation' : 'Dictate message'}
                    title={recordingDictation ? 'Stop & transcribe' : 'Dictate message'}
                  >
                    {transcribing ? (
                      <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                    ) : recordingDictation ? (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVoiceModeOpen(true)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full text-sky-600 transition-colors hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-950/50 cursor-pointer"
                    aria-label="Launch Skydive Voice Mode"
                    title="Launch Skydive Voice Mode"
                  >
                    <AudioLines className="h-4.5 w-4.5" />
                  </button>

                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-white transition-colors hover:bg-slate-700 dark:bg-white dark:text-slate-900 cursor-pointer"
                      aria-label="Stop generating"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!input.trim() && attachments.length === 0}
                      onClick={() => void sendMessage()}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-white transition-colors hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-600 cursor-pointer"
                      aria-label="Send message"
                    >
                      <ArrowUp className="h-4.5 w-4.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <p className="mt-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
              Chats stay stored locally in your browser · OpenDive supports Ollama, LM Studio, Gemini, OpenAI, and Claude
            </p>
          </div>
        </footer>
      </div>

      {/* Full-screen Skydive Live Voice Overlay */}
      <SkydiveVoiceModal
        open={voiceModeOpen}
        onClose={() => setVoiceModeOpen(false)}
        messages={messages}
        onAppendMessages={appendMessagesToActive}
        providerConfig={providerConfig}
        voiceSettings={voiceSettings}
        onUpdateVoiceSettings={setVoiceSettings}
      />

      {/* Voice Studio Modal (Local OS, Piper/Whisper guides, OpenAI Voice, and web Gemini TTS) */}
      <VoiceStudioModal
        open={voiceStudioOpen}
        onClose={() => setVoiceStudioOpen(false)}
        voiceSettings={voiceSettings}
        openaiKey={providerConfig.openaiKey}
        onUpdateVoiceSettings={setVoiceSettings}
      />

      {/* Providers & Local Models Modal */}
      <ProvidersModal
        open={providersOpen}
        onClose={() => setProvidersOpen(false)}
        config={providerConfig}
        onUpdateConfig={setProviderConfig}
      />

      {/* Windows & macOS Desktop App Packaging / Download Modal */}
      <DesktopAppModal
        open={desktopModalOpen}
        onClose={() => setDesktopModalOpen(false)}
        canInstallPwa={Boolean(deferredInstall)}
        onInstallPwa={() => void handleInstallPwa()}
      />
    </div>
  );
}
