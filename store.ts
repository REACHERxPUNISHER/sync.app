import fs from 'node:fs/promises';
import path from 'node:path';
import {
  compareSessionsChronologically,
  getOccupancyStatus,
} from '../shared/time.ts';
import { DEFAULT_MASCON_PROGRAM } from '../shared/defaultProgram.ts';
import type {
  AgeGroupId,
  OrganizerSessionRow,
  OrganizerSummary,
  ProgramPayload,
  ProgramSession,
  ProgramSource,
  SavedScheduleRecord,
  VibeId,
} from '../shared/types.ts';

interface StoreData {
  program: ProgramSession[];
  programUpdatedAt: string | null;
  programSource: ProgramSource;
  programSourceLabel: string;
  schedules: Record<string, SavedScheduleRecord>;
  bazaarClaims: Record<string, number>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'mascon-store.json');

const DEFAULT_SOURCE_LABEL = 'Official MASCON / Whova Agenda';

const EMPTY_STORE: StoreData = {
  program: [],
  programUpdatedAt: null,
  programSource: 'official-preload',
  programSourceLabel: DEFAULT_SOURCE_LABEL,
  schedules: {},
  bazaarClaims: {},
};

let cachedStore: StoreData | null = null;
let writeChain: Promise<void> = Promise.resolve();

function sanitizeId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function isValidScheduleId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}

export function sanitizeSession(raw: Partial<ProgramSession>, fallbackIndex = 0): ProgramSession | null {
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 180) : '';
  const day = typeof raw.day === 'string' ? raw.day.trim().slice(0, 60) : '';
  const startTime = typeof raw.startTime === 'string' ? raw.startTime.trim().slice(0, 30) : '';
  const endTime = typeof raw.endTime === 'string' ? raw.endTime.trim().slice(0, 30) : '';
  const room = typeof raw.room === 'string' ? raw.room.trim().slice(0, 80) : 'TBD';

  if (!title || !day || !startTime || !endTime) {
    return null;
  }

  const parsedCap = Number(raw.capacity);
  const capacity = Number.isFinite(parsedCap) && parsedCap >= 0 ? Math.min(Math.round(parsedCap), 50000) : 50;

  const baseId = typeof raw.id === 'string' && raw.id.trim()
    ? sanitizeId(raw.id)
    : sanitizeId(`${day}-${startTime}-${title}`) || `session-${fallbackIndex + 1}`;

  const validAges = new Set<AgeGroupId>(['kids', 'youth', 'adults']);
  const validVibes = new Set<VibeId>(['learn', 'fun', 'exploring']);
  const ageGroups = Array.isArray(raw.ageGroups)
    ? Array.from(
        new Set(raw.ageGroups.filter((g): g is AgeGroupId => typeof g === 'string' && validAges.has(g as AgeGroupId)))
      )
    : undefined;
  const vibes = Array.isArray(raw.vibes)
    ? Array.from(
        new Set(raw.vibes.filter((v): v is VibeId => typeof v === 'string' && validVibes.has(v as VibeId)))
      )
    : undefined;

  return {
    id: baseId || `session-${fallbackIndex + 1}`,
    title,
    day,
    startTime,
    endTime,
    room: room || 'TBD',
    capacity,
    track: typeof raw.track === 'string' && raw.track.trim() ? raw.track.trim().slice(0, 60) : undefined,
    speaker: typeof raw.speaker === 'string' && raw.speaker.trim() ? raw.speaker.trim().slice(0, 120) : undefined,
    description: typeof raw.description === 'string' && raw.description.trim() ? raw.description.trim().slice(0, 600) : undefined,
    capacityEstimated: Boolean(raw.capacityEstimated),
    ageGroups: ageGroups && ageGroups.length > 0 ? ageGroups : undefined,
    vibes: vibes && vibes.length > 0 ? vibes : undefined,
  };
}

function deduplicateSessionIds(sessions: ProgramSession[]): ProgramSession[] {
  const used = new Set<string>();
  return sessions.map((session, idx) => {
    let id = session.id || `session-${idx + 1}`;
    let counter = 2;
    while (used.has(id)) {
      id = `${session.id.slice(0, 56)}-${counter}`;
      counter += 1;
    }
    used.add(id);
    return { ...session, id };
  });
}

async function ensureLoaded(): Promise<StoreData> {
  if (cachedStore) return cachedStore;

  try {
    const raw = await fs.readFile(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const program = Array.isArray(parsed.program)
      ? deduplicateSessionIds(
          parsed.program
            .map((item, i) => sanitizeSession(item, i))
            .filter((item): item is ProgramSession => item !== null)
        ).sort(compareSessionsChronologically)
      : [];

    const schedules: Record<string, SavedScheduleRecord> = {};
    if (parsed.schedules && typeof parsed.schedules === 'object') {
      for (const [key, val] of Object.entries(parsed.schedules)) {
        if (!isValidScheduleId(key) || !val || typeof val !== 'object') continue;
        const record = val as Partial<SavedScheduleRecord>;
        const sessionIds = Array.isArray(record.sessionIds)
          ? Array.from(new Set(record.sessionIds.filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, 64))))
          : [];
        const reasonsBySession: Record<string, string> = {};
        if (record.reasonsBySession && typeof record.reasonsBySession === 'object') {
          for (const [sid, reason] of Object.entries(record.reasonsBySession)) {
            if (typeof reason === 'string' && sessionIds.includes(sid)) {
              reasonsBySession[sid] = reason.trim().slice(0, 260);
            }
          }
        }
        schedules[key] = {
          id: key,
          sessionIds,
          reasonsBySession,
          updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString(),
        };
      }
    }

    const bazaarClaims: Record<string, number> = {};
    if (parsed.bazaarClaims && typeof parsed.bazaarClaims === 'object') {
      for (const [k, v] of Object.entries(parsed.bazaarClaims)) {
        if (/^[a-z0-9-_]{3,40}$/i.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          bazaarClaims[k] = Math.round(v);
        }
      }
    }

    const source: ProgramSource =
      parsed.programSource === 'whova-sync' ||
      parsed.programSource === 'manual' ||
      parsed.programSource === 'official-preload'
        ? parsed.programSource
        : 'official-preload';

    cachedStore = {
      program,
      programUpdatedAt: typeof parsed.programUpdatedAt === 'string' ? parsed.programUpdatedAt : null,
      programSource: source,
      programSourceLabel:
        typeof parsed.programSourceLabel === 'string' && parsed.programSourceLabel.trim()
          ? parsed.programSourceLabel.trim().slice(0, 100)
          : DEFAULT_SOURCE_LABEL,
      schedules,
      bazaarClaims,
    };

    // Preload the official-format MASCON 2026 schedule if the store has no sessions yet
    if (cachedStore.program.length === 0) {
      cachedStore.program = [...DEFAULT_MASCON_PROGRAM].sort(compareSessionsChronologically);
      cachedStore.programUpdatedAt = new Date().toISOString();
      cachedStore.programSource = 'official-preload';
      cachedStore.programSourceLabel = DEFAULT_SOURCE_LABEL;
      await persist(cachedStore);
    }
  } catch {
    cachedStore = {
      ...EMPTY_STORE,
      program: [...DEFAULT_MASCON_PROGRAM].sort(compareSessionsChronologically),
      programUpdatedAt: new Date().toISOString(),
      programSource: 'official-preload',
      programSourceLabel: DEFAULT_SOURCE_LABEL,
      schedules: {},
      bazaarClaims: {},
    };
    await persist(cachedStore);
  }

  return cachedStore;
}

async function persist(store: StoreData): Promise<void> {
  writeChain = writeChain.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    await fs.rename(tmpPath, STORE_PATH);
  });
  await writeChain;
}

export function computeCounts(store: StoreData): {
  countsBySession: Record<string, number>;
  uniqueSchedules: number;
} {
  const validIds = new Set(store.program.map((s) => s.id));
  const countsBySession: Record<string, number> = {};
  for (const session of store.program) {
    countsBySession[session.id] = 0;
  }

  let uniqueSchedules = 0;
  for (const record of Object.values(store.schedules)) {
    const matched = record.sessionIds.filter((id) => validIds.has(id));
    if (matched.length > 0) {
      uniqueSchedules += 1;
      for (const sid of matched) {
        countsBySession[sid] = (countsBySession[sid] ?? 0) + 1;
      }
    }
  }

  return { countsBySession, uniqueSchedules };
}

export async function getProgramPayload(): Promise<ProgramPayload> {
  const store = await ensureLoaded();
  const { countsBySession, uniqueSchedules } = computeCounts(store);
  return {
    sessions: store.program,
    countsBySession,
    uniqueSchedules,
    updatedAt: store.programUpdatedAt,
    source: store.programSource,
    sourceLabel: store.programSourceLabel,
  };
}

export async function replaceProgram(
  rawSessions: Partial<ProgramSession>[],
  meta?: { source?: ProgramSource; sourceLabel?: string }
): Promise<ProgramPayload> {
  const store = await ensureLoaded();
  const sanitized = deduplicateSessionIds(
    rawSessions
      .map((item, i) => sanitizeSession(item, i))
      .filter((item): item is ProgramSession => item !== null)
  ).sort(compareSessionsChronologically);

  store.program = sanitized;
  store.programUpdatedAt = new Date().toISOString();
  if (meta?.source) {
    store.programSource = meta.source;
  }
  if (meta?.sourceLabel && meta.sourceLabel.trim()) {
    store.programSourceLabel = meta.sourceLabel.trim().slice(0, 100);
  }

  // Prune removed session IDs from anonymous schedules so counts stay clean
  const validIds = new Set(sanitized.map((s) => s.id));
  for (const [key, record] of Object.entries(store.schedules)) {
    const filteredIds = record.sessionIds.filter((id) => validIds.has(id));
    if (filteredIds.length === 0) {
      delete store.schedules[key];
    } else {
      const reasonsBySession: Record<string, string> = {};
      for (const sid of filteredIds) {
        if (record.reasonsBySession[sid]) {
          reasonsBySession[sid] = record.reasonsBySession[sid];
        }
      }
      store.schedules[key] = {
        ...record,
        sessionIds: filteredIds,
        reasonsBySession,
      };
    }
  }

  await persist(store);
  return getProgramPayload();
}

export async function resetToDefaultProgram(): Promise<ProgramPayload> {
  return replaceProgram(DEFAULT_MASCON_PROGRAM, {
    source: 'official-preload',
    sourceLabel: DEFAULT_SOURCE_LABEL,
  });
}

export async function addSession(raw: Partial<ProgramSession>): Promise<ProgramSession> {
  const store = await ensureLoaded();
  const created = sanitizeSession(raw, store.program.length);
  if (!created) {
    throw new Error('Title, day, start time, and end time are required.');
  }

  const used = new Set(store.program.map((s) => s.id));
  let uniqueId = created.id;
  let counter = 2;
  while (used.has(uniqueId)) {
    uniqueId = `${created.id.slice(0, 56)}-${counter}`;
    counter += 1;
  }
  const session: ProgramSession = { ...created, id: uniqueId };
  store.program = [...store.program, session].sort(compareSessionsChronologically);
  store.programUpdatedAt = new Date().toISOString();
  await persist(store);
  return session;
}

export async function updateSession(
  id: string,
  patch: Partial<ProgramSession>
): Promise<ProgramSession | null> {
  const store = await ensureLoaded();
  const idx = store.program.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const existing = store.program[idx];
  const merged = sanitizeSession(
    {
      ...existing,
      ...patch,
      id: existing.id,
      capacityEstimated: patch.capacity !== undefined ? false : existing.capacityEstimated,
    },
    idx
  );
  if (!merged) {
    throw new Error('Title, day, start time, and end time cannot be empty.');
  }

  store.program[idx] = merged;
  store.program.sort(compareSessionsChronologically);
  store.programUpdatedAt = new Date().toISOString();
  await persist(store);
  return merged;
}

export async function deleteSession(id: string): Promise<boolean> {
  const store = await ensureLoaded();
  const before = store.program.length;
  store.program = store.program.filter((s) => s.id !== id);
  if (store.program.length === before) return false;

  for (const [key, record] of Object.entries(store.schedules)) {
    const filteredIds = record.sessionIds.filter((sid) => sid !== id);
    if (filteredIds.length === 0) {
      delete store.schedules[key];
    } else if (filteredIds.length !== record.sessionIds.length) {
      const reasons = { ...record.reasonsBySession };
      delete reasons[id];
      store.schedules[key] = { ...record, sessionIds: filteredIds, reasonsBySession: reasons };
    }
  }

  store.programUpdatedAt = new Date().toISOString();
  await persist(store);
  return true;
}

export async function getSchedule(id: string): Promise<SavedScheduleRecord | null> {
  const store = await ensureLoaded();
  return store.schedules[id] ?? null;
}

export async function saveSchedule(
  id: string,
  rawSessionIds: string[],
  rawReasons: Record<string, string> = {}
): Promise<{
  schedule: SavedScheduleRecord;
  countsBySession: Record<string, number>;
  uniqueSchedules: number;
}> {
  const store = await ensureLoaded();
  const validIds = new Set(store.program.map((s) => s.id));
  const sessionIds = Array.from(
    new Set(rawSessionIds.filter((sid) => typeof sid === 'string' && validIds.has(sid)))
  );

  const reasonsBySession: Record<string, string> = {};
  for (const sid of sessionIds) {
    const r = rawReasons[sid];
    if (typeof r === 'string' && r.trim()) {
      reasonsBySession[sid] = r.replace(/\s+/g, ' ').trim().slice(0, 260);
    }
  }

  const record: SavedScheduleRecord = {
    id,
    sessionIds,
    reasonsBySession,
    updatedAt: new Date().toISOString(),
  };

  if (sessionIds.length === 0) {
    delete store.schedules[id];
  } else {
    store.schedules[id] = record;
  }

  await persist(store);
  const { countsBySession, uniqueSchedules } = computeCounts(store);
  return { schedule: record, countsBySession, uniqueSchedules };
}

export async function deleteSchedule(id: string): Promise<{
  countsBySession: Record<string, number>;
  uniqueSchedules: number;
}> {
  const store = await ensureLoaded();
  if (store.schedules[id]) {
    delete store.schedules[id];
    await persist(store);
  }
  const { countsBySession, uniqueSchedules } = computeCounts(store);
  return { countsBySession, uniqueSchedules };
}

export async function getOrganizerSummary(): Promise<OrganizerSummary> {
  const store = await ensureLoaded();
  const { countsBySession, uniqueSchedules } = computeCounts(store);

  let totalReservations = 0;
  let totalCapacity = 0;
  let nearOrFullCount = 0;
  let overCapacityCount = 0;

  const rows: OrganizerSessionRow[] = store.program.map((session) => {
    const savedCount = countsBySession[session.id] ?? 0;
    const remaining = session.capacity - savedCount;
    const { status, pct } = getOccupancyStatus(savedCount, session.capacity);

    totalReservations += savedCount;
    totalCapacity += session.capacity;
    if (status === 'filling' || status === 'full' || status === 'over') {
      nearOrFullCount += 1;
    }
    if (status === 'over') {
      overCapacityCount += 1;
    }

    return {
      session,
      savedCount,
      remaining,
      occupancyPct: pct,
      status,
    };
  });

  return {
    totalSessions: store.program.length,
    uniqueSchedules,
    totalReservations,
    totalCapacity,
    nearOrFullCount,
    overCapacityCount,
    rows,
    updatedAt: store.programUpdatedAt,
  };
}

export async function getBazaarClaims(): Promise<Record<string, number>> {
  const store = await ensureLoaded();
  return { ...store.bazaarClaims };
}

export async function recordBazaarClaim(boothId: string): Promise<{ boothId: string; claims: number }> {
  const store = await ensureLoaded();
  const safeId = sanitizeId(boothId);
  const next = (store.bazaarClaims[safeId] ?? 0) + 1;
  store.bazaarClaims[safeId] = next;
  await persist(store);
  return { boothId: safeId, claims: next };
}
