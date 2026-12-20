import React, { useState } from 'react';
import { Flag, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import BottomSheet from './BottomSheet';
import api from '../../services/api';
import { normalizeSongMetadata } from '../../lib/songMetadata';
import { getReportDiagnostics } from '../../lib/playbackLog';

export const SONG_REPORT_REASONS = [
  { id: 'wrong_song', label: 'Wrong song', hint: 'Audio does not match this title or movie' },
  { id: 'wrong_title_or_artist', label: 'Wrong title or artist', hint: 'Title, singer, or album credits are incorrect' },
  { id: 'wont_play', label: "Won't play", hint: 'Track fails to start, buffers endlessly, or stops' },
  { id: 'bad_quality', label: 'Bad quality', hint: 'Distorted audio, clipped sound, or broken stream' },
];

// Client-side guard against accidental double submissions for the same song & reason
const submittedKeys = new Set();

export function resetSubmittedSongReports() {
  submittedKeys.clear();
}

const SongReportDialog = ({ song, open, onClose }) => {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  if (!open || !song) return null;

  const meta = normalizeSongMetadata(song);

  const handleClose = () => {
    setReason('');
    setSubmitting(false);
    setSubmitted(false);
    setError('');
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason || submitting || submitted) return;

    const dedupeKey = `${song.id}:${reason}`;
    if (submittedKeys.has(dedupeKey)) {
      setError('You already reported this issue for this song.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const diagnostics = getReportDiagnostics(song.id);
      await api.post(`/songs/${encodeURIComponent(song.id)}/report`, {
        reason,
        diagnostics,
      });
      submittedKeys.add(dedupeKey);
      setSubmitted(true);
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        'Could not submit your report right now. Please try again.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title="Report a problem"
      subtitle={`${meta.title} · ${meta.artist}`}
      testId="song-report-dialog"
    >
      {submitted ? (
        <div className="py-6 text-center space-y-3" data-testid="song-report-success">
          <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 mx-auto flex items-center justify-center">
            <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <p className="text-base font-bold text-white">Thanks for reporting</p>
          <p className="text-xs text-zinc-400 max-w-xs mx-auto">
            Your report for <span className="text-zinc-200 font-medium">{meta.title}</span> has been received for review.
          </p>
          <button
            type="button"
            onClick={handleClose}
            data-testid="song-report-done"
            className="min-h-11 px-6 rounded-full bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="py-3 space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">
              What went wrong?
            </legend>
            {SONG_REPORT_REASONS.map((opt) => {
              const selected = reason === opt.id;
              return (
                <label
                  key={opt.id}
                  data-testid={`report-reason-${opt.id}`}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors min-h-11 ${
                    selected
                      ? 'bg-brand-500/15 border-brand-500 text-white'
                      : 'bg-white/5 border-white/10 text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <input
                    type="radio"
                    name="song-report-reason"
                    value={opt.id}
                    checked={selected}
                    onChange={() => {
                      setReason(opt.id);
                      setError('');
                    }}
                    className="mt-0.5 accent-brand-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{opt.label}</span>
                    <span className="block text-xs text-zinc-400">{opt.hint}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          {error && (
            <div
              role="alert"
              data-testid="song-report-error"
              className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2.5 text-xs text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              data-testid="song-report-cancel"
              className="min-h-11 px-4 rounded-full bg-white/10 hover:bg-white/15 text-zinc-200 text-sm font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!reason || submitting}
              data-testid="song-report-submit"
              className="min-h-11 px-5 rounded-full bg-brand-500 hover:bg-brand-600 disabled:opacity-40 disabled:pointer-events-none text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Flag className="w-4 h-4" aria-hidden="true" />}
              <span>{submitting ? 'Submitting...' : 'Submit'}</span>
            </button>
          </div>
        </form>
      )}
    </BottomSheet>
  );
};

export default SongReportDialog;
