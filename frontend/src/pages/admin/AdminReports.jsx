import React, { useEffect, useState, useCallback } from 'react';
import { Flag, Search, Loader2, AlertCircle, ChevronLeft, ChevronRight, Clock, CheckCircle2 } from 'lucide-react';
import { adminApi } from '../../services/adminApi';

const REASON_LABELS = {
  wrong_song: 'Wrong song',
  wrong_title_or_artist: 'Wrong title or artist',
  wont_play: "Won't play",
  bad_quality: 'Bad quality',
};

const STATUS_OPTIONS = [
  { id: 'pending', label: 'Pending', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  { id: 'reviewing', label: 'Reviewing', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  { id: 'resolved', label: 'Resolved', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  { id: 'rejected', label: 'Rejected', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
];

const formatDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return String(iso);
  }
};

const AdminReports = () => {
  const [reports, setReports] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [noteInput, setNoteInput] = useState('');
  const [updatingId, setUpdatingId] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminApi.getReports({
        page,
        limit: 15,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(reasonFilter ? { reason: reasonFilter } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
      });
      setReports(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load song reports.');
    } finally {
      setLoading(false);
    }
  }, [page, search, reasonFilter, statusFilter]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleSelect = (report) => {
    setSelected(report);
    setNoteInput(report.adminNote || '');
  };

  const handleStatusChange = async (reportId, nextStatus) => {
    setUpdatingId(reportId);
    setError('');
    try {
      const res = await adminApi.updateReportStatus(reportId, {
        status: nextStatus,
        adminNote: noteInput,
      });
      const updated = res.report;
      setReports((prev) => prev.map((r) => (r.id === reportId ? updated : r)));
      if (selected?.id === reportId) {
        setSelected(updated);
      }
    } catch (err) {
      setError(err?.response?.data?.message || 'Could not update report status.');
    } finally {
      setUpdatingId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <Flag className="w-6 h-6 text-brand-400" aria-hidden="true" />
            <span>Song Reports</span>
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Review listener-reported playback and metadata issues ({total} total)
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search by song title or ID..."
            aria-label="Search reports by song title or ID"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-brand-500"
          />
        </div>

        <select
          value={reasonFilter}
          onChange={(e) => {
            setPage(1);
            setReasonFilter(e.target.value);
          }}
          aria-label="Filter by reason"
          className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-brand-500"
        >
          <option value="">All reasons</option>
          {Object.entries(REASON_LABELS).map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          aria-label="Filter by status"
          className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-white focus:outline-none focus:border-brand-500"
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Report list */}
        <div className="lg:col-span-2 space-y-3">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-brand-400" />
            </div>
          ) : reports.length === 0 ? (
            <div className="p-8 rounded-2xl bg-zinc-900/60 border border-zinc-800 text-center text-sm text-zinc-400">
              No song reports match the current filters.
            </div>
          ) : (
            <div className="space-y-2">
              {reports.map((rep) => {
                const st = STATUS_OPTIONS.find((s) => s.id === rep.status) || STATUS_OPTIONS[0];
                const isSelected = selected?.id === rep.id;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => handleSelect(rep)}
                    data-testid={`admin-report-row-${rep.id}`}
                    className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                      isSelected
                        ? 'bg-zinc-900 border-brand-500'
                        : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-white truncate">
                          {rep.songTitle || rep.songId}
                        </p>
                        <p className="text-xs text-zinc-400 truncate">
                          {rep.songArtist ? `${rep.songArtist} · ` : ''}ID: {rep.songId}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {rep.songReportCount > 1 && (
                          <span className="px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30 text-[11px] font-semibold">
                            {rep.songReportCount} reports
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${st.badge}`}>
                          {st.label}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                      <span className="text-zinc-200 font-medium">{REASON_LABELS[rep.reason] || rep.reason}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {formatDate(rep.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-10 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>
              <span className="text-xs text-zinc-400">Page {page} of {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-10 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Report details & diagnostics */}
        <div className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-4 space-y-4 h-fit">
          {selected ? (
            <>
              <div>
                <h2 className="text-base font-bold text-white">{selected.songTitle || selected.songId}</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Reason: <span className="text-zinc-200">{REASON_LABELS[selected.reason] || selected.reason}</span>
                </p>
                <p className="text-xs text-zinc-400">
                  Provider ID: <span className="text-zinc-200">{selected.providerId || '—'}</span>
                </p>
                <p className="text-xs text-zinc-400">
                  Created: <span className="text-zinc-200">{formatDate(selected.createdAt)}</span>
                </p>
                {selected.resolvedAt && (
                  <p className="text-xs text-emerald-300 flex items-center gap-1 mt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Resolved: {formatDate(selected.resolvedAt)}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="admin-report-note" className="block text-xs font-semibold text-zinc-300">
                  Admin note (optional)
                </label>
                <textarea
                  id="admin-report-note"
                  rows={2}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add resolution notes..."
                  className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-brand-500"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-zinc-300">Update status</p>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_OPTIONS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      disabled={updatingId === selected.id}
                      onClick={() => handleStatusChange(selected.id, st.id)}
                      data-testid={`admin-report-status-${st.id}`}
                      className={`min-h-10 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                        selected.status === st.id
                          ? 'bg-brand-500 text-white border-brand-500'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-zinc-800 pt-3">
                <p className="text-xs font-semibold text-zinc-300">Playback diagnostics</p>
                {selected.diagnostics?.events?.length ? (
                  <ul className="space-y-1.5 max-h-56 overflow-y-auto text-xs">
                    {selected.diagnostics.events.map((ev, idx) => (
                      <li key={idx} className="p-2 rounded-lg bg-zinc-950 border border-zinc-800/80 text-zinc-300">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{ev.type}</span>
                          <span className="text-[11px] text-zinc-500">+{ev.offsetMs} ms</span>
                        </div>
                        {(ev.errorCategory || ev.detail) && (
                          <p className="text-[11px] text-zinc-400 mt-0.5 break-words">
                            {[ev.errorCategory, ev.detail].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-zinc-500">No technical playback events attached.</p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-zinc-400 py-8 text-center">
              Select a report to view diagnostics and update status.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminReports;
