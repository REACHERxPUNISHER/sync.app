import { useEffect, useMemo, useState } from 'react';
import { Download, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { SAMPLE_BAZAAR_STANDS } from '../../shared/bazaar.ts';
import type { OrganizerSummary, ProgramSession } from '../../shared/types.ts';
import {
  csvEscape,
  formatTimeRange,
  getUniqueDays,
  normalizeDay,
} from '../../shared/time.ts';
import {
  createProgramSession,
  fetchOrganizerSummary,
  parseRawProgram,
  patchProgramSession,
  removeProgramSession,
  replaceProgramSessions,
} from '../lib/api.ts';

interface OrganizerViewProps {
  initialTab?: 'capacity' | 'program';
  bazaarClaims: Record<string, number>;
  onProgramChanged: () => Promise<void>;
}

const STATUS_META = {
  open: { label: 'Open', text: 'text-accent', bar: 'bg-accent' },
  filling: { label: 'Filling fast', text: 'text-warn', bar: 'bg-warn' },
  full: { label: 'Full', text: 'text-danger', bar: 'bg-danger' },
  over: { label: 'Over capacity', text: 'text-danger', bar: 'bg-danger' },
} as const;

const EMPTY_FORM = {
  title: '',
  day: '',
  startTime: '',
  endTime: '',
  room: '',
  capacity: '50',
  track: '',
  speaker: '',
  description: '',
};

export function OrganizerView({
  initialTab = 'capacity',
  bazaarClaims,
  onProgramChanged,
}: OrganizerViewProps) {
  const [subTab, setSubTab] = useState<'capacity' | 'program'>(initialTab);
  const [summary, setSummary] = useState<OrganizerSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters for capacity table
  const [dayFilter, setDayFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'filling' | 'full' | 'over'>('all');
  const [sortBy, setSortBy] = useState<'time' | 'occupancy' | 'signups'>('time');

  // Inline capacity edit
  const [editingCapacityId, setEditingCapacityId] = useState<string | null>(null);
  const [capacityDraft, setCapacityDraft] = useState('');

  // Gemini importer state
  const [rawText, setRawText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedPreview, setParsedPreview] = useState<ProgramSession[] | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [isSavingImport, setIsSavingImport] = useState(false);

  // Manual session add state
  const [form, setForm] = useState(EMPTY_FORM);
  const [manualError, setManualError] = useState<string | null>(null);
  const [isAddingManual, setIsAddingManual] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const loadSummary = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchOrganizerSummary();
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organizer summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSummary();
  }, []);

  const days = useMemo(() => {
    if (!summary) return [];
    return getUniqueDays(summary.rows.map((r) => r.session));
  }, [summary]);

  const filteredRows = useMemo(() => {
    if (!summary) return [];
    const base = summary.rows.filter((row) => {
      if (dayFilter !== 'all' && normalizeDay(row.session.day) !== normalizeDay(dayFilter)) {
        return false;
      }
      if (statusFilter === 'filling' && row.status !== 'filling') return false;
      if (statusFilter === 'full' && row.status !== 'full' && row.status !== 'over') return false;
      if (statusFilter === 'over' && row.status !== 'over') return false;
      return true;
    });

    if (sortBy === 'occupancy') {
      return [...base].sort((a, b) => b.occupancyPct - a.occupancyPct || b.savedCount - a.savedCount);
    }
    if (sortBy === 'signups') {
      return [...base].sort((a, b) => b.savedCount - a.savedCount || b.occupancyPct - a.occupancyPct);
    }
    return base;
  }, [summary, dayFilter, statusFilter, sortBy]);

  const handleSaveCapacity = async (sessionId: string) => {
    const cap = Number(capacityDraft);
    if (!Number.isFinite(cap) || cap < 0) return;
    try {
      await patchProgramSession(sessionId, { capacity: Math.round(cap) });
      setEditingCapacityId(null);
      await loadSummary();
      await onProgramChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update capacity.');
    }
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const header = [
      'Day',
      'Start Time',
      'End Time',
      'Title',
      'Track',
      'Room',
      'Saved Sign-ups',
      'Room Capacity',
      'Remaining',
      'Occupancy %',
      'Status',
    ].join(',');
    const lines = filteredRows.map((r) =>
      [
        csvEscape(r.session.day),
        csvEscape(r.session.startTime),
        csvEscape(r.session.endTime),
        csvEscape(r.session.title),
        csvEscape(r.session.track ?? ''),
        csvEscape(r.session.room),
        csvEscape(r.savedCount),
        csvEscape(r.session.capacity),
        csvEscape(r.remaining),
        csvEscape(`${r.occupancyPct}%`),
        csvEscape(STATUS_META[r.status].label),
      ].join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mascon-room-capacity.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleParseProgram = async () => {
    setParseError(null);
    setParsedPreview(null);
    setParseWarnings([]);
    setNotice(null);

    if (rawText.trim().length < 10) {
      setParseError('Paste at least one session with a title and time.');
      return;
    }

    setIsParsing(true);
    try {
      const result = await parseRawProgram(rawText);
      if (result.sessions.length === 0) {
        setParseError('No sessions could be detected. Include titles, days, and start/end times.');
      } else {
        setParsedPreview(result.sessions);
        setParseWarnings(result.warnings);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Could not extract sessions.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleCommitImport = async (mode: 'replace' | 'append') => {
    if (!parsedPreview || parsedPreview.length === 0) return;
    setIsSavingImport(true);
    setParseError(null);
    try {
      const existing = summary?.rows.map((r) => r.session) ?? [];
      const nextSessions = mode === 'append' ? [...existing, ...parsedPreview] : parsedPreview;
      await replaceProgramSessions(nextSessions);
      setNotice(
        `${mode === 'append' ? 'Added' : 'Saved'} ${parsedPreview.length} ${
          parsedPreview.length === 1 ? 'session' : 'sessions'
        } to the official program.`
      );
      setParsedPreview(null);
      setParseWarnings([]);
      setRawText('');
      await loadSummary();
      await onProgramChanged();
      setSubTab('capacity');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to save program.');
    } finally {
      setIsSavingImport(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setNotice(null);
    if (!form.title.trim() || !form.day.trim() || !form.startTime.trim() || !form.endTime.trim()) {
      setManualError('Title, day, start time, and end time are required.');
      return;
    }
    const cap = Number(form.capacity);
    if (!Number.isFinite(cap) || cap < 0) {
      setManualError('Room capacity must be 0 or greater.');
      return;
    }

    setIsAddingManual(true);
    try {
      await createProgramSession({
        title: form.title.trim(),
        day: form.day.trim(),
        startTime: form.startTime.trim(),
        endTime: form.endTime.trim(),
        room: form.room.trim() || 'TBD',
        capacity: Math.round(cap),
        track: form.track.trim() || undefined,
        speaker: form.speaker.trim() || undefined,
        description: form.description.trim() || undefined,
      });
      setForm(EMPTY_FORM);
      setNotice('Session added to the official program.');
      await loadSummary();
      await onProgramChanged();
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Could not add session.');
    } finally {
      setIsAddingManual(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await removeProgramSession(id);
      await loadSummary();
      await onProgramChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete session.');
    }
  };

  const handleClearProgram = async () => {
    try {
      await replaceProgramSessions([]);
      setConfirmClearAll(false);
      setNotice('Official program cleared.');
      await loadSummary();
      await onProgramChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clear program.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header row + sub-navigation */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Organizer overview
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Aggregate saved sign-ups per session against room capacity. Zero attendee identities collected.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-muted border border-line self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('capacity')}
            className={`min-h-[40px] px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              subTab === 'capacity'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            Room capacity
          </button>
          <button
            type="button"
            onClick={() => setSubTab('program')}
            className={`min-h-[40px] px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              subTab === 'program'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            Manage program
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-accent/25 bg-accent-soft px-4 py-3 text-sm text-accent font-medium">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}

      {subTab === 'capacity' ? (
        <div className="space-y-6">
          {/* 4-column KPI strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-xs text-ink-muted">Official sessions</p>
              <p className="mt-2 font-mono-tabular text-3xl font-semibold text-ink">
                {loading || !summary ? '—' : summary.totalSessions}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-xs text-ink-muted">Saved schedules</p>
              <p className="mt-2 font-mono-tabular text-3xl font-semibold text-ink">
                {loading || !summary ? '—' : summary.uniqueSchedules}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-xs text-ink-muted">Total seat sign-ups</p>
              <p className="mt-2 font-mono-tabular text-3xl font-semibold text-ink">
                {loading || !summary ? '—' : summary.totalReservations}
                {!loading && summary && summary.totalCapacity > 0 && (
                  <span className="text-sm font-normal text-ink-muted"> / {summary.totalCapacity}</span>
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="text-xs text-ink-muted">Near or over capacity</p>
              <p
                className={`mt-2 font-mono-tabular text-3xl font-semibold ${
                  summary && summary.overCapacityCount > 0
                    ? 'text-danger'
                    : summary && summary.nearOrFullCount > 0
                    ? 'text-warn'
                    : 'text-ink'
                }`}
              >
                {loading || !summary ? '—' : summary.nearOrFullCount}
              </p>
            </div>
          </div>

          {/* Toolbar */}
          {summary && summary.totalSessions > 0 && (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {days.length > 1 && (
                  <select
                    aria-label="Filter by day"
                    value={dayFilter}
                    onChange={(e) => setDayFilter(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink"
                  >
                    <option value="all">All days</option>
                    {days.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                )}

                <select
                  aria-label="Filter by capacity status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="min-h-[40px] rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink"
                >
                  <option value="all">All statuses</option>
                  <option value="filling">Filling fast (75%+)</option>
                  <option value="full">Full or over capacity</option>
                  <option value="over">Over capacity only</option>
                </select>

                <select
                  aria-label="Sort sessions"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="min-h-[40px] rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink"
                >
                  <option value="time">Sort: Time</option>
                  <option value="occupancy">Sort: Highest %</option>
                  <option value="signups">Sort: Most sign-ups</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadSummary()}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-line bg-surface text-xs font-medium text-ink hover:border-ink/30 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-line bg-surface text-xs font-medium text-ink hover:border-ink/30 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </button>
              </div>
            </div>
          )}

          {/* Capacity table / empty */}
          {loading ? (
            <div className="rounded-2xl border border-line bg-surface p-6 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-lg bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : !summary || summary.totalSessions === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-8 space-y-4 max-w-2xl">
              <h2 className="font-display text-2xl font-semibold text-ink">
                Load the MASCON program to track room demand
              </h2>
              <p className="text-[15px] leading-relaxed text-ink-secondary">
                Once sessions and room capacities are added, saved attendee sign-ups appear here in
                real time with occupancy bars and over-capacity alerts.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('program')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                Add or import program
              </button>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-8 text-center space-y-2">
              <p className="text-sm text-ink-secondary">No sessions match this status filter.</p>
              <button
                type="button"
                onClick={() => {
                  setDayFilter('all');
                  setStatusFilter('all');
                }}
                className="text-sm font-medium text-accent underline underline-offset-4 cursor-pointer"
              >
                Show all sessions
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-line bg-surface overflow-hidden">
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface-muted border-b border-line text-xs font-semibold text-ink-secondary">
                      <th className="py-3 px-5">Session</th>
                      <th className="py-3 px-4">Room</th>
                      <th className="py-3 px-4 text-right">Saved / Capacity</th>
                      <th className="py-3 px-4 w-56">Occupancy</th>
                      <th className="py-3 px-5 text-right">Room limit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-sm">
                    {filteredRows.map((row) => {
                      const meta = STATUS_META[row.status];
                      const barWidth = Math.min(100, Math.max(0, row.occupancyPct));
                      const isEditing = editingCapacityId === row.session.id;

                      return (
                        <tr key={row.session.id} className="hover:bg-canvas/60 transition-colors">
                          <td className="py-4 px-5 align-top">
                            <p className="font-semibold text-ink leading-snug">{row.session.title}</p>
                            <p className="mt-1 text-xs font-mono-tabular text-ink-muted">
                              {row.session.day} · {formatTimeRange(row.session.startTime, row.session.endTime)}
                              {row.session.track ? ` · ${row.session.track}` : ''}
                            </p>
                          </td>
                          <td className="py-4 px-4 align-top text-ink-secondary whitespace-nowrap">
                            {row.session.room}
                          </td>
                          <td className="py-4 px-4 align-top text-right font-mono-tabular whitespace-nowrap">
                            <span className="font-semibold text-ink">{row.savedCount}</span>
                            <span className="text-ink-muted"> / {row.session.capacity}</span>
                            <p className={`text-[11px] font-sans font-medium ${meta.text}`}>
                              {meta.label}
                            </p>
                          </td>
                          <td className="py-4 px-4 align-top">
                            <div className="mt-1.5 h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                              <div
                                className={`h-full rounded-full ${meta.bar}`}
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                            <p className="mt-1 text-xs font-mono-tabular text-ink-muted">
                              {row.occupancyPct}% ·{' '}
                              {row.remaining >= 0
                                ? `${row.remaining} left`
                                : `${Math.abs(row.remaining)} over`}
                            </p>
                          </td>
                          <td className="py-4 px-5 align-top text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={50000}
                                  aria-label={`New capacity for ${row.session.title}`}
                                  value={capacityDraft}
                                  onChange={(e) => setCapacityDraft(e.target.value)}
                                  className="w-20 min-h-[34px] rounded-md border border-accent bg-surface px-2 text-xs font-mono-tabular text-ink"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveCapacity(row.session.id)}
                                  className="min-h-[34px] px-2.5 rounded-md bg-accent text-white text-xs font-semibold cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCapacityId(null)}
                                  className="min-h-[34px] px-2 rounded-md text-xs text-ink-muted hover:text-ink cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCapacityId(row.session.id);
                                  setCapacityDraft(String(row.session.capacity));
                                }}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-ink-secondary hover:text-ink hover:border-ink/30 cursor-pointer"
                              >
                                Adjust
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile rows */}
              <ul className="md:hidden divide-y divide-line">
                {filteredRows.map((row) => {
                  const meta = STATUS_META[row.status];
                  const barWidth = Math.min(100, Math.max(0, row.occupancyPct));
                  const isEditing = editingCapacityId === row.session.id;

                  return (
                    <li key={row.session.id} className="p-4 space-y-2.5">
                      <div className="space-y-1">
                        <p className="text-xs font-mono-tabular text-ink-muted">
                          {row.session.day} · {formatTimeRange(row.session.startTime, row.session.endTime)} · {row.session.room}
                        </p>
                        <p className="text-sm font-semibold text-ink leading-snug">{row.session.title}</p>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className={`font-semibold ${meta.text}`}>{meta.label}</span>
                          <span className="font-mono-tabular text-ink">
                            <strong>{row.savedCount}</strong> / {row.session.capacity} ({row.occupancyPct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-surface-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${meta.bar}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="number"
                            min={0}
                            max={50000}
                            value={capacityDraft}
                            onChange={(e) => setCapacityDraft(e.target.value)}
                            className="w-24 min-h-[40px] rounded-lg border border-accent px-3 text-sm font-mono-tabular"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveCapacity(row.session.id)}
                            className="min-h-[40px] px-4 rounded-lg bg-accent text-white text-xs font-semibold cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCapacityId(null)}
                            className="min-h-[40px] px-3 rounded-lg text-xs text-ink-muted cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCapacityId(row.session.id);
                            setCapacityDraft(String(row.session.capacity));
                          }}
                          className="min-h-[40px] px-3 rounded-lg border border-line text-xs font-medium text-ink-secondary cursor-pointer"
                        >
                          Adjust capacity
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Vendor Conversion Tracker for Sponsored Bazaar Stands */}
          <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  Bazaar conversion tracker
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Anonymous App-Only Discount Code claims per featured North Building Hall B1 stand.
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-ink-muted">
                {Object.values(bazaarClaims).reduce((sum, n) => sum + n, 0)} total code claims
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SAMPLE_BAZAAR_STANDS.filter((s) => Boolean(s.discountCode)).map((stand) => {
                const count = bazaarClaims[stand.id] ?? 0;
                return (
                  <div
                    key={stand.id}
                    className="rounded-xl border border-line bg-canvas px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">{stand.name}</p>
                      <p className="text-xs font-mono-tabular text-ink-muted">
                        {stand.boothNumber} · {stand.category}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono-tabular text-lg font-semibold text-ink">{count}</p>
                      <p className="text-[11px] text-ink-muted">claims</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        /* Manage Program tab */
        <div className="space-y-6">
          {/* Import raw text via Gemini */}
          <section className="rounded-2xl border border-line bg-surface p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold text-ink">
                Import program from pasted text
              </h2>
              <p className="text-sm text-ink-secondary">
                Paste your MASCON schedule from a webpage, spreadsheet, PDF, or list. Gemini will
                extract each session, time, room, and capacity for you to review before saving.
              </p>
            </div>

            <label htmlFor="raw-program-text" className="sr-only">
              Paste MASCON program text
            </label>
            <textarea
              id="raw-program-text"
              rows={6}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setParseError(null);
              }}
              placeholder={`Example format (any layout works):\nSaturday\n10:00 AM – 11:15 AM | Building Resilient Teams | Ballroom A (cap 120) | Leadership\n11:30 AM – 12:30 PM | Youth Mentorship Workshop | Room 204 (cap 40) | Youth`}
              className="w-full rounded-xl border border-line bg-canvas px-4 py-3 text-sm leading-relaxed font-mono text-ink placeholder:text-ink-muted placeholder:font-sans focus:border-accent focus:bg-surface focus:outline-none resize-y"
            />

            {parseError && (
              <div role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {parseError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isParsing}
                onClick={() => void handleParseProgram()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {isParsing ? 'Extracting sessions…' : 'Extract sessions with Gemini'}
              </button>
            </div>

            {parsedPreview && (
              <div className="mt-4 rounded-xl border border-line bg-canvas p-4 space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">
                    Review {parsedPreview.length} extracted {parsedPreview.length === 1 ? 'session' : 'sessions'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedPreview(null);
                      setParseWarnings([]);
                    }}
                    className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Discard preview
                  </button>
                </div>

                {parseWarnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-warn bg-warn-soft border border-warn/20 rounded-lg px-3 py-2.5">
                    {parseWarnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}

                <ul className="divide-y divide-line max-h-96 overflow-y-auto rounded-lg border border-line bg-surface">
                  {parsedPreview.map((s, idx) => (
                    <li key={s.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ink">{s.title}</p>
                        <p className="text-xs font-mono-tabular text-ink-muted">
                          {s.day} · {formatTimeRange(s.startTime, s.endTime)} · {s.room}
                          {s.track ? ` · ${s.track}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="text-xs text-ink-muted" htmlFor={`preview-cap-${idx}`}>
                          Cap
                        </label>
                        <input
                          id={`preview-cap-${idx}`}
                          type="number"
                          min={0}
                          max={50000}
                          value={s.capacity}
                          onChange={(e) => {
                            const next = [...parsedPreview];
                            next[idx] = {
                              ...next[idx],
                              capacity: Math.max(0, Number(e.target.value) || 0),
                              capacityEstimated: false,
                            };
                            setParsedPreview(next);
                          }}
                          className="w-20 min-h-[36px] rounded-md border border-line bg-canvas px-2 text-xs font-mono-tabular text-ink"
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${s.title}`}
                          onClick={() => setParsedPreview(parsedPreview.filter((_, i) => i !== idx))}
                          className="min-h-[36px] min-w-[36px] rounded-md text-ink-muted hover:text-danger flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSavingImport}
                    onClick={() => void handleCommitImport('replace')}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-60 cursor-pointer"
                  >
                    {isSavingImport ? 'Saving…' : 'Replace official program'}
                  </button>
                  {summary && summary.totalSessions > 0 && (
                    <button
                      type="button"
                      disabled={isSavingImport}
                      onClick={() => void handleCommitImport('append')}
                      className="min-h-[44px] px-5 py-2 rounded-xl border border-line bg-surface text-sm font-semibold text-ink hover:border-ink/30 disabled:opacity-60 cursor-pointer"
                    >
                      Append to existing
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Manual add session */}
          <section className="rounded-2xl border border-line bg-surface p-6 space-y-4">
            <h2 className="font-display text-xl font-semibold text-ink">Add a single session</h2>
            <form onSubmit={handleAddManual} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="sm:col-span-2 lg:col-span-2 space-y-1">
                <label htmlFor="m-title" className="text-xs font-medium text-ink-secondary">Title *</label>
                <input
                  id="m-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Session title"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-day" className="text-xs font-medium text-ink-secondary">Day *</label>
                <input
                  id="m-day"
                  type="text"
                  value={form.day}
                  onChange={(e) => setForm({ ...form, day: e.target.value })}
                  placeholder="e.g. Saturday"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-start" className="text-xs font-medium text-ink-secondary">Start time *</label>
                <input
                  id="m-start"
                  type="text"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  placeholder="e.g. 10:00 AM"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-end" className="text-xs font-medium text-ink-secondary">End time *</label>
                <input
                  id="m-end"
                  type="text"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  placeholder="e.g. 11:15 AM"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-room" className="text-xs font-medium text-ink-secondary">Room</label>
                <input
                  id="m-room"
                  type="text"
                  value={form.room}
                  onChange={(e) => setForm({ ...form, room: e.target.value })}
                  placeholder="e.g. Ballroom A"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-cap" className="text-xs font-medium text-ink-secondary">Room capacity *</label>
                <input
                  id="m-cap"
                  type="number"
                  min={0}
                  max={50000}
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm font-mono-tabular text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-track" className="text-xs font-medium text-ink-secondary">Track</label>
                <input
                  id="m-track"
                  type="text"
                  value={form.track}
                  onChange={(e) => setForm({ ...form, track: e.target.value })}
                  placeholder="e.g. Leadership"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="m-speaker" className="text-xs font-medium text-ink-secondary">Speaker</label>
                <input
                  id="m-speaker"
                  type="text"
                  value={form.speaker}
                  onChange={(e) => setForm({ ...form, speaker: e.target.value })}
                  placeholder="Optional"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3 space-y-1">
                <label htmlFor="m-desc" className="text-xs font-medium text-ink-secondary">Description</label>
                <input
                  id="m-desc"
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional short description"
                  className="w-full min-h-[44px] rounded-lg border border-line bg-canvas px-3 text-sm text-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              {manualError && (
                <div className="sm:col-span-2 lg:col-span-3 text-sm text-danger">{manualError}</div>
              )}

              <div className="sm:col-span-2 lg:col-span-3">
                <button
                  type="submit"
                  disabled={isAddingManual}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {isAddingManual ? 'Adding…' : 'Add session'}
                </button>
              </div>
            </form>
          </section>

          {/* Existing sessions list for deletion */}
          {summary && summary.totalSessions > 0 && (
            <section className="rounded-2xl border border-line bg-surface overflow-hidden">
              <div className="px-6 py-4 bg-surface-muted border-b border-line flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-ink">
                  Loaded sessions ({summary.totalSessions})
                </h2>
                {!confirmClearAll ? (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(true)}
                    className="text-xs font-medium text-danger hover:underline cursor-pointer"
                  >
                    Clear all sessions
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-danger font-medium">Clear entire program?</span>
                    <button
                      type="button"
                      onClick={() => void handleClearProgram()}
                      className="px-3 py-1 rounded-md bg-danger text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="px-3 py-1 rounded-md border border-line bg-surface text-xs text-ink cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              <ul className="divide-y divide-line">
                {summary.rows.map((row) => (
                  <li key={row.session.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{row.session.title}</p>
                      <p className="text-xs font-mono-tabular text-ink-muted">
                        {row.session.day} · {formatTimeRange(row.session.startTime, row.session.endTime)} · {row.session.room} · Cap {row.session.capacity}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${row.session.title}`}
                      onClick={() => void handleDeleteSession(row.session.id)}
                      className="min-h-[40px] min-w-[40px] shrink-0 rounded-lg text-ink-muted hover:text-danger hover:bg-danger-soft flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
