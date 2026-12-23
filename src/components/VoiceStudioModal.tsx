import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Play,
  Plus,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  downloadBase64Audio,
  playWavBase64,
  requestGeminiDialogueTts,
  requestGeminiTts,
  requestLocalPiperTts,
  requestOpenAiTts,
  speakLocalSpeech,
  type ActiveAudioController,
} from '../lib/audio';
import { isDesktopMode } from '../lib/runtime';
import {
  GEMINI_VOICES,
  OPENAI_VOICES,
  type GeminiVoiceName,
  type OpenAiVoiceName,
  type VoiceSettings,
} from '../types';

interface VoiceStudioModalProps {
  open: boolean;
  onClose: () => void;
  voiceSettings: VoiceSettings;
  openaiKey: string;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
}

interface DialogueTurn {
  id: string;
  speaker: string;
  voice: GeminiVoiceName;
  style: string;
  text: string;
}

const DEFAULT_DIALOGUE: DialogueTurn[] = [
  {
    id: 't1',
    speaker: 'Alex',
    voice: 'Puck',
    style: 'Warm, enthusiastic podcast host',
    text: 'Welcome back to OpenDive! <breath> Have you tried running local voice models completely offline yet?',
  },
  {
    id: 't2',
    speaker: 'Sam',
    voice: 'Kore',
    style: 'Thoughtful, relaxed co-host',
    text: 'Yes, |yeah| pairing Ollama on a laptop with natural speech feels genuinely effortless.',
  },
];

export function VoiceStudioModal({
  open,
  onClose,
  voiceSettings,
  openaiKey,
  onUpdateVoiceSettings,
}: VoiceStudioModalProps) {
  const desktop = isDesktopMode();
  const [tab, setTab] = useState<'single' | 'local-guides' | 'dialogue'>('single');
  const [sampleText, setSampleText] = useState(
    'Hey there — I am OpenDive. Whether you run a private model on your Mac or connect your favorite cloud provider, I am ready to talk.'
  );
  const [turns, setTurns] = useState<DialogueTurn[]>(DEFAULT_DIALOGUE);
  const [localVoices, setLocalVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [generating, setGenerating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [lastAudio, setLastAudio] = useState<{ base64: string; mimeType: string; name: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const controllerRef = useRef<ActiveAudioController | null>(null);

  useEffect(() => {
    if (!open || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const sync = () => {
      setLocalVoices(window.speechSynthesis.getVoices());
    };
    sync();
    window.speechSynthesis.addEventListener?.('voiceschanged', sync);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', sync);
      controllerRef.current?.stop();
    };
  }, [open]);

  if (!open) return null;

  const stopAudio = () => {
    controllerRef.current?.stop();
    controllerRef.current = null;
    setPlaying(false);
  };

  const copyCommand = (id: string, cmd: string) => {
    navigator.clipboard.writeText(cmd).catch(() => {});
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 1600);
  };

  const handleGenerateSingle = async () => {
    stopAudio();
    setErrorMsg('');
    if (!sampleText.trim()) return;

    if (voiceSettings.engine === 'local') {
      setPlaying(true);
      controllerRef.current = speakLocalSpeech(sampleText, voiceSettings, {
        onEnded: () => setPlaying(false),
      });
      return;
    }

    setGenerating(true);
    try {
      const result =
        voiceSettings.engine === 'openai-tts'
          ? await requestOpenAiTts({
              apiKey: openaiKey,
              text: sampleText,
              voice: voiceSettings.openaiVoice,
            })
          : voiceSettings.engine === 'local-piper'
            ? await requestLocalPiperTts({
                baseUrl: voiceSettings.localPiperUrl,
                text: sampleText,
              })
            : await requestGeminiTts({
                text: sampleText,
                voice: voiceSettings.geminiVoice,
                style: voiceSettings.voiceStyle,
                expressive: voiceSettings.engine === 'gemini-expressive',
              });

      const ext = result.mimeType.includes('mpeg') ? 'mp3' : 'wav';
      setLastAudio({
        base64: result.audioBase64,
        mimeType: result.mimeType,
        name: `opendive-voice.${ext}`,
      });
      setPlaying(true);
      controllerRef.current = playWavBase64(result.audioBase64, result.mimeType, {
        rate: voiceSettings.speechRate,
        onEnded: () => setPlaying(false),
        onError: (e) => {
          setPlaying(false);
          setErrorMsg(e.message);
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Speech generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateDialogue = async () => {
    stopAudio();
    setErrorMsg('');
    setGenerating(true);
    try {
      const result = await requestGeminiDialogueTts({
        turns: turns.map(({ speaker, voice, style, text }) => ({
          speaker,
          voice,
          style,
          text,
        })),
      });
      setLastAudio({
        base64: result.audioBase64,
        mimeType: result.mimeType,
        name: 'opendive-dialogue.wav',
      });
      setPlaying(true);
      controllerRef.current = playWavBase64(result.audioBase64, result.mimeType, {
        rate: voiceSettings.speechRate,
        onEnded: () => setPlaying(false),
        onError: (e) => {
          setPlaying(false);
          setErrorMsg(e.message);
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Dialogue TTS generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const engineCards = desktop
    ? [
        {
          id: 'local' as const,
          title: 'Local OS Speech',
          sub: '100% free & instant on Windows/Mac',
        },
        {
          id: 'local-piper' as const,
          title: 'Local Piper TTS',
          sub: 'Offline neural voice via localhost',
        },
        {
          id: 'openai-tts' as const,
          title: 'OpenAI Voice',
          sub: 'Uses your connected OpenAI key',
        },
      ]
    : [
        {
          id: 'gemini-lite' as const,
          title: 'Gemini Fast TTS',
          sub: 'gemini-3.8-flash-lite-tts · low latency',
        },
        {
          id: 'gemini-expressive' as const,
          title: 'Gemini Expressive',
          sub: 'gemini-3.8-flash-tts · voice direction',
        },
        {
          id: 'openai-tts' as const,
          title: 'OpenAI Voice',
          sub: 'Optional · uses your OpenAI key',
        },
        {
          id: 'local' as const,
          title: 'Local OS Speech',
          sub: '100% free & offline on device',
        },
      ];

  const CommandBox = ({ id, cmd }: { id: string; cmd: string }) => (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
      <span className="overflow-x-auto whitespace-nowrap">{cmd}</span>
      <button
        type="button"
        onClick={() => copyCommand(id, cmd)}
        className="shrink-0 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        aria-label="Copy command"
      >
        {copiedCmd === id ? <Check className="h-3.5 w-3.5 text-sky-500" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Voice Studio"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Voice Studio
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {desktop
                ? 'Use free OS speech, connect offline Whisper/Piper servers, or enable OpenAI Voice.'
                : 'Choose Gemini TTS, free local OS speech, local Whisper/Piper, or OpenAI Voice.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopAudio();
              onClose();
            }}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
            aria-label="Close voice studio"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode segmented control */}
        <div className="border-b border-slate-200 px-6 py-3 dark:border-slate-800">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'single'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Voice Playback
            </button>
            <button
              type="button"
              onClick={() => setTab('local-guides')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                tab === 'local-guides'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Whisper & Piper Guides
            </button>
            {!desktop && (
              <button
                type="button"
                onClick={() => setTab('dialogue')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'dialogue'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Two-Speaker Dialogue
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {tab === 'single' && (
            <>
              <div>
                <label className="mb-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Voice engine
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {engineCards.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateVoiceSettings({ ...voiceSettings, engine: item.id })}
                      className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                        voiceSettings.engine === item.id
                          ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/35'
                          : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-sm font-medium text-slate-900 dark:text-white">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {(voiceSettings.engine === 'gemini-lite' ||
                voiceSettings.engine === 'gemini-expressive') && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Voice persona
                    </label>
                    <select
                      value={voiceSettings.geminiVoice}
                      onChange={(e) =>
                        onUpdateVoiceSettings({
                          ...voiceSettings,
                          geminiVoice: e.target.value as GeminiVoiceName,
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      {GEMINI_VOICES.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.name} — {v.tone}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Speaking style direction
                    </label>
                    <input
                      type="text"
                      value={voiceSettings.voiceStyle}
                      onChange={(e) =>
                        onUpdateVoiceSettings({
                          ...voiceSettings,
                          voiceStyle: e.target.value,
                        })
                      }
                      placeholder="Warm, calm conversational assistant"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                </div>
              )}

              {voiceSettings.engine === 'openai-tts' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    OpenAI voice persona
                  </label>
                  <select
                    value={voiceSettings.openaiVoice}
                    onChange={(e) =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        openaiVoice: e.target.value as OpenAiVoiceName,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {OPENAI_VOICES.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} — {v.tone}
                      </option>
                    ))}
                  </select>
                  {!openaiKey.trim() && (
                    <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                      Add your OpenAI key inside Providers & Models to enable OpenAI Voice.
                    </p>
                  )}
                </div>
              )}

              {voiceSettings.engine === 'local-piper' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Local Piper HTTP endpoint
                  </label>
                  <input
                    type="text"
                    value={voiceSettings.localPiperUrl}
                    onChange={(e) =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        localPiperUrl: e.target.value,
                      })
                    }
                    placeholder="http://localhost:5000"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}

              {voiceSettings.engine === 'local' && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Installed system voice
                  </label>
                  <select
                    value={voiceSettings.localVoiceURI}
                    onChange={(e) =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        localVoiceURI: e.target.value,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="">System default voice</option>
                    {localVoices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Playback speed
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {voiceSettings.speechRate.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.4}
                  step={0.05}
                  value={voiceSettings.speechRate}
                  onChange={(e) =>
                    onUpdateVoiceSettings({
                      ...voiceSettings,
                      speechRate: Number(e.target.value),
                    })
                  }
                  className="w-full accent-sky-600"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Preview script
                </label>
                <textarea
                  rows={3}
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  className="w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </>
          )}

          {tab === 'local-guides' && (
            <div className="space-y-5">
              {/* Local Whisper STT */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Local Whisper (Offline Speech-to-Text)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Optional free offline transcription using any OpenAI-compatible local Whisper server (such as faster-whisper-server or whisper.cpp).
                    </p>
                  </div>
                  <label className="inline-flex shrink-0 items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={voiceSettings.useLocalWhisper}
                      onChange={(e) =>
                        onUpdateVoiceSettings({
                          ...voiceSettings,
                          useLocalWhisper: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-sky-600"
                    />
                    <span>Enable</span>
                  </label>
                </div>

                <input
                  type="text"
                  value={voiceSettings.localWhisperUrl}
                  onChange={(e) =>
                    onUpdateVoiceSettings({ ...voiceSettings, localWhisperUrl: e.target.value })
                  }
                  placeholder="http://localhost:8000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />

                <CommandBox
                  id="whisper-run"
                  cmd="uvx --from faster-whisper-server faster-whisper-server --host 127.0.0.1 --port 8000"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Leave this disabled to use your browser or OS built-in speech recognition with zero installs.
                </p>
              </div>

              {/* Local Piper TTS */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3 dark:border-slate-800">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      Local Piper (Offline Neural Text-to-Speech)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Run fast, natural offline neural voices on CPU with zero API costs and connect them directly via localhost.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateVoiceSettings({ ...voiceSettings, engine: 'local-piper' })
                    }
                    className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                      voiceSettings.engine === 'local-piper'
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {voiceSettings.engine === 'local-piper' ? 'Active' : 'Use Piper'}
                  </button>
                </div>

                <input
                  type="text"
                  value={voiceSettings.localPiperUrl}
                  onChange={(e) =>
                    onUpdateVoiceSettings({ ...voiceSettings, localPiperUrl: e.target.value })
                  }
                  placeholder="http://localhost:5000"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />

                <CommandBox
                  id="piper-install"
                  cmd="pip install piper-tts flask && python -m piper.http_server -m en_US-lessac-medium"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Accepts POST JSON <span className="font-mono">{'{ "text": "..." }'}</span> on localhost and returns WAV audio.
                </p>
              </div>
            </div>
          )}

          {tab === 'dialogue' && !desktop && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Powered by <span className="font-mono text-slate-700 dark:text-slate-200">gemini-3.8-flash-tts</span>.
                Supports natural cues like <span className="font-mono">|yeah|</span>,{' '}
                <span className="font-mono">|mhm|</span>, <span className="font-mono">&lt;breath&gt;</span>, and{' '}
                <span className="font-mono">&lt;laugh&gt;</span>.
              </p>

              <div className="space-y-3">
                {turns.map((turn, idx) => (
                  <div
                    key={turn.id}
                    className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                  >
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={turn.speaker}
                        onChange={(e) =>
                          setTurns((prev) =>
                            prev.map((t) =>
                              t.id === turn.id ? { ...t, speaker: e.target.value } : t
                            )
                          )
                        }
                        className="w-28 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        placeholder="Speaker"
                      />
                      <select
                        value={turn.voice}
                        onChange={(e) =>
                          setTurns((prev) =>
                            prev.map((t) =>
                              t.id === turn.id
                                ? { ...t, voice: e.target.value as GeminiVoiceName }
                                : t
                            )
                          )
                        }
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      >
                        {GEMINI_VOICES.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={turn.style}
                        onChange={(e) =>
                          setTurns((prev) =>
                            prev.map((t) =>
                              t.id === turn.id ? { ...t, style: e.target.value } : t
                            )
                          )
                        }
                        className="min-w-[140px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                        placeholder="Voice style"
                      />
                      {turns.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setTurns((prev) => prev.filter((t) => t.id !== turn.id))
                          }
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 cursor-pointer"
                          aria-label={`Remove line ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      value={turn.text}
                      onChange={(e) =>
                        setTurns((prev) =>
                          prev.map((t) =>
                            t.id === turn.id ? { ...t, text: e.target.value } : t
                          )
                        )
                      }
                      className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() =>
                  setTurns((prev) => [
                    ...prev,
                    {
                      id: `t-${Date.now()}`,
                      speaker: prev.length % 2 === 0 ? 'Alex' : 'Sam',
                      voice: prev.length % 2 === 0 ? 'Puck' : 'Kore',
                      style: 'Natural conversational tone',
                      text: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add dialogue line</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-300">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Volume2 className="h-4 w-4" />
            <span>
              {lastAudio ? 'Audio ready to download' : 'Local & cloud voice playback'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {lastAudio && tab !== 'local-guides' && (
              <button
                type="button"
                onClick={() =>
                  downloadBase64Audio(lastAudio.base64, lastAudio.name, lastAudio.mimeType)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download Audio</span>
              </button>
            )}

            {tab !== 'local-guides' ? (
              playing ? (
                <button
                  type="button"
                  onClick={stopAudio}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={generating}
                  onClick={tab === 'single' ? handleGenerateSingle : handleGenerateDialogue}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  )}
                  <span>{generating ? 'Synthesizing…' : 'Generate & Play'}</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
