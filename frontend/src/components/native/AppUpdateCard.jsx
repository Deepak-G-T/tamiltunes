import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, History, Loader2, RefreshCw } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
import { isNativeApp } from '../../lib/platform';
import { describeLastChecked, formatUpdateStatus, isMandatoryUpdate, updateErrorMessage } from '../../lib/appUpdate';
import { RELEASE_CHANNEL } from '../../config/app';
import { consumePendingUpdateOpen, getInstalled, runUpdateCheck, subscribeOpenUpdateSheet } from '../../lib/updater';
import { useUpdateState } from '../../lib/updateState';
import UpdateSheet from './UpdateSheet';

/** Profile: "Version 1.0.x", "Check for updates", and collapsible local Update History. Only inside the Android app. */
const AppUpdateCardInner = () => {
  const { showToast } = useAudio();
  const saved = useUpdateState();
  const [installed, setInstalled] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkedStatus, setCheckedStatus] = useState(''); // '' | 'latest' | 'available' | 'error'
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    getInstalled().then(setInstalled).catch(() => {});
    consumePendingUpdateOpen().then((open) => { if (open) setSheet(true); });
    return subscribeOpenUpdateSheet(() => setSheet(true));
  }, []);

  const installedCode = installed?.versionCode ?? saved.installedCode ?? 0;
  const sameChannel = !saved.channel || saved.channel === RELEASE_CHANNEL;
  const latest = sameChannel && saved.latest && saved.latest.versionCode > installedCode ? saved.latest : null;
  const required = Boolean(latest && isMandatoryUpdate(installedCode, latest));
  const history = Array.isArray(saved.history) ? saved.history : [];

  const check = async () => {
    if (checking) return;
    setChecking(true); setError('');
    try {
      const r = await runUpdateCheck();
      setInstalled(r.installed);
      if (r.state === 'available') {
        setCheckedStatus('available');
        setSheet(true);
      } else {
        setCheckedStatus('latest');
        showToast?.("You're on the latest version");
      }
    } catch (e) {
      setCheckedStatus('error');
      setError(updateErrorMessage(e.code));
    } finally {
      setChecking(false);
    }
  };

  return (
    <section aria-label="App version" data-testid="app-update-card" className="mt-4 rounded-xl bg-black/30 border border-white/5 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white" data-testid="app-version">Version {installed?.versionName || '…'}</p>
          <p className="text-xs text-zinc-400" data-testid="update-last-checked">{describeLastChecked(saved.lastChecked)}</p>
        </div>
        <button type="button" onClick={check} disabled={checking} data-testid="check-updates"
          className="press inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex-shrink-0 disabled:opacity-60">
          {checking ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
      </div>
      {latest && !checking && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#E11D48]/10 border border-[#E11D48]/30 px-3 py-2">
          <div className="text-xs text-zinc-200 space-y-0.5 min-w-0">
            <p className="font-semibold text-rose-300" data-testid="update-available">
              {required ? 'Required update available' : 'Optional update available'}
            </p>
            <p className="text-zinc-400">
              Installed version: {installed?.versionName || saved.installedName || '…'} · Latest version: {latest.versionName}
            </p>
          </div>
          <button type="button" onClick={() => setSheet(true)} data-testid="open-update-sheet"
            className="press px-3 py-1.5 rounded-full bg-[#E11D48] hover:bg-rose-500 text-white text-xs font-bold">
            Update now
          </button>
        </div>
      )}
      {checkedStatus === 'latest' && !latest && !error && !checking && (
        <p data-testid="update-up-to-date" className="mt-2 text-xs text-emerald-400">You&apos;re on the latest version</p>
      )}
      {error && (
        <div role="alert" data-testid="update-check-error" className="mt-2 flex items-center justify-between gap-2 text-xs text-rose-400">
          <span>{error}</span>
          <button type="button" onClick={check} disabled={checking} data-testid="retry-update-check"
            className="underline font-semibold text-rose-300 hover:text-white flex-shrink-0">
            Retry
          </button>
        </div>
      )}
      <div className="mt-3 pt-2.5 border-t border-white/5">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          data-testid="toggle-update-history"
          aria-expanded={showHistory}
          className="w-full flex items-center justify-between text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          <span className="inline-flex items-center gap-1.5">
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            Update history
          </span>
          {showHistory ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
        </button>
        {showHistory && (
          <div className="mt-2 space-y-2 text-xs" data-testid="update-history-panel">
            <div className="grid grid-cols-2 gap-2 text-[11px] bg-white/[0.03] rounded-lg p-2">
              <div>
                <p className="text-zinc-500">Installed</p>
                <p className="text-zinc-200 font-medium">{installed?.versionName || saved.installedName || '—'}{installedCode ? ` (${installedCode})` : ''}</p>
              </div>
              <div>
                <p className="text-zinc-500">Latest known</p>
                <p className="text-zinc-200 font-medium">{latest ? `${latest.versionName} (${latest.versionCode})` : (installed?.versionName || '—')}</p>
              </div>
            </div>
            {latest?.changelog?.length > 0 && (
              <div className="text-[11px] text-zinc-400">
                <p className="text-zinc-500 mb-1">Release notes ({latest.versionName})</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {latest.changelog.slice(0, 5).map((line, i) => <li key={i}>{line.replace(/^[-*]\s*/, '')}</li>)}
                </ul>
              </div>
            )}
            {history.length === 0 ? (
              <p className="text-[11px] text-zinc-500">No update activity recorded yet.</p>
            ) : (
              <ul className="space-y-1 max-h-36 overflow-y-auto" data-testid="update-history-list">
                {history.map((item, idx) => (
                  <li key={`${item.timestamp}-${idx}`} className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-white/[0.04] last:border-0">
                    <span className="text-zinc-300 truncate">
                      {item.versionName ? `v${item.versionName}` : 'Check'} · {formatUpdateStatus(item.status)}
                    </span>
                    <span className="text-zinc-500 flex-shrink-0">{describeLastChecked(item.timestamp)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <UpdateSheet open={sheet} onClose={() => setSheet(false)} info={latest} installedName={installed?.versionName} installedCode={installedCode} />
    </section>
  );
};

/** Nothing at all on the website and the PWA: the inner card (and its plugin calls) only exists inside the Android app. */
const AppUpdateCard = () => (isNativeApp() ? <AppUpdateCardInner /> : null);

export default AppUpdateCard;
