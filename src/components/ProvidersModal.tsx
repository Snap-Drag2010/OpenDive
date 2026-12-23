import { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Laptop,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { detectLmStudioModels, detectOllamaModels } from '../lib/providers';
import { isDesktopMode } from '../lib/runtime';
import { PROVIDER_META, type ProviderConfig, type ProviderId } from '../types';

interface ProvidersModalProps {
  open: boolean;
  onClose: () => void;
  config: ProviderConfig;
  onUpdateConfig: (next: ProviderConfig) => void;
}

export function ProvidersModal({
  open,
  onClose,
  config,
  onUpdateConfig,
}: ProvidersModalProps) {
  const desktop = isDesktopMode();
  const [section, setSection] = useState<'local' | 'cloud' | 'prompt'>('local');
  const [ollamaStatus, setOllamaStatus] = useState<string>('');
  const [lmStatus, setLmStatus] = useState<string>('');
  const [loadingOllama, setLoadingOllama] = useState(false);
  const [loadingLm, setLoadingLm] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  if (!open) return null;

  const copyCommand = (cmd: string) => {
    navigator.clipboard.writeText(cmd).catch(() => {});
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 1600);
  };

  const selectProvider = (provider: ProviderId, model?: string) => {
    const fallbackModel =
      provider === 'ollama'
        ? config.ollamaModels[0] || 'llama3.2'
        : provider === 'lmstudio'
          ? config.lmstudioModels[0] || 'local-model'
          : provider === 'openai'
            ? config.openaiModel
            : provider === 'anthropic'
              ? config.anthropicModel
              : provider === 'openrouter'
                ? config.openrouterModel
                : 'gemini-helium';

    onUpdateConfig({
      ...config,
      activeProvider: provider,
      activeModel: model || fallbackModel,
    });
  };

  const scanOllama = async () => {
    setLoadingOllama(true);
    setOllamaStatus('');
    try {
      const models = await detectOllamaModels(config.ollamaUrl);
      onUpdateConfig({
        ...config,
        ollamaModels: models,
      });
      setOllamaStatus(
        models.length > 0
          ? `Found ${models.length} local model${models.length === 1 ? '' : 's'}.`
          : 'Connected to Ollama, but no models are pulled yet.'
      );
    } catch (err) {
      setOllamaStatus(err instanceof Error ? err.message : 'Could not reach Ollama.');
    } finally {
      setLoadingOllama(false);
    }
  };

  const scanLmStudio = async () => {
    setLoadingLm(true);
    setLmStatus('');
    try {
      const models = await detectLmStudioModels(config.lmstudioUrl);
      onUpdateConfig({
        ...config,
        lmstudioModels: models,
      });
      setLmStatus(
        models.length > 0
          ? `Found ${models.length} loaded model${models.length === 1 ? '' : 's'}.`
          : 'Connected to LM Studio, load a model inside the app to start.'
      );
    } catch (err) {
      setLmStatus(err instanceof Error ? err.message : 'Could not reach LM Studio.');
    } finally {
      setLoadingLm(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Providers and Local Models"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              Providers & Local Models
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Run free local models on your device or connect external providers like OpenAI and Claude.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
            aria-label="Close providers modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation tabs */}
        <div className="border-b border-slate-200 px-6 py-3 dark:border-slate-800">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {[
              ['local', 'Local Models (Free)'],
              ['cloud', desktop ? 'Connected Providers' : 'Built-in & Connected'],
              ['prompt', 'System Instructions'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id as 'local' | 'cloud' | 'prompt')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  section === id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {section === 'local' && (
            <>
              {/* Ollama */}
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <Laptop className="mt-0.5 h-5 w-5 text-sky-600 dark:text-sky-400" />
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Ollama
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Direct loopback connection. Free, private, zero cloud calls.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectProvider('ollama')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      config.activeProvider === 'ollama'
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {config.activeProvider === 'ollama' ? 'Active' : 'Use Ollama'}
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={config.ollamaUrl}
                    onChange={(e) => onUpdateConfig({ ...config, ollamaUrl: e.target.value })}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    placeholder="http://localhost:11434"
                  />
                  <button
                    type="button"
                    disabled={loadingOllama}
                    onClick={scanOllama}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {loadingOllama ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Detect models</span>
                  </button>
                </div>

                {ollamaStatus && (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{ollamaStatus}</p>
                )}

                {config.ollamaModels.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {config.ollamaModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => selectProvider('ollama', m)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                          config.activeProvider === 'ollama' && config.activeModel === m
                            ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                  <span className="truncate">ollama pull llama3.2</span>
                  <button
                    type="button"
                    onClick={() => copyCommand('ollama pull llama3.2')}
                    className="ml-2 inline-flex shrink-0 items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {copiedCmd === 'ollama pull llama3.2' ? (
                      <Check className="h-3.5 w-3.5 text-sky-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* LM Studio */}
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <Laptop className="mt-0.5 h-5 w-5 text-slate-600 dark:text-slate-400" />
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        LM Studio
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Connect to the local OpenAI-compatible server inside LM Studio or llama.cpp.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectProvider('lmstudio')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      config.activeProvider === 'lmstudio'
                        ? 'bg-sky-600 text-white'
                        : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {config.activeProvider === 'lmstudio' ? 'Active' : 'Use LM Studio'}
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={config.lmstudioUrl}
                    onChange={(e) => onUpdateConfig({ ...config, lmstudioUrl: e.target.value })}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    placeholder="http://localhost:1234"
                  />
                  <button
                    type="button"
                    disabled={loadingLm}
                    onClick={scanLmStudio}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {loadingLm ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>Detect models</span>
                  </button>
                </div>

                {lmStatus && (
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{lmStatus}</p>
                )}

                {config.lmstudioModels.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {config.lmstudioModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => selectProvider('lmstudio', m)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                          config.activeProvider === 'lmstudio' && config.activeModel === m
                            ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {section === 'cloud' && (
            <div className="space-y-4">
              {/* Built-in Gemini shown only when hosted web backend is active (NO key input field) */}
              {!desktop && (
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        {PROVIDER_META.gemini.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Ready to use right away with no extra setup. Includes multimodal chat and Gemini TTS voice output.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectProvider('gemini', 'gemini-helium')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        config.activeProvider === 'gemini'
                          ? 'bg-sky-600 text-white'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {config.activeProvider === 'gemini' ? 'Active' : 'Use Gemini'}
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {PROVIDER_META.gemini.defaultModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => selectProvider('gemini', m)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-xs cursor-pointer ${
                          config.activeProvider === 'gemini' && config.activeModel === m
                            ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Optional external connected providers */}
              {(
                [
                  {
                    id: 'openai' as const,
                    keyField: 'openaiKey' as const,
                    modelField: 'openaiModel' as const,
                    placeholder: 'sk-...',
                  },
                  {
                    id: 'anthropic' as const,
                    keyField: 'anthropicKey' as const,
                    modelField: 'anthropicModel' as const,
                    placeholder: 'sk-ant-...',
                  },
                  {
                    id: 'openrouter' as const,
                    keyField: 'openrouterKey' as const,
                    modelField: 'openrouterModel' as const,
                    placeholder: 'sk-or-...',
                  },
                ]
              ).map((entry) => {
                const meta = PROVIDER_META[entry.id];
                const isActive = config.activeProvider === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <KeyRound className="mt-0.5 h-4 w-4 text-slate-400" />
                        <div>
                          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                            {meta.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {meta.description}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectProvider(entry.id, config[entry.modelField])}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          isActive
                            ? 'bg-sky-600 text-white'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isActive ? 'Active' : 'Use'}
                      </button>
                    </div>

                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <input
                        type="password"
                        autoComplete="off"
                        value={config[entry.keyField]}
                        onChange={(e) =>
                          onUpdateConfig({ ...config, [entry.keyField]: e.target.value })
                        }
                        placeholder={`Optional key (${entry.placeholder})`}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                      <select
                        value={config[entry.modelField]}
                        onChange={(e) => {
                          const model = e.target.value;
                          onUpdateConfig({
                            ...config,
                            [entry.modelField]: model,
                            ...(isActive ? { activeModel: model } : {}),
                          });
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      >
                        {meta.defaultModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}

              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                External provider keys stay inside your browser storage and are forwarded per request without being saved or logged on the server.
              </p>
            </div>
          )}

          {section === 'prompt' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                System instructions (applies to chat and voice mode)
              </label>
              <textarea
                rows={6}
                value={config.systemPrompt}
                onChange={(e) => onUpdateConfig({ ...config, systemPrompt: e.target.value })}
                className="w-full resize-none rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 px-6 py-3.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            Active: <strong className="text-slate-800 dark:text-slate-200">{PROVIDER_META[config.activeProvider].shortName}</strong> ·{' '}
            <span className="font-mono">{config.activeModel}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
