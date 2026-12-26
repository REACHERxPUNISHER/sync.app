import { useMemo, useState } from 'react';
import { Check, Clock, MapPin, Plus, Search, ArrowLeftRight } from 'lucide-react';
import type { AgeGroupId, ProgramSession, SummaryResponse } from '../../shared/types.ts';
import { inferMcCormickArea } from '../../shared/mascon.ts';
import {
  findConflicts,
  formatTimeRange,
  getOccupancyStatus,
  getUniqueDays,
  getUniqueTracks,
  normalizeDay,
} from '../../shared/time.ts';
import { SessionCardTabs } from './SessionCardTabs.tsx';
import type { VoicePlayerController } from '../lib/tts.ts';

interface ProgramViewProps {
  sessions: ProgramSession[];
  countsBySession: Record<string, number>;
  savedSessionIds: string[];
  isSaving: boolean;
  selectedAgeGroups: AgeGroupId[];
  summaryCache: Record<string, SummaryResponse>;
  voicePlayer: VoicePlayerController;
  onCacheSummary: (key: string, summary: SummaryResponse) => void;
  onToggleSession: (sessionId: string) => Promise<void>;
  onSwapSession: (removeIds: string[], addId: string) => Promise<void>;
  onGoToOrganizerImport: () => void;
}

export function ProgramView({
  sessions,
  countsBySession,
  savedSessionIds,
  isSaving,
  selectedAgeGroups,
  summaryCache,
  voicePlayer,
  onCacheSummary,
  onToggleSession,
  onSwapSession,
  onGoToOrganizerImport,
}: ProgramViewProps) {
  const days = useMemo(() => getUniqueDays(sessions), [sessions]);
  const tracks = useMemo(() => getUniqueTracks(sessions), [sessions]);

  const [selectedDay, setSelectedDay] = useState<string>('all');
  const [selectedTrack, setSelectedTrack] = useState<string>('all');
  const [query, setQuery] = useState('');

  const savedSet = useMemo(() => new Set(savedSessionIds), [savedSessionIds]);
  const savedSessions = useMemo(
    () => sessions.filter((s) => savedSet.has(s.id)),
    [sessions, savedSet]
  );

  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (selectedDay !== 'all' && normalizeDay(s.day) !== normalizeDay(selectedDay)) return false;
      if (selectedTrack !== 'all' && (s.track ?? '').toLowerCase() !== selectedTrack.toLowerCase()) {
        return false;
      }
      if (q) {
        const hay = `${s.title} ${s.room} ${s.speaker ?? ''} ${s.track ?? ''} ${s.description ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessions, selectedDay, selectedTrack, query]);

  if (sessions.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Program</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Browse every official MASCON session with live room availability.
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-8 space-y-4 max-w-2xl">
          <h2 className="font-display text-2xl font-semibold text-ink">No sessions loaded yet</h2>
          <p className="text-[15px] leading-relaxed text-ink-secondary">
            Paste the official MASCON schedule in the Organizer tab to populate the program directory.
          </p>
          <button
            type="button"
            onClick={onGoToOrganizerImport}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 transition-colors cursor-pointer"
          >
            Go to Program importer
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Program</h1>
          <p className="mt-1 text-sm text-ink-secondary font-mono-tabular">
            Showing {filteredSessions.length} of {sessions.length} sessions · {savedSessionIds.length} in your schedule
          </p>
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-line bg-surface p-4 space-y-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted"
            aria-hidden="true"
          />
          <label htmlFor="program-search" className="sr-only">
            Search sessions
          </label>
          <input
            id="program-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, rooms, speakers, or topics…"
            className="w-full min-h-[44px] rounded-lg border border-line bg-canvas pl-10 pr-4 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {days.length > 0 && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-muted overflow-x-auto max-w-full">
              <button
                type="button"
                onClick={() => setSelectedDay('all')}
                className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  selectedDay === 'all'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                All days
              </button>
              {days.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    normalizeDay(selectedDay) === normalizeDay(day)
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>
          )}

          {tracks.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedTrack('all')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  selectedTrack === 'all'
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface text-ink-secondary border-line hover:border-ink/30'
                }`}
              >
                All tracks
              </button>
              {tracks.map((track) => (
                <button
                  key={track}
                  type="button"
                  onClick={() => setSelectedTrack(track)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    selectedTrack === track
                      ? 'bg-accent text-white border-accent'
                      : 'bg-surface text-ink-secondary border-line hover:border-ink/30'
                  }`}
                >
                  {track}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Session grid */}
      {filteredSessions.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center space-y-2">
          <p className="text-sm font-medium text-ink">No sessions match those filters.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedDay('all');
              setSelectedTrack('all');
              setQuery('');
            }}
            className="text-sm font-medium text-accent underline underline-offset-4 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredSessions.map((session) => {
            const isSaved = savedSet.has(session.id);
            const liveCount = countsBySession[session.id] ?? 0;
            const occ = getOccupancyStatus(liveCount, session.capacity);
            const conflicts = isSaved ? [] : findConflicts(session, savedSessions);

            return (
              <article
                key={session.id}
                className="rounded-2xl border border-line bg-surface p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular text-ink-muted">
                    <span>{session.day}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatTimeRange(session.startTime, session.endTime)}
                    </span>
                    {session.track && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{session.track}</span>
                      </>
                    )}
                  </div>

                  <h2 className="text-base font-semibold leading-snug text-ink">{session.title}</h2>

                  <SessionCardTabs
                    sessionId={session.id}
                    availableAgeGroups={selectedAgeGroups}
                    defaultAgeGroup={selectedAgeGroups[0] ?? 'adults'}
                    summaryCache={summaryCache}
                    voicePlayer={voicePlayer}
                    onCacheSummary={onCacheSummary}
                    detailsContent={
                      <div className="space-y-1.5">
                        {session.speaker && (
                          <p className="text-xs font-medium text-ink-secondary">{session.speaker}</p>
                        )}
                        {session.description ? (
                          <p className="text-sm leading-relaxed text-ink-secondary line-clamp-3">
                            {session.description}
                          </p>
                        ) : (
                          <p className="text-xs text-ink-muted">
                            No extended description listed for this session. Switch to 3-Bullet Summary for age-tailored takeaways.
                          </p>
                        )}
                      </div>
                    }
                  />
                </div>

                <div className="space-y-3 pt-2 border-t border-line">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {session.room} · {inferMcCormickArea(session)}
                    </span>
                    <span
                      className={`font-mono-tabular ${
                        occ.status === 'over' || occ.status === 'full'
                          ? 'text-danger font-medium'
                          : occ.status === 'filling'
                          ? 'text-warn font-medium'
                          : 'text-ink-muted'
                      }`}
                    >
                      {liveCount} / {session.capacity} · {occ.label}
                    </span>
                  </div>

                  {conflicts.length > 0 && (
                    <p className="text-xs text-warn bg-warn-soft border border-warn/20 rounded-lg px-3 py-2">
                      Conflicts with {conflicts.map((c) => c.title).join(', ')}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    {isSaved ? (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => onToggleSession(session.id)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-accent bg-accent-soft text-accent text-sm font-semibold hover:bg-accent hover:text-white transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" aria-hidden="true" />
                        Saved — remove
                      </button>
                    ) : conflicts.length > 0 ? (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          onSwapSession(
                            conflicts.map((c) => c.id),
                            session.id
                          )
                        }
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-warn/40 bg-warn-soft text-warn text-sm font-semibold hover:bg-warn hover:text-white transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                        Swap into schedule
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => onToggleSession(session.id)}
                        className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-line bg-surface text-ink text-sm font-semibold hover:border-accent hover:text-accent transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Save to schedule
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
