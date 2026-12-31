import React, { useRef, useState } from 'react';
import { Download, Loader2, ShieldCheck, X } from 'lucide-react';
import BottomSheet from '../common/BottomSheet';
import { canDownloadDirectly, cancelDownload, cleanupDownloads, downloadUpdate, installUpdate, openStagingDownload } from '../../lib/updater';
import { formatBytes, isMandatoryUpdate, updateErrorMessage } from '../../lib/appUpdate';
import { recordUpdateEvent } from '../../lib/updateState';

/** The "new version" sheet: changelog, Update now / Later, live progress + SHA-256 verification status, cancel/retry, then Android's installer opens. */
const UpdateSheetInner = ({ open, onClose, info, installedName, installedCode = 0 }) => {
  const mandatory = isMandatoryUpdate(installedCode, info);
  const [phase, setPhase] = useState('idle'); // idle | downloading | verifying | downloaded | error
  const [installerOpened, setInstallerOpened] = useState(false);
  const [progress, setProgress] = useState({ received: 0, total: 0, phase: 'downloading' });
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const busy = useRef(false);

  const handleCancelDownload = () => {
    cancelDownload();
    cleanupDownloads();
    setPhase('idle');
    setProgress({ received: 0, total: 0, phase: 'downloading' });
    setError('');
    recordUpdateEvent({
      versionName: info.versionName,
      versionCode: info.versionCode,
      status: 'cancelled',
      mandatory,
      channel: info.channel || 'production',
    });
  };

  const close = () => {
    if (mandatory) return; // Mandatory updates cannot be dismissed
    if (phase === 'downloading' || phase === 'verifying') cancelDownload();
    cleanupDownloads(); // Later / closing deletes anything downloaded
    onClose();
  };

  const install = async () => {
    try {
      await installUpdate();
      setInstallerOpened(true);
      setNote("Android's installer is open. If you cancelled it, tap Install again.");
      setPhase('downloaded');
      recordUpdateEvent({
        versionName: info.versionName,
        versionCode: info.versionCode,
        status: 'install_opened',
        mandatory,
        channel: info.channel || 'production',
      });
    } catch (e) {
      setPhase('downloaded');
      if (e?.code === 'cancelled') {
        setError('');
        return;
      }
      setError(updateErrorMessage(e.code));
      recordUpdateEvent({
        versionName: info.versionName,
        versionCode: info.versionCode,
        status: 'failed',
        mandatory,
        channel: info.channel || 'production',
        errorCode: e?.code || 'failed',
      });
    }
  };

  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    setError(''); setNote('');
    try {
      if (info?.channel === 'staging' && !canDownloadDirectly(info)) {
        openStagingDownload(info);
        setNote('Opened GitHub Actions. Sign in to GitHub, download the artifact ZIP, extract app-release.apk, and install it.');
        return;
      }
      if (phase !== 'downloaded') {
        setPhase('downloading');
        await downloadUpdate(info, (p) => {
          setProgress(p);
          if (p?.phase === 'verifying') setPhase('verifying');
        });
        setPhase('downloaded');
        recordUpdateEvent({
          versionName: info.versionName,
          versionCode: info.versionCode,
          status: 'downloaded',
          mandatory,
          channel: info.channel || 'production',
        });
      }
      await install();
    } catch (e) {
      if (e?.code === 'cancelled') {
        setPhase((p) => (p === 'downloaded' ? 'downloaded' : 'idle'));
        setError('');
        recordUpdateEvent({
          versionName: info.versionName,
          versionCode: info.versionCode,
          status: 'cancelled',
          mandatory,
          channel: info.channel || 'production',
        });
        return;
      }
      setPhase('error');
      setError(updateErrorMessage(e.code));
      recordUpdateEvent({
        versionName: info.versionName,
        versionCode: info.versionCode,
        status: 'failed',
        mandatory,
        channel: info.channel || 'production',
        errorCode: e?.code || 'failed',
      });
    } finally {
      busy.current = false;
    }
  };

  const activeTransfer = phase === 'downloading' || phase === 'verifying';
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : 0;
  return (
    <BottomSheet open={open} onClose={close} dismissible={!mandatory} title={`Version ${info.versionName} is available`} subtitle={installedName ? `You have version ${installedName}` : undefined} testId="update-sheet"
      footer={(
        <div className="flex gap-2">
          {phase === 'downloading' && (
            <button type="button" onClick={handleCancelDownload} data-testid="update-cancel-download"
              className="press flex-1 py-3 rounded-full bg-white/10 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5">
              <X className="w-4 h-4" aria-hidden="true" />
              Cancel
            </button>
          )}
          {!mandatory && phase !== 'downloading' && (
            <button type="button" onClick={close} data-testid="update-later" className="press flex-1 py-3 rounded-full bg-white/10 text-white text-sm font-semibold">Later</button>
          )}
          <button type="button" onClick={start} disabled={activeTransfer} data-testid="update-now"
            className="press flex-1 py-3 rounded-full bg-[#E11D48] hover:bg-rose-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60">
            {activeTransfer ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
            {phase === 'verifying' ? 'Verifying…' : phase === 'downloading' ? 'Downloading…' : installerOpened ? 'Install again' : phase === 'downloaded' ? 'Install now' : phase === 'error' ? 'Retry update' : 'Update now'}
          </button>
        </div>
      )}>
      <div className="space-y-3">
        {info.changelog?.length > 0 && (
          <div>
            <h3 className="text-xs uppercase tracking-wider font-bold text-zinc-500 mb-1">What is new</h3>
            <ul className="list-disc pl-5 space-y-1 text-sm text-zinc-200" data-testid="update-changelog">{info.changelog.map((l, i) => <li key={i}>{l.replace(/^[-*]\s*/, '')}</li>)}</ul>
          </div>
        )}
        {mandatory && (
          <p role="note" data-testid="update-mandatory-note" className="text-xs font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
            This update is required to keep TamilTune working properly.
          </p>
        )}
        {info.channel === 'staging' && !canDownloadDirectly(info) ? (
          <p className="text-xs text-amber-300/90 leading-relaxed" data-testid="staging-artifact-note">
            Staging builds are currently distributed as GitHub Actions artifacts{info.artifactName ? ` (${info.artifactName})` : ''}. Sign in to GitHub on the workflow page, download the artifact ZIP, extract app-release.apk, and install it.
          </p>
        ) : (
          info.size > 0 && phase === 'idle' && (
            <p className="text-xs text-zinc-400">
              Download size: {formatBytes(info.size)}. Verified with SHA-256 before installing. Your login, playlists, and data stay on the phone.
            </p>
          )
        )}
        <p className="text-[11px] text-zinc-500 leading-relaxed" data-testid="install-instructions">
          Android may ask you to allow TamilTunes to install apps and confirm the update. Only updates signed with the official TamilTunes key can install over your existing app.
        </p>
        {phase === 'downloading' && (
          <div>
            <div role="progressbar" aria-label="Downloading the update" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid="update-progress" className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div className="h-full bg-[#E11D48] transition-[width]" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 flex items-center justify-between text-xs text-zinc-400" data-testid="update-progress-text">
              <span>{formatBytes(progress.received)}{progress.total ? ` / ${formatBytes(progress.total)}` : ''}</span>
              <span className="font-semibold text-zinc-200">{pct}%</span>
            </p>
          </div>
        )}
        {phase === 'verifying' && (
          <div role="status" data-testid="update-verifying" className="flex items-center gap-2 rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-xs text-zinc-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" aria-hidden="true" />
            <span>Verifying SHA-256 checksum and signing key…</span>
          </div>
        )}
        {note && <p role="status" className="text-sm text-emerald-300">{note}</p>}
        {error && <p role="alert" data-testid="update-error" className="text-sm text-rose-400">{error}</p>}
      </div>
    </BottomSheet>
  );
};

/** Mounted only while open, so every opening starts fresh (no leftover progress or errors). */
const UpdateSheet = (props) => (props.open && props.info ? <UpdateSheetInner {...props} /> : null);

export default UpdateSheet;
