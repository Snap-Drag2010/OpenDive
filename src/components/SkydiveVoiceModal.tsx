import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Captions,
  Mic,
  MicOff,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  cleanTextForSpeech,
  playWavBase64,
  requestGeminiTts,
  requestLocalPiperTts,
  requestOpenAiTts,
  speakLocalSpeech,
  transcribeAudioBlob,
  type ActiveAudioController,
} from '../lib/audio';
import { streamChatCompletion } from '../lib/providers';
import { isDesktopMode } from '../lib/runtime';
import {
  GEMINI_VOICES,
  OPENAI_VOICES,
  PROVIDER_META,
  type ChatMessage,
  type GeminiVoiceName,
  type OpenAiVoiceName,
  type ProviderConfig,
  type VoiceEngine,
  type VoiceSettings,
} from '../types';
import { VoiceOrb, type OrbState } from './VoiceOrb';

interface SkydiveVoiceModalProps {
  open: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  onAppendMessages: (msgs: ChatMessage[]) => void;
  providerConfig: ProviderConfig;
  voiceSettings: VoiceSettings;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function SkydiveVoiceModal({
  open,
  onClose,
  messages,
  onAppendMessages,
  providerConfig,
  voiceSettings,
  onUpdateVoiceSettings,
}: SkydiveVoiceModalProps) {
  const desktop = isDesktopMode();
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [amplitude, setAmplitude] = useState(0);
  const [muted, setMuted] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [draftText, setDraftText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isRecordingFallback, setIsRecordingFallback] = useState(false);

  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const openRef = useRef(open);
  openRef.current = open;
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;

  const activeAudioRef = useRef<ActiveAudioController | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number>(0);
  const micCtxRef = useRef<AudioContext | null>(null);
  const busyRef = useRef(false);

  const stopMicMeter = useCallback(() => {
    cancelAnimationFrame(micRafRef.current);
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already stopped
    }
    recognitionRef.current = null;
  }, []);

  const stopAll = useCallback(() => {
    busyRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    activeAudioRef.current?.stop();
    activeAudioRef.current = null;
    stopRecognition();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    setIsRecordingFallback(false);
    stopMicMeter();
    setAmplitude(0);
  }, [stopMicMeter, stopRecognition]);

  const startMicMeter = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!openRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      micCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!micStreamRef.current) return;
        analyser.getByteFrequencyData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i];
        setAmplitude(Math.min(1, (sum / buf.length / 255) * 3.1));
        micRafRef.current = requestAnimationFrame(loop);
      };
      micRafRef.current = requestAnimationFrame(loop);
    } catch {
      // Continue silently without amplitude metering
    }
  }, []);

  const startListeningRef = useRef<() => void>(() => {});

  const handleUserUtterance = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || busyRef.current || !openRef.current) return;

      busyRef.current = true;
      stopRecognition();
      stopMicMeter();
      setAmplitude(0);
      setErrorMsg('');
      setLiveCaption(text);
      setOrbState('thinking');

      const userMsg: ChatMessage = {
        id: makeId(),
        role: 'user',
        content: text,
        createdAt: Date.now(),
      };

      const history = [...messagesRef.current, userMsg];
      onAppendMessages([userMsg]);

      const controller = new AbortController();
      abortRef.current = controller;

      let assistantReply = '';
      try {
        await streamChatCompletion({
          config: providerConfig,
          provider: providerConfig.activeProvider,
          model: providerConfig.activeModel,
          messages: history,
          signal: controller.signal,
          onDelta: (chunk) => {
            assistantReply += chunk;
            setLiveCaption(assistantReply);
          },
        });
      } catch (err) {
        if (controller.signal.aborted) {
          busyRef.current = false;
          return;
        }
        const message = err instanceof Error ? err.message : 'Model request failed.';
        setErrorMsg(message);
        onAppendMessages([
          {
            id: makeId(),
            role: 'assistant',
            content: message,
            createdAt: Date.now(),
            provider: providerConfig.activeProvider,
            model: providerConfig.activeModel,
            error: true,
          },
        ]);
        busyRef.current = false;
        setOrbState(mutedRef.current ? 'muted' : 'idle');
        return;
      }

      const finalReply = assistantReply.trim() || 'I did not catch a response for that.';
      onAppendMessages([
        {
          id: makeId(),
          role: 'assistant',
          content: finalReply,
          createdAt: Date.now(),
          provider: providerConfig.activeProvider,
          model: providerConfig.activeModel,
        },
      ]);

      if (!openRef.current || controller.signal.aborted) {
        busyRef.current = false;
        return;
      }

      const vs = voiceSettingsRef.current;
      const speakable = cleanTextForSpeech(finalReply).slice(0, 1400);

      setOrbState('speaking');
      setLiveCaption(finalReply);

      const resumeListening = () => {
        busyRef.current = false;
        if (!openRef.current) return;
        if (mutedRef.current) {
          setOrbState('muted');
          setAmplitude(0);
        } else {
          startListeningRef.current();
        }
      };

      const fallbackToLocal = (notice?: string) => {
        if (notice) setErrorMsg(notice);
        activeAudioRef.current = speakLocalSpeech(speakable, vs, {
          onAmplitude: (lvl) => setAmplitude(lvl),
          onEnded: resumeListening,
        });
      };

      try {
        if (vs.engine === 'local') {
          fallbackToLocal();
          return;
        }

        const audioRes =
          vs.engine === 'openai-tts'
            ? await requestOpenAiTts({
                apiKey: providerConfig.openaiKey,
                text: speakable,
                voice: vs.openaiVoice,
                signal: controller.signal,
              })
            : vs.engine === 'local-piper'
              ? await requestLocalPiperTts({
                  baseUrl: vs.localPiperUrl,
                  text: speakable,
                  signal: controller.signal,
                })
              : await requestGeminiTts({
                  text: speakable,
                  voice: vs.geminiVoice,
                  style: vs.voiceStyle,
                  expressive: vs.engine === 'gemini-expressive',
                  signal: controller.signal,
                });

        if (!openRef.current || controller.signal.aborted) {
          busyRef.current = false;
          return;
        }

        activeAudioRef.current = playWavBase64(audioRes.audioBase64, audioRes.mimeType, {
          rate: vs.speechRate,
          onAmplitude: (lvl) => setAmplitude(lvl),
          onEnded: resumeListening,
          onError: () => fallbackToLocal(),
        });
      } catch (err) {
        if (controller.signal.aborted) {
          busyRef.current = false;
          return;
        }
        fallbackToLocal(
          err instanceof Error
            ? `${err.message} Using your free local OS voice instead.`
            : 'Using local OS voice fallback.'
        );
      }
    },
    [onAppendMessages, providerConfig, stopMicMeter, stopRecognition]
  );

  const startListening = useCallback(() => {
    if (!openRef.current || mutedRef.current || busyRef.current) return;
    setErrorMsg('');

    const vs = voiceSettingsRef.current;
    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechCtor || vs.useLocalWhisper) {
      setOrbState('idle');
      setLiveCaption(
        vs.useLocalWhisper
          ? 'Tap the orb to record with Local Whisper, or type below.'
          : 'Tap the orb to record a voice message or type below.'
      );
      return;
    }

    stopRecognition();
    try {
      const rec = new SpeechCtor();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';
      let capturedFinal = '';

      rec.onresult = (ev) => {
        let interim = '';
        for (let i = 0; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) {
            capturedFinal += res[0].transcript + ' ';
          } else {
            interim += res[0].transcript;
          }
        }
        setLiveCaption((capturedFinal + interim).trim());
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setErrorMsg('Microphone permission is blocked. Allow mic access or type below.');
          setOrbState('idle');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (capturedFinal.trim()) {
          void handleUserUtterance(capturedFinal.trim());
        } else if (openRef.current && !mutedRef.current && !busyRef.current) {
          setOrbState('idle');
          stopMicMeter();
          setAmplitude(0);
        }
      };

      recognitionRef.current = rec;
      setOrbState('listening');
      rec.start();
      void startMicMeter();
    } catch {
      setOrbState('idle');
    }
  }, [handleUserUtterance, startMicMeter, stopMicMeter, stopRecognition]);

  startListeningRef.current = startListening;

  useEffect(() => {
    if (open) {
      setMuted(false);
      setErrorMsg('');
      setLiveCaption('Start speaking whenever you are ready.');
      const t = window.setTimeout(() => startListening(), 200);
      return () => {
        window.clearTimeout(t);
        stopAll();
      };
    } else {
      stopAll();
    }
  }, [open, startListening, stopAll]);

  const toggleMute = () => {
    if (muted) {
      setMuted(false);
      mutedRef.current = false;
      if (!busyRef.current) startListening();
    } else {
      setMuted(true);
      mutedRef.current = true;
      stopRecognition();
      stopMicMeter();
      setAmplitude(0);
      if (orbState === 'listening') setOrbState('muted');
    }
  };

  const interruptOrToggleRecord = async () => {
    if (orbState === 'speaking' || orbState === 'thinking') {
      stopAll();
      setOrbState('idle');
      return;
    }

    if (orbState === 'listening' && !isRecordingFallback) {
      stopRecognition();
      stopMicMeter();
      setOrbState('idle');
      return;
    }

    const vs = voiceSettingsRef.current;
    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (SpeechCtor && !vs.useLocalWhisper && !isRecordingFallback) {
      setMuted(false);
      mutedRef.current = false;
      startListening();
      return;
    }

    if (isRecordingFallback && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingFallback(false);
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
        setOrbState('thinking');
        try {
          const text = await transcribeAudioBlob(blob, voiceSettingsRef.current);
          if (text) await handleUserUtterance(text);
          else setOrbState('idle');
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
          setOrbState('idle');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingFallback(true);
      setOrbState('listening');
      setLiveCaption('Listening… tap again to send.');
    } catch {
      setErrorMsg('Microphone access was denied.');
    }
  };

  if (!open) return null;

  const statusLabel =
    orbState === 'listening'
      ? 'Listening'
      : orbState === 'thinking'
        ? 'Thinking'
        : orbState === 'speaking'
          ? 'Speaking'
          : orbState === 'muted'
            ? 'Microphone muted'
            : 'Tap the orb to speak';

  const voiceLabel =
    voiceSettings.engine === 'local'
      ? 'Local OS Voice'
      : voiceSettings.engine === 'local-piper'
        ? 'Local Piper TTS'
        : voiceSettings.engine === 'openai-tts'
          ? `OpenAI Voice · ${voiceSettings.openaiVoice}`
          : voiceSettings.engine === 'gemini-expressive'
            ? `Gemini Expressive · ${voiceSettings.geminiVoice}`
            : `Gemini TTS · ${voiceSettings.geminiVoice}`;

  const engineOptions: Array<[VoiceEngine, string]> = desktop
    ? [
        ['local', 'Local Free'],
        ['local-piper', 'Local Piper'],
        ['openai-tts', 'OpenAI Voice'],
      ]
    : [
        ['gemini-lite', 'Gemini Fast TTS'],
        ['gemini-expressive', 'Expressive'],
        ['openai-tts', 'OpenAI Voice'],
        ['local', 'Local Free'],
      ];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#F8FAFC] text-slate-900 dark:bg-[#070B12] dark:text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="Skydive Live Voice Mode"
    >
      {/* Clean top bar */}
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
          <span className="font-display font-semibold text-slate-900 dark:text-white">
            OpenDive Voice
          </span>
          <span aria-hidden="true">·</span>
          <span>{PROVIDER_META[providerConfig.activeProvider].shortName}</span>
          <span aria-hidden="true">·</span>
          <span className="hidden sm:inline">{providerConfig.activeModel}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTranscript((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              showTranscript
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Captions className="h-4 w-4" />
            <span className="hidden sm:inline">Transcript</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopAll();
              onClose();
            }}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
            aria-label="Close voice mode"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main voice canvas */}
      <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6">
        <button
          type="button"
          onClick={interruptOrToggleRecord}
          className="group relative flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
          aria-label={orbState === 'speaking' ? 'Interrupt speech' : 'Start or stop listening'}
        >
          <VoiceOrb state={orbState} amplitude={amplitude} size={290} />
        </button>

        <div className="mt-4 text-center">
          <p className="font-display text-lg font-medium text-slate-900 dark:text-white">
            {statusLabel}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{voiceLabel}</p>
        </div>

        <p className="mt-5 max-w-xl text-center text-[15px] leading-relaxed text-slate-600 line-clamp-3 dark:text-slate-300">
          {liveCaption}
        </p>

        {errorMsg && (
          <p className="mt-3 max-w-md rounded-lg border border-amber-300/60 bg-amber-50 px-3.5 py-2 text-center text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/50 dark:text-amber-200">
            {errorMsg}
          </p>
        )}

        {/* Voice engine quick selector */}
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800/80">
            {engineOptions.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onUpdateVoiceSettings({ ...voiceSettings, engine: id })}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  voiceSettings.engine === id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(voiceSettings.engine === 'gemini-lite' ||
            voiceSettings.engine === 'gemini-expressive') && (
            <label className="inline-flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5" />
              <select
                value={voiceSettings.geminiVoice}
                onChange={(e) =>
                  onUpdateVoiceSettings({
                    ...voiceSettings,
                    geminiVoice: e.target.value as GeminiVoiceName,
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {GEMINI_VOICES.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} — {v.tone}
                  </option>
                ))}
              </select>
            </label>
          )}

          {voiceSettings.engine === 'openai-tts' && (
            <label className="inline-flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5" />
              <select
                value={voiceSettings.openaiVoice}
                onChange={(e) =>
                  onUpdateVoiceSettings({
                    ...voiceSettings,
                    openaiVoice: e.target.value as OpenAiVoiceName,
                  })
                }
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {OPENAI_VOICES.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} — {v.tone}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Slide-over transcript drawer */}
        {showTranscript && (
          <aside className="absolute right-4 top-2 bottom-4 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
            <h3 className="mb-3 font-display text-sm font-semibold text-slate-900 dark:text-white">
              Conversation Transcript
            </h3>
            <div className="space-y-3 text-sm">
              {messages.slice(-16).map((m) => (
                <div key={m.id}>
                  <p className="text-[11px] font-medium text-slate-400">
                    {m.role === 'user' ? 'You' : 'OpenDive'}
                  </p>
                  <p className="mt-0.5 leading-relaxed text-slate-700 dark:text-slate-200">
                    {m.content}
                  </p>
                </div>
              ))}
              {messages.length === 0 && (
                <p className="text-xs text-slate-400">
                  Your live voice transcript will appear here.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Bottom control dock */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-6 pb-8 pt-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!draftText.trim()) return;
            const next = draftText.trim();
            setDraftText('');
            void handleUserUtterance(next);
          }}
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Or type a message to hear OpenDive reply..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={!draftText.trim()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white transition-colors hover:bg-sky-700 disabled:opacity-35 cursor-pointer"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={toggleMute}
            className={`inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm font-medium transition-colors cursor-pointer ${
              muted
                ? 'bg-slate-300 text-slate-900 dark:bg-slate-700 dark:text-white'
                : 'bg-white text-slate-900 border border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700'
            }`}
          >
            {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>

          {(orbState === 'speaking' || orbState === 'thinking') && (
            <button
              type="button"
              onClick={() => {
                stopAll();
                setOrbState('idle');
              }}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-medium text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 cursor-pointer"
            >
              <Square className="h-4 w-4 fill-current" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              stopAll();
              onClose();
            }}
            className="inline-flex h-12 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
            <span>End Voice</span>
          </button>
        </div>
      </div>
    </div>
  );
}
