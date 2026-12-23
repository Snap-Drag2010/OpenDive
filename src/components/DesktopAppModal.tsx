import { useState } from 'react';
import { Check, Copy, Download, Monitor, X } from 'lucide-react';

interface DesktopAppModalProps {
  open: boolean;
  onClose: () => void;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
}

const APP_ICON_URL = '/src/assets/images/opendive_app_icon_1797979203871.jpg';
const BANNER_URL = '/src/assets/images/desktop_preview_banner_1797979204354.jpg';

const DESKTOP_README = `# OpenDive Desktop — Windows & macOS Setup Guide

Run a free ChatGPT Skydive-style AI chat and live voice app on Windows and macOS using local models (Ollama / LM Studio) or connected cloud providers (OpenAI, Claude, OpenRouter).

## 1. Install Free Local Models (Ollama)
- macOS: \`brew install ollama && ollama pull llama3.2\`
- Windows: \`winget install Ollama.Ollama && ollama pull llama3.2\`

## 2. Run as a Native Desktop App (Electron)
This repository already includes:
- \`electron/main.cjs\` & \`electron/preload.cjs\`
- \`electron-builder.yml\` (macOS .dmg/.zip & Windows .exe/portable)
- \`.github/workflows/desktop-release.yml\` (automated GitHub Releases build)

Run locally:
\`\`\`bash
npm install
npm install --save-dev electron electron-builder
npm run build
npm run desktop:dev
\`\`\`

Build installers for Windows & macOS:
\`\`\`bash
npm run desktop:build
\`\`\`

## 3. Publish Free Downloads via GitHub Releases
Push your repo to GitHub and create a version tag:
\`\`\`bash
git tag v1.0.0
git push origin v1.0.0
\`\`\`
GitHub Actions will automatically compile Windows (\`.exe\`) and macOS (\`.dmg\`) installers and attach them to your GitHub Releases page for anyone to download free.
`;

export function DesktopAppModal({
  open,
  onClose,
  canInstallPwa,
  onInstallPwa,
}: DesktopAppModalProps) {
  const [osTab, setOsTab] = useState<'mac' | 'win' | 'github'>('mac');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const downloadGuide = () => {
    const blob = new Blob([DESKTOP_README], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'OpenDive-Desktop-Setup.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const CommandRow = ({ id, cmd }: { id: string; cmd: string }) => (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
      <span className="overflow-x-auto whitespace-nowrap">{cmd}</span>
      <button
        type="button"
        onClick={() => copyText(id, cmd)}
        className="shrink-0 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        aria-label={`Copy command ${cmd}`}
      >
        {copiedKey === id ? (
          <Check className="h-3.5 w-3.5 text-sky-500" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Get OpenDive Desktop App"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Hero banner */}
        <div className="relative h-36 w-full overflow-hidden bg-gradient-to-br from-sky-500 to-sky-800">
          <img
            src={BANNER_URL}
            alt="Open sky horizon"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/45 text-white backdrop-blur transition-colors hover:bg-slate-950/70 cursor-pointer"
            aria-label="Close desktop app modal"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="absolute bottom-4 left-6 flex items-center gap-3.5">
            <img
              src={APP_ICON_URL}
              alt="OpenDive icon"
              referrerPolicy="no-referrer"
              className="h-12 w-12 rounded-xl border border-white/25 object-cover shadow-md"
            />
            <div className="text-white">
              <h2 className="font-display text-lg font-semibold leading-tight">
                OpenDive for Windows & macOS
              </h2>
              <p className="text-xs text-sky-100/90">
                Free open-source desktop packaging ready for GitHub Releases
              </p>
            </div>
          </div>
        </div>

        {/* OS Tabs */}
        <div className="border-b border-slate-200 px-6 py-3 dark:border-slate-800">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {[
              ['mac', 'macOS'],
              ['win', 'Windows'],
              ['github', 'GitHub Releases'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setOsTab(id as 'mac' | 'win' | 'github')}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  osTab === id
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
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 text-sm">
          {osTab === 'mac' && (
            <>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Includes native Apple Silicon (<span className="font-mono">arm64</span>) and Intel (<span className="font-mono">x64</span>) <span className="font-mono">.dmg</span> build configuration inside <span className="font-mono">electron-builder.yml</span>.
              </p>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  1. Install free local AI (Ollama)
                </p>
                <CommandRow id="mac-ollama" cmd="brew install ollama && ollama pull llama3.2" />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  2. Build the macOS app from source
                </p>
                <CommandRow
                  id="mac-build"
                  cmd="npm install && npm install -D electron electron-builder && npm run desktop:build:mac"
                />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">First launch (unsigned free build):</strong> Right-click <span className="font-mono">OpenDive.app</span> → <strong>Open</strong>, or run <span className="font-mono">xattr -cr /Applications/OpenDive.app</span> once in Terminal.
              </div>
            </>
          )}

          {osTab === 'win' && (
            <>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Configured for both standard Windows installer (<span className="font-mono">nsis</span>) and zero-install portable <span className="font-mono">.exe</span> executables.
              </p>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  1. Install free local AI (Ollama)
                </p>
                <CommandRow id="win-ollama" cmd="winget install Ollama.Ollama && ollama pull llama3.2" />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  2. Build the Windows .exe installer
                </p>
                <CommandRow
                  id="win-build"
                  cmd="npm install && npm install -D electron electron-builder && npm run desktop:build:win"
                />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">First launch (unsigned free build):</strong> If Windows SmartScreen appears, click <strong>More info</strong> → <strong>Run anyway</strong>.
              </div>
            </>
          )}

          {osTab === 'github' && (
            <>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Push this project to your GitHub repository. The included workflow (<span className="font-mono">.github/workflows/desktop-release.yml</span>) automatically builds unsigned Windows and macOS installers and publishes them to GitHub Releases whenever you push a tag.
              </p>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  Trigger automatic Windows & macOS release builds
                </p>
                <CommandRow id="gh-tag" cmd="git tag v1.0.0 && git push origin v1.0.0" />
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                Release kit included: <span className="font-mono">README.md</span>,{' '}
                <span className="font-mono">LICENSE</span>,{' '}
                <span className="font-mono">build/icon.png</span>,{' '}
                <span className="font-mono">electron/main.cjs</span>,{' '}
                <span className="font-mono">electron/preload.cjs</span>,{' '}
                <span className="font-mono">electron-builder.yml</span>, and{' '}
                <span className="font-mono">.github/workflows/desktop-release.yml</span>.
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-800">
          {canInstallPwa ? (
            <button
              type="button"
              onClick={onInstallPwa}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Monitor className="h-3.5 w-3.5" />
              <span>Install Web App</span>
            </button>
          ) : (
            <span className="text-xs text-slate-500">MIT-friendly desktop config included</span>
          )}

          <button
            type="button"
            onClick={downloadGuide}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download Setup Guide</span>
          </button>
        </div>
      </div>
    </div>
  );
}
