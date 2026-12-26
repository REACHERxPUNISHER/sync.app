import { useEffect, useRef, useState } from 'react';
import { readSheet } from 'read-excel-file/browser';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import type { ProgramPayload, ProgramSession } from '../../shared/types.ts';
import {
  AGE_GROUP_LABELS,
  VIBE_LABELS,
  formatSyncedAgo,
} from '../../shared/mascon.ts';
import { formatTimeRange } from '../../shared/time.ts';
import {
  parseRawProgram,
  replaceProgramSessions,
  resetDefaultProgram,
  syncAgendaFromUrl,
} from '../lib/api.ts';

interface ScheduleSyncModalProps {
  open: boolean;
  sessionCount: number;
  programUpdatedAt: string | null;
  programSourceLabel?: string;
  onClose: () => void;
  onProgramSynced: (payload: ProgramPayload) => void;
}

type SyncTab = 'upload' | 'paste';

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB

export function ScheduleSyncModal({
  open,
  sessionCount,
  programUpdatedAt,
  programSourceLabel,
  onClose,
  onProgramSynced,
}: ScheduleSyncModalProps) {
  const [tab, setTab] = useState<SyncTab>('upload');
  const [dragActive, setDragActive] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [agendaUrl, setAgendaUrl] = useState('');

  const [isParsing, setIsParsing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [previewSessions, setPreviewSessions] = useState<ProgramSession[] | null>(null);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);
  const [previewSourceLabel, setPreviewSourceLabel] = useState<string>('Official MASCON / Whova Agenda');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const resetPreview = () => {
    setPreviewSessions(null);
    setPreviewWarnings([]);
    setError(null);
  };

  const runGeminiParse = async (rawText: string, sourceLabel: string) => {
    setError(null);
    setIsParsing(true);
    try {
      const result = await parseRawProgram(rawText.slice(0, 95000), sourceLabel);
      if (result.sessions.length === 0) {
        setError('No sessions could be detected. Make sure titles and times are included.');
        return;
      }
      setPreviewSessions(result.sessions);
      setPreviewWarnings(result.warnings);
      setPreviewSourceLabel(result.sourceLabel || sourceLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse schedule.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('File is larger than 2 MB. Export a smaller date range or paste text directly.');
      return;
    }

    const lower = file.name.toLowerCase();
    const isJson = lower.endsWith('.json');
    const isCsv = lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt');
    const isExcel = lower.endsWith('.xlsx');

    if (lower.endsWith('.xls')) {
      setError('Legacy .xls files are not supported — export from Excel/Whova as .xlsx or .csv.');
      return;
    }

    if (!isJson && !isCsv && !isExcel) {
      setError('Upload a .csv, .xlsx, or .json Whova agenda file.');
      return;
    }

    setFileName(file.name);
    setIsParsing(true);

    try {
      let serialized = '';

      if (isJson) {
        const text = await file.text();
        // Validate JSON syntax before sending to Gemini
        const parsed = JSON.parse(text);
        serialized = JSON.stringify(parsed, null, 2);
      } else if (isExcel) {
        const sheetRows = await readSheet(file);
        if (sheetRows.length < 2) {
          throw new Error('This spreadsheet appears to be empty.');
        }
        const headers = sheetRows[0].map((cell, idx) => {
          const val = cell === null || cell === undefined ? '' : String(cell).trim();
          return val || `Column${idx + 1}`;
        });
        const rows = sheetRows
          .slice(1, 251)
          .map((row) => {
            const obj: Record<string, string> = {};
            headers.forEach((h, i) => {
              const v = row[i];
              obj[h] =
                v instanceof Date
                  ? v.toISOString()
                  : v === null || v === undefined
                  ? ''
                  : String(v).trim();
            });
            return obj;
          })
          .filter((obj) => Object.values(obj).some((v) => v.length > 0));
        if (rows.length === 0) {
          throw new Error('No session rows were found in this spreadsheet.');
        }
        serialized = JSON.stringify(rows, null, 2);
      } else {
        serialized = await file.text();
      }

      if (serialized.trim().length < 10) {
        throw new Error('No agenda content found in that file.');
      }

      await runGeminiParse(serialized, `Whova File · ${file.name}`);
    } catch (err) {
      setIsParsing(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read that file. Check that it is valid CSV, Excel, or JSON.'
      );
    }
  };

  const handleParsePaste = async () => {
    if (pasteText.trim().length < 10) {
      setError('Paste at least one session with a title and time.');
      return;
    }
    await runGeminiParse(pasteText, 'Official MASCON / Whova Agenda');
  };

  const handleSyncUrl = async () => {
    const trimmed = agendaUrl.trim();
    if (!trimmed) {
      setError('Enter a public Whova or MASCON agenda URL.');
      return;
    }
    setError(null);
    setIsParsing(true);
    try {
      const result = await syncAgendaFromUrl(trimmed);
      if (result.sessions.length === 0) {
        setError('No sessions were detected at that URL.');
        return;
      }
      setPreviewSessions(result.sessions);
      setPreviewWarnings(result.warnings);
      setPreviewSourceLabel(result.sourceLabel || 'Official MASCON / Whova Agenda');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync from that URL.');
    } finally {
      setIsParsing(false);
    }
  };

  const handlePublish = async () => {
    if (!previewSessions || previewSessions.length === 0) return;
    setIsPublishing(true);
    setError(null);
    try {
      const payload = await replaceProgramSessions(previewSessions, {
        source: 'whova-sync',
        sourceLabel: previewSourceLabel,
      });
      onProgramSynced(payload);
      resetPreview();
      setFileName(null);
      setPasteText('');
      setAgendaUrl('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish synced schedule.');
    } finally {
      setIsPublishing(false);
    }
  };

  const handleRestoreDefault = async () => {
    setIsPublishing(true);
    setError(null);
    try {
      const payload = await resetDefaultProgram();
      onProgramSynced(payload);
      resetPreview();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore default schedule.');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-ink/50 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sync Official Schedule (Whova / MASCON)"
        className="relative z-10 flex flex-col max-h-[90dvh] w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden pb-safe"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-line flex items-start justify-between gap-4 bg-surface">
          <div className="space-y-0.5">
            <h2 className="font-display text-xl font-semibold text-ink">
              Sync Official Schedule (Whova / MASCON)
            </h2>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Currently live: <strong className="text-ink">{sessionCount} sessions</strong> ·{' '}
              {programSourceLabel || 'Official MASCON / Whova Agenda'} · Updated{' '}
              {formatSyncedAgo(programUpdatedAt)}.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sync Official Schedule"
            className="min-h-[40px] min-w-[40px] rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          {!previewSessions ? (
            <>
              {/* Mode tabs */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-surface-muted border border-line">
                <button
                  type="button"
                  onClick={() => {
                    setTab('upload');
                    setError(null);
                  }}
                  className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
                    tab === 'upload'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  CSV / Excel / JSON
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('paste');
                    setError(null);
                  }}
                  className={`flex-1 min-h-[40px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
                    tab === 'paste'
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  Paste Text / URL
                </button>
              </div>

              {tab === 'upload' ? (
                <div className="space-y-3">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void handleFileSelected(file);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`rounded-2xl border-2 border-dashed p-7 text-center transition-colors cursor-pointer space-y-2 ${
                      dragActive
                        ? 'border-accent bg-accent-soft'
                        : 'border-line bg-canvas hover:border-accent/50'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.xlsx,.json,.tsv,.txt"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileSelected(file);
                        e.target.value = '';
                      }}
                    />
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
                      <Upload className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-ink">
                      {isParsing
                        ? `Parsing ${fileName || 'file'} with Gemini…`
                        : 'Drop your Whova export here or tap to choose a file'}
                    </p>
                    <p className="text-xs text-ink-muted max-w-md mx-auto leading-relaxed">
                      Supports <strong>.csv</strong>, <strong>.xlsx</strong>, and{' '}
                      <strong>.json</strong>. Automatically reads Session Title, Description, Speakers,
                      Tracks, Locations, Start Time, and End Time.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* URL Import */}
                  <div className="space-y-2">
                    <label htmlFor="sync-agenda-url" className="block text-xs font-semibold text-ink">
                      Public agenda URL (optional)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="sync-agenda-url"
                        type="url"
                        value={agendaUrl}
                        onChange={(e) => setAgendaUrl(e.target.value)}
                        placeholder="https://example.org/mascon-agenda.csv"
                        className="flex-1 min-h-[44px] rounded-xl border border-line bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isParsing || !agendaUrl.trim()}
                        onClick={() => void handleSyncUrl()}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-ink text-white text-xs font-semibold hover:bg-ink/90 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer inline-flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isParsing ? 'animate-spin' : ''}`} aria-hidden="true" />
                        Fetch &amp; Parse
                      </button>
                    </div>
                  </div>

                  {/* Paste Agenda Text */}
                  <div className="space-y-2">
                    <label htmlFor="sync-agenda-paste" className="block text-xs font-semibold text-ink">
                      Or paste agenda text directly
                    </label>
                    <textarea
                      id="sync-agenda-paste"
                      rows={6}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={'Dec 26 | 10:00 AM – 11:00 AM | Main Hall A | Opening Session | Dr. Amina Khan\nDec 26 | 11:30 AM – 12:30 PM | Youth Lounge N230 | Campus Leadership Lab'}
                      className="w-full rounded-xl border border-line bg-canvas p-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isParsing || pasteText.trim().length < 10}
                      onClick={() => void handleParsePaste()}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                    >
                      <RefreshCw className={`h-4 w-4 ${isParsing ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {isParsing ? 'Parsing & auto-tagging with Gemini…' : 'Parse & Auto-Tag with Gemini'}
                    </button>
                  </div>
                </div>
              )}

              <p className="text-xs text-ink-muted leading-relaxed">
                Gemini automatically extracts structured sessions and tags each one with its best{' '}
                <strong>Age Group</strong> (Kids, Youth, Adults) and <strong>Vibe</strong> (Learn, Have
                Fun, Exploring), then immediately updates the itinerary, 3-Bullet Summaries, and Sync
                Guide.
              </p>
            </>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Ready to publish {previewSessions.length} synced sessions
                  </h3>
                  <p className="text-xs text-ink-muted">Source: {previewSourceLabel}</p>
                </div>
                <button
                  type="button"
                  onClick={resetPreview}
                  className="text-xs font-semibold text-ink-secondary hover:text-ink underline underline-offset-4 cursor-pointer"
                >
                  Choose another file
                </button>
              </div>

              {previewWarnings.length > 0 && (
                <div className="rounded-xl border border-warn/25 bg-warn-soft px-3.5 py-2.5 space-y-1 text-xs text-warn">
                  {previewWarnings.map((w, i) => (
                    <p key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-xl border border-line divide-y divide-line">
                {previewSessions.map((s) => (
                  <div key={s.id} className="px-3.5 py-2.5 bg-canvas/40 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-ink leading-snug">{s.title}</p>
                      <span className="text-[11px] font-mono-tabular text-ink-muted shrink-0">
                        {s.day} · {formatTimeRange(s.startTime, s.endTime)}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      {s.room}
                      {s.speaker ? ` · ${s.speaker}` : ''}
                      {s.track ? ` · ${s.track}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
                      {(s.ageGroups ?? []).map((age) => (
                        <span
                          key={age}
                          className="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-medium text-accent"
                        >
                          {AGE_GROUP_LABELS[age].split(' ')[0]}
                        </span>
                      ))}
                      {(s.vibes ?? []).map((vibe) => (
                        <span
                          key={vibe}
                          className="rounded border border-line bg-surface px-1.5 py-0.5 font-medium text-ink-secondary"
                        >
                          {VIBE_LABELS[vibe]}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-xs text-danger"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-line bg-canvas flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={isPublishing || isParsing}
            onClick={() => void handleRestoreDefault()}
            className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Restore default MASCON agenda
          </button>

          {previewSessions && (
            <button
              type="button"
              disabled={isPublishing}
              onClick={() => void handlePublish()}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-accent text-white text-sm font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              {isPublishing ? 'Publishing…' : 'Publish Live to Sync'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
