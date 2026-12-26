const ID_KEY = 'mascon_anonymous_schedule_id_v1';
const LOCAL_SCHEDULE_KEY = 'mascon_saved_schedule_v1';

export interface LocalSavedSchedule {
  sessionIds: string[];
  reasonsBySession: Record<string, string>;
  updatedAt: string;
}

function generateOpaqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sch_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const random = Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `sch_${random}`;
}

export function getOrCreateScheduleId(): string {
  try {
    const existing = window.localStorage.getItem(ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const created = generateOpaqueId();
    window.localStorage.setItem(ID_KEY, created);
    return created;
  } catch {
    return generateOpaqueId();
  }
}

export function loadLocalSchedule(): LocalSavedSchedule | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_SCHEDULE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalSavedSchedule>;
    if (!Array.isArray(parsed.sessionIds)) return null;
    return {
      sessionIds: parsed.sessionIds.filter((s): s is string => typeof s === 'string'),
      reasonsBySession:
        parsed.reasonsBySession && typeof parsed.reasonsBySession === 'object'
          ? parsed.reasonsBySession
          : {},
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function persistLocalSchedule(schedule: LocalSavedSchedule | null): void {
  try {
    if (!schedule || schedule.sessionIds.length === 0) {
      window.localStorage.removeItem(LOCAL_SCHEDULE_KEY);
      return;
    }
    window.localStorage.setItem(LOCAL_SCHEDULE_KEY, JSON.stringify(schedule));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}
