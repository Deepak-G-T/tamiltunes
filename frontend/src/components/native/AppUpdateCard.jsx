import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
import { isNativeApp } from '../../lib/platform';
import { describeLastChecked, isMandatoryUpdate, updateErrorMessage } from '../../lib/appUpdate';
import { RELEASE_CHANNEL } from '../../config/app';
import { getInstalled, runUpdateCheck } from '../../lib/updater';
import { useUpdateState } from '../../lib/updateState';
import UpdateSheet from './UpdateSheet';

/** Profile: "Version 1.0.0" and a "Check for updates" button. Only inside the Android app (nothing on the website or the PWA). */
const AppUpdateCardInner = () => {
  const { showToast } = useAudio();
  const saved = useUpdateState();
  const [installed, setInstalled] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkedStatus, setCheckedStatus] = useState(''); // '' | 'latest' | 'available' | 'error'
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(false);

  useEffect(() => { getInstalled().then(setInstalled).catch(() => {}); }, []);

  const installedCode = installed?.versionCode ?? saved.installedCode ?? 0;
  const sameChannel = !saved.channel || saved.channel === RELEASE_CHANNEL;
  const latest = sameChannel && saved.latest && saved.latest.versionCode > installedCode ? saved.latest : null;
  const required = Boolean(latest && isMandatoryUpdate(installedCode, latest));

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
    <section aria-label="App version" data-testid="app-update-card" className="mt-4 rounded-xl bg-black/30 px-4 py-3">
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
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-500/10 border border-brand-500/30 px-3 py-2">
          <div className="text-xs text-zinc-200 space-y-0.5">
            <p className="font-semibold text-brand-300" data-testid="update-available">
              {required ? 'Required update available' : 'Optional update available'}
            </p>
            <p className="text-zinc-400">
              Installed version: {installed?.versionName || saved.installedName || '…'} · Latest version: {latest.versionName}
            </p>
          </div>
          <button type="button" onClick={() => setSheet(true)} data-testid="open-update-sheet"
            className="press px-3 py-1.5 rounded-full bg-brand-500 text-black text-xs font-bold">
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
      <UpdateSheet open={sheet} onClose={() => setSheet(false)} info={latest} installedName={installed?.versionName} installedCode={installedCode} />
    </section>
  );
};

/** Nothing at all on the website and the PWA: the inner card (and its plugin calls) only exists inside the Android app. */
const AppUpdateCard = () => (isNativeApp() ? <AppUpdateCardInner /> : null);

export default AppUpdateCard;
