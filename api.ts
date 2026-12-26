import type {
  AttendeePreferences,
  OrganizerSummary,
  ParsedProgramResponse,
  ProgramPayload,
  ProgramSession,
  RecommendResponse,
  SavedScheduleRecord,
  SummaryRequest,
  SummaryResponse,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}).`);
  }
  return data;
}

export function fetchProgram(): Promise<ProgramPayload> {
  return requestJson<ProgramPayload>('/api/program');
}

export function replaceProgramSessions(
  sessions: Partial<ProgramSession>[],
  meta?: { source?: 'official-preload' | 'whova-sync' | 'manual'; sourceLabel?: string }
): Promise<ProgramPayload> {
  return requestJson<ProgramPayload>('/api/program', {
    method: 'PUT',
    body: JSON.stringify({
      sessions,
      source: meta?.source,
      sourceLabel: meta?.sourceLabel,
    }),
  });
}

export function parseRawProgram(
  rawText: string,
  sourceLabel?: string
): Promise<ParsedProgramResponse> {
  return requestJson<ParsedProgramResponse>('/api/program/parse', {
    method: 'POST',
    body: JSON.stringify({ rawText, sourceLabel }),
  });
}

export function syncAgendaFromUrl(url: string): Promise<ParsedProgramResponse> {
  return requestJson<ParsedProgramResponse>('/api/program/sync-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function resetDefaultProgram(): Promise<ProgramPayload> {
  return requestJson<ProgramPayload>('/api/program/reset-default', {
    method: 'POST',
  });
}

export function createProgramSession(
  session: Omit<ProgramSession, 'id'>
): Promise<{ session: ProgramSession; program: ProgramPayload }> {
  return requestJson<{ session: ProgramSession; program: ProgramPayload }>('/api/program/sessions', {
    method: 'POST',
    body: JSON.stringify(session),
  });
}

export function patchProgramSession(
  id: string,
  patch: Partial<ProgramSession>
): Promise<{ session: ProgramSession; program: ProgramPayload }> {
  return requestJson<{ session: ProgramSession; program: ProgramPayload }>(
    `/api/program/sessions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export function removeProgramSession(
  id: string
): Promise<{ deleted: boolean; program: ProgramPayload }> {
  return requestJson<{ deleted: boolean; program: ProgramPayload }>(
    `/api/program/sessions/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

export function fetchRecommendations(preferences: AttendeePreferences): Promise<RecommendResponse> {
  return requestJson<RecommendResponse>('/api/recommend', {
    method: 'POST',
    body: JSON.stringify(preferences),
  });
}

export function fetchSessionSummary(payload: SummaryRequest): Promise<SummaryResponse> {
  return requestJson<SummaryResponse>('/api/sessions/summary', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchSavedSchedule(scheduleId: string): Promise<{ schedule: SavedScheduleRecord | null }> {
  return requestJson<{ schedule: SavedScheduleRecord | null }>(
    `/api/schedules/${encodeURIComponent(scheduleId)}`
  );
}

export function saveAnonymousSchedule(
  scheduleId: string,
  sessionIds: string[],
  reasonsBySession: Record<string, string>
): Promise<{
  schedule: SavedScheduleRecord;
  countsBySession: Record<string, number>;
  uniqueSchedules: number;
}> {
  return requestJson(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'PUT',
    body: JSON.stringify({ sessionIds, reasonsBySession }),
  });
}

export function deleteAnonymousSchedule(
  scheduleId: string
): Promise<{ countsBySession: Record<string, number>; uniqueSchedules: number }> {
  return requestJson(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
    method: 'DELETE',
  });
}

export function fetchOrganizerSummary(): Promise<OrganizerSummary> {
  return requestJson<OrganizerSummary>('/api/organizer/summary');
}

export function fetchBazaarStats(): Promise<{ claimsByBooth: Record<string, number> }> {
  return requestJson<{ claimsByBooth: Record<string, number> }>('/api/bazaar/stats');
}

export function claimBazaarCode(
  boothId: string
): Promise<{ boothId: string; claims: number; discountCode: string; discountLabel?: string }> {
  return requestJson(`/api/bazaar/${encodeURIComponent(boothId)}/claim`, {
    method: 'POST',
  });
}

export function sendMasconGuideChat(payload: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  profile: {
    ageGroups: Array<'kids' | 'youth' | 'adults'>;
    vibe: 'learn' | 'fun' | 'exploring' | null;
    duration: '1-hour' | 'half-day' | 'full-day';
    interests: string[];
  };
  itinerarySessionIds: string[];
  savedSessionIds: string[];
}): Promise<{
  reply: string;
  action?:
    | { type: 'update_vibe'; vibe: 'learn' | 'fun' | 'exploring'; label: string }
    | {
        type: 'swap_session';
        removeSessionId: string;
        addSessionId: string;
        reason: string;
        label: string;
      };
}> {
  return requestJson('/api/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
