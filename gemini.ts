import { GoogleGenAI } from '@google/genai';
import { SAMPLE_BAZAAR_STANDS, suggestBazaarStands } from '../shared/bazaar.ts';
import {
  AGE_GROUP_LABELS,
  buildSeatFillerNudge,
  formatWalkTransition,
  getFamilyMeetupSpot,
  inferAgeGroupsForSession,
  inferMcCormickArea,
  inferVibesForSession,
} from '../shared/mascon.ts';
import {
  compareSessionsChronologically,
  formatTimeRange,
  normalizeDay,
  sessionMatchesAvailability,
  sessionsOverlap,
} from '../shared/time.ts';
import type {
  AgeGroupId,
  AttendeePreferences,
  ChatAction,
  ChatRequest,
  ChatResponse,
  McCormickArea,
  ParsedProgramResponse,
  ProgramSession,
  RecommendResponse,
  RecommendedSessionItem,
  SummaryResponse,
  TimelineBlock,
  VibeId,
} from '../shared/types.ts';
import { sanitizeSession } from './store.ts';

const MODEL = 'gemini-helium';

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function toOneLineReason(raw: string): string {
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'Matches your selected vibe, interests, and open time.';
  const firstSentenceMatch = singleLine.match(/^.+?[.!?](?:\s|$)/);
  const sentence = firstSentenceMatch ? firstSentenceMatch[0].trim() : singleLine;
  return sentence.length > 180 ? `${sentence.slice(0, 177).trim()}...` : sentence;
}

export async function recommendSessionsWithGemini(
  program: ProgramSession[],
  countsBySession: Record<string, number>,
  preferences: AttendeePreferences
): Promise<RecommendResponse> {
  if (program.length === 0) {
    throw new Error(
      'No MASCON 2026 program has been loaded yet. Open Sync Official Schedule in the top menu first.'
    );
  }

  const ai = getClient();
  const validAgeGroups: AgeGroupId[] =
    preferences.ageGroups.length > 0 ? preferences.ageGroups : ['adults'];
  const familyMode = preferences.ageGroups.length > 1;

  const candidateSessions = program.filter((s) =>
    sessionMatchesAvailability(s, preferences.selectedDays, preferences.selectedPeriods)
  );

  const pool = candidateSessions.length > 0 ? candidateSessions : program;
  const usedFallbackPool = candidateSessions.length === 0;

  const compactProgram = pool.map((s) => ({
    id: s.id,
    title: s.title,
    day: s.day,
    startTime: s.startTime,
    endTime: s.endTime,
    room: s.room,
    mcCormickArea: inferMcCormickArea(s),
    track: s.track ?? '',
    speaker: s.speaker ?? '',
    description: s.description ?? '',
    ageGroups: inferAgeGroupsForSession(s),
    vibes: inferVibesForSession(s),
    seatsRemaining: Math.max(0, s.capacity - (countsBySession[s.id] ?? 0)),
    capacity: s.capacity,
  }));

  const vibeDescriptions: Record<string, string> = {
    learn: 'Here to Learn — prioritize lectures, workshops, and deeper takeaways.',
    fun: 'Here to Have Fun — prioritize interactive activities, youth/kids fun, food, and lively Bazaar stops.',
    exploring: 'Just Exploring — balanced mix of top talks, quick walk-throughs, and must-see Bazaar booths.',
  };

  const durationGuidance: Record<string, string> = {
    '1-hour': '1 Hour — pick 1 to 2 tightly focused time blocks (~1 hour span).',
    'half-day': 'Half Day — pick 3 to 4 time blocks (~3 to 5 hour span).',
    'full-day': 'Full Day — pick 5 to 7 time blocks building a full-day timeline.',
  };

  const combinedInterests = Array.from(
    new Set([
      ...(preferences.interests ?? []),
      ...(preferences.interestTopics ?? []),
      ...(preferences.interestNote?.trim() ? [preferences.interestNote.trim()] : []),
    ])
  );

  const attendeeProfile = {
    event: 'MASCON 2026 · McCormick Place, Chicago (Dec 26–28, 2026)',
    whoIsThisPlanFor: validAgeGroups.map((g) => AGE_GROUP_LABELS[g]),
    familySplitAndSync: familyMode,
    mainVibe: vibeDescriptions[preferences.vibe] ?? vibeDescriptions.exploring,
    timeAvailable: durationGuidance[preferences.duration] ?? durationGuidance['half-day'],
    interests: combinedInterests.length > 0 ? combinedInterests : ['General highlights'],
    preferredDays: preferences.selectedDays.length > 0 ? preferences.selectedDays : 'Any day',
  };

  const systemInstruction = [
    'You are the itinerary architect for Sync — voice-first navigation debuting at MASCON 2026 (McCormick Place, Chicago, Dec 26–28, 2026).',
    'McCormick Place key areas: Main Hall, Lecture Rooms, Youth Area, and Bazaar (North Building Hall B1).',
    'STRICT RULES:',
    '1. Recommend ONLY sessions whose exact `id` appears in the provided OFFICIAL PROGRAM list. Never invent, alter, or merge sessions.',
    '2. If familySplitAndSync is false: NO two recommended sessions may overlap in day/time.',
    '3. If familySplitAndSync is true: align PARALLEL sessions in the same time block assigned to different `targetAgeGroups` (values strictly from "kids", "youth", "adults"), so each age group has ZERO overlapping sessions and the family can sync up afterward. For every item assign the best-fitting `targetAgeGroups`. Include a practical `meetupSpot` at McCormick Place where the family can reunite.',
    '4. Strongly match the main vibe (Here to Learn = lectures/workshops; Here to Have Fun = interactive/youth/kids/food/Bazaar; Just Exploring = balanced mix).',
    '5. Match the total span to timeAvailable (1 Hour, Half Day, or Full Day).',
    '6. Provide a crisp ONE-LINE reason (max 22 words, single sentence, plain language, no markdown, no hype) for each session.',
    '7. Prefer sessions with open seats when options are similarly relevant.',
    '8. Never ask for or mention names, emails, or contact details.',
    '9. Output only valid JSON matching the schema.',
  ].join('\n');

  const prompt = [
    'ATTENDEE PREFERENCES:',
    JSON.stringify(attendeeProfile, null, 2),
    '',
    'OFFICIAL PROGRAM (choose strictly from these IDs):',
    JSON.stringify(compactProgram, null, 2),
    '',
    'Return a concise one-sentence summary, an optional overall meetupSpot for McCormick Place, and the ordered recommendations with targetAgeGroups for each.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: {
            type: 'string',
            description: 'One concise sentence summarizing why this itinerary fits.',
          },
          meetupSpot: {
            type: 'string',
            description: 'Suggested McCormick Place family meetup spot if multiple age groups are selected.',
          },
          recommendations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                sessionId: {
                  type: 'string',
                  description: 'Exact id copied from OFFICIAL PROGRAM.',
                },
                reason: {
                  type: 'string',
                  description: 'One concise sentence (under 22 words) explaining why this session fits.',
                },
                targetAgeGroups: {
                  type: 'array',
                  items: {
                    type: 'string',
                    enum: ['kids', 'youth', 'adults'],
                  },
                },
              },
              required: ['sessionId', 'reason'],
            },
          },
        },
        required: ['summary', 'recommendations'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty recommendation. Please try again.');
  }

  let parsed: {
    summary?: string;
    meetupSpot?: string;
    recommendations?: Array<{
      sessionId?: string;
      reason?: string;
      targetAgeGroups?: string[];
    }>;
  };

  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Could not parse itinerary response. Please try again.');
  }

  const programMap = new Map(program.map((s) => [s.id, s]));
  const rawItems = Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
  const validAgeSet = new Set<AgeGroupId>(validAgeGroups);

  const validItems: RecommendedSessionItem[] = [];
  const seenIds = new Set<string>();

  for (const item of rawItems) {
    const id = typeof item?.sessionId === 'string' ? item.sessionId.trim() : '';
    if (!id || seenIds.has(id)) continue;
    const session = programMap.get(id);
    if (!session) continue;
    if (
      !usedFallbackPool &&
      !sessionMatchesAvailability(session, preferences.selectedDays, preferences.selectedPeriods)
    ) {
      continue;
    }

    const assignedAges = Array.isArray(item.targetAgeGroups)
      ? Array.from(
          new Set(
            item.targetAgeGroups.filter(
              (g): g is AgeGroupId =>
                (g === 'kids' || g === 'youth' || g === 'adults') && validAgeSet.has(g)
            )
          )
        )
      : [];

    seenIds.add(id);
    validItems.push({
      sessionId: session.id,
      reason: toOneLineReason(typeof item.reason === 'string' ? item.reason : ''),
      session,
      savedCount: countsBySession[session.id] ?? 0,
      area: inferMcCormickArea(session),
      targetAgeGroups: assignedAges.length > 0 ? assignedAges : validAgeGroups,
    });
  }

  validItems.sort((a, b) => compareSessionsChronologically(a.session, b.session));

  // Enforce non-overlap: globally in single-age mode, per-age-group in family split-and-sync mode.
  const accepted: RecommendedSessionItem[] = [];
  let droppedForOverlap = 0;

  for (const candidate of validItems) {
    if (!familyMode) {
      const conflict = accepted.some((picked) => sessionsOverlap(picked.session, candidate.session));
      if (conflict) {
        droppedForOverlap += 1;
        continue;
      }
      accepted.push(candidate);
    } else {
      const freeAgeGroups = candidate.targetAgeGroups.filter((age) => {
        return !accepted.some(
          (picked) =>
            picked.targetAgeGroups.includes(age) &&
            sessionsOverlap(picked.session, candidate.session)
        );
      });
      if (freeAgeGroups.length === 0) {
        droppedForOverlap += 1;
        continue;
      }
      accepted.push({ ...candidate, targetAgeGroups: freeAgeGroups });
    }
  }

  // Group into chronological TimelineBlocks (parallel sessions share a split block in family mode)
  const blocks: TimelineBlock[] = [];
  for (const item of accepted) {
    const overlappingBlock = familyMode
      ? blocks.find(
          (b) =>
            normalizeDay(b.day) === normalizeDay(item.session.day) &&
            b.items.some((existing) => sessionsOverlap(existing.session, item.session))
        )
      : undefined;

    if (overlappingBlock) {
      overlappingBlock.items.push(item);
      overlappingBlock.isSplit = true;
    } else {
      blocks.push({
        id: `block-${blocks.length + 1}-${item.session.id}`,
        day: item.session.day,
        timeLabel: formatTimeRange(item.session.startTime, item.session.endTime),
        isSplit: false,
        items: [item],
      });
    }
  }

  // Attach McCormick Place walking times and meetup spots between blocks and inside split blocks
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    const blockAreas = block.items.map((it) => it.area);

    if (block.isSplit && block.items.length > 1) {
      block.meetupSpot = getFamilyMeetupSpot(blockAreas);
    }

    if (i > 0) {
      const prevBlock = blocks[i - 1];
      if (normalizeDay(prevBlock.day) === normalizeDay(block.day)) {
        const fromArea: McCormickArea = prevBlock.items[0].area;
        const toArea: McCormickArea = block.items[0].area;
        block.walkNote = formatWalkTransition(fromArea, toArea);
      }
    }
  }

  const allAreas = accepted.map((it) => it.area);
  const overallMeetupSpot = familyMode
    ? typeof parsed.meetupSpot === 'string' && parsed.meetupSpot.trim()
      ? parsed.meetupSpot.trim().slice(0, 140)
      : allAreas.length > 0
      ? getFamilyMeetupSpot(allAreas)
      : undefined
    : undefined;

  const pickedIds = new Set(accepted.map((a) => a.sessionId));
  const seatFillerNudge = buildSeatFillerNudge(
    program,
    countsBySession,
    preferences.vibe,
    combinedInterests,
    pickedIds
  );

  const suggestedBazaarStands = suggestBazaarStands(preferences, 4);

  const notices: string[] = [];
  if (usedFallbackPool) {
    notices.push(
      'No sessions matched your exact time window, so picks were drawn from the full program.'
    );
  }
  if (droppedForOverlap > 0) {
    notices.push(
      `${droppedForOverlap} overlapping suggestion${droppedForOverlap === 1 ? ' was' : 's were'} automatically removed to keep schedules conflict-free.`
    );
  }

  return {
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? toOneLineReason(parsed.summary)
        : `Built ${blocks.length} timeline block${blocks.length === 1 ? '' : 's'} from the official MASCON 2026 program.`,
    familyMode,
    overallMeetupSpot,
    recommendations: accepted,
    blocks,
    seatFillerNudge,
    suggestedBazaarStands,
    notice: notices.length > 0 ? notices.join(' ') : undefined,
  };
}

export async function generateAgeTailoredSummaryWithGemini(
  session: ProgramSession,
  ageGroup: AgeGroupId
): Promise<SummaryResponse> {
  const ai = getClient();

  const toneInstructions: Record<AgeGroupId, string> = {
    kids: 'Simple, warm, story-based language for Kids (ages 5–12). Easy words, concrete images, no jargon. Max 16 words per bullet.',
    youth:
      'Actionable, relatable, campus- and life-focused language for Youth (ages 13–22). Mention practical habits or friend/school takeaways. Max 18 words per bullet.',
    adults:
      'Practical, thoughtful, family- and community-focused language for Adults (ages 23+). Clear takeaways they can apply right away. Max 20 words per bullet.',
  };

  const systemInstruction = [
    'You write a 3-bullet summary of a MASCON 2026 conference session tailored to a specific age group.',
    `AUDIENCE TONE: ${toneInstructions[ageGroup]}`,
    'STRICT RULES:',
    '1. Base bullets strictly on the provided session title, track, speaker, and description. Never invent facts, dates, or quotes.',
    '2. Return EXACTLY 3 concise plain-text bullets (no leading dashes, numbers, emojis, or markdown).',
    '3. Keep each bullet to one crisp sentence.',
  ].join('\n');

  const input = [
    `Title: ${session.title}`,
    `Day/Time: ${session.day}, ${session.startTime} – ${session.endTime}`,
    `Room: ${session.room} (${inferMcCormickArea(session)})`,
    session.track ? `Track: ${session.track}` : '',
    session.speaker ? `Speaker: ${session.speaker}` : '',
    session.description ? `Description: ${session.description}` : 'Description: (Use title and track thoughtfully without inventing unstated specifics.)',
    `Target audience: ${AGE_GROUP_LABELS[ageGroup]}`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: systemInstruction,
    input,
    store: false,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          bullets: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exactly three concise age-tailored takeaway bullets.',
          },
        },
        required: ['bullets'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Could not generate a summary right now. Please try again.');
  }

  let parsed: { bullets?: unknown };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Could not parse the generated summary. Please try again.');
  }

  const bullets = Array.isArray(parsed.bullets)
    ? parsed.bullets
        .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
        .map((b) => b.replace(/^[-•*\d.)\s]+/, '').trim())
        .slice(0, 3)
    : [];

  if (bullets.length === 0) {
    throw new Error('Gemini returned an empty summary. Please try again.');
  }

  return {
    sessionId: session.id,
    ageGroup,
    ageLabel: AGE_GROUP_LABELS[ageGroup],
    bullets,
  };
}

export async function parseProgramWithGemini(rawText: string): Promise<ParsedProgramResponse> {
  const trimmed = rawText.trim();
  if (trimmed.length < 10) {
    throw new Error('Paste at least one session with a title and time before importing.');
  }
  if (trimmed.length > 100000) {
    throw new Error('Program text is too large (max 100,000 characters). Split it into smaller batches.');
  }

  const ai = getClient();

  const systemInstruction = [
    'You extract structured conference program sessions from Whova agenda exports (CSV, Excel rows, JSON), tables, PDFs, or pasted text.',
    'Recognize Whova column aliases such as: Session Title / Title / Name, Description / Summary, Speakers / Speaker, Tracks / Track / Category, Locations / Location / Room, Date / Day, Start Time / Start, End Time / End, Capacity.',
    'STRICT RULES:',
    '1. Extract ONLY real sessions explicitly present in the input. Never invent extra sessions.',
    '2. Format startTime and endTime cleanly in 12-hour format like "9:30 AM" or "2:00 PM". If only a start time is given, assume a 60-minute duration and note that in warnings.',
    '3. Keep day consistent (e.g., "Dec 26", "Dec 27", "Dec 28", or the exact date/day heading from the input).',
    '4. If room/location is missing, use "TBD".',
    '5. If room capacity is explicitly written, extract it as an integer and set capacityEstimated=false. If capacity is missing, set capacity=50 and capacityEstimated=true.',
    '6. AUTO-TAG every session with:',
    '   - ageGroups: non-empty array chosen from "kids" (5-12), "youth" (13-22), "adults" (23+).',
    '   - vibes: non-empty array chosen from "learn" (lectures/workshops/deep talks), "fun" (interactive/games/food/kids/youth fun/lively bazaar), "exploring" (balanced talks/tours/art/travel/bazaar walk-throughs).',
    '7. Output valid JSON matching the schema.',
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: systemInstruction,
    input: `RAW PROGRAM / WHOVA AGENDA INPUT:\n${trimmed}`,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          sessions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                day: { type: 'string' },
                startTime: { type: 'string' },
                endTime: { type: 'string' },
                room: { type: 'string' },
                capacity: { type: 'integer' },
                capacityEstimated: { type: 'boolean' },
                track: { type: 'string' },
                speaker: { type: 'string' },
                description: { type: 'string' },
                ageGroups: {
                  type: 'array',
                  items: { type: 'string', enum: ['kids', 'youth', 'adults'] },
                },
                vibes: {
                  type: 'array',
                  items: { type: 'string', enum: ['learn', 'fun', 'exploring'] },
                },
              },
              required: ['title', 'day', 'startTime', 'endTime', 'room', 'capacity', 'capacityEstimated', 'ageGroups', 'vibes'],
            },
          },
          warnings: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['sessions', 'warnings'],
      },
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned no sessions from the pasted text.');
  }

  let parsed: { sessions?: Array<Partial<ProgramSession>>; warnings?: string[] };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Could not parse extracted sessions. Try pasting a cleaner list or table.');
  }

  const sessions = Array.isArray(parsed.sessions)
    ? parsed.sessions
        .map((s, idx) => sanitizeSession(s, idx))
        .filter((s): s is ProgramSession => s !== null)
    : [];

  const used = new Set<string>();
  const deduped = sessions
    .map((s) => {
      let id = s.id;
      let counter = 2;
      while (used.has(id)) {
        id = `${s.id.slice(0, 56)}-${counter}`;
        counter += 1;
      }
      used.add(id);
      return { ...s, id };
    })
    .sort(compareSessionsChronologically);

  const warnings = Array.isArray(parsed.warnings)
    ? parsed.warnings
        .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
        .slice(0, 12)
    : [];

  const estimatedCount = deduped.filter((s) => s.capacityEstimated).length;
  if (estimatedCount > 0) {
    warnings.unshift(
      `${estimatedCount} session${estimatedCount === 1 ? '' : 's'} had no room capacity listed and defaulted to 50 seats. Please confirm before saving.`
    );
  }

  return { sessions: deduped, warnings };
}

export async function chatWithMasconGuide(
  program: ProgramSession[],
  countsBySession: Record<string, number>,
  request: ChatRequest
): Promise<ChatResponse> {
  const ai = getClient();

  const programMap = new Map(program.map((s) => [s.id, s]));
  const itinerarySessions = request.itinerarySessionIds
    .map((id) => programMap.get(id))
    .filter((s): s is ProgramSession => Boolean(s));
  const savedSessions = request.savedSessionIds
    .map((id) => programMap.get(id))
    .filter((s): s is ProgramSession => Boolean(s));

  const vibeLabels: Record<VibeId, string> = {
    learn: 'Here to Learn',
    fun: 'Here to Have Fun',
    exploring: 'Just Exploring',
  };

  const compactProgram = program.slice(0, 60).map((s) => ({
    id: s.id,
    title: s.title,
    day: s.day,
    time: `${s.startTime}–${s.endTime}`,
    room: s.room,
    area: inferMcCormickArea(s),
    track: s.track ?? '',
    ageGroups: inferAgeGroupsForSession(s),
    vibes: inferVibesForSession(s),
    seatsOpen: Math.max(0, s.capacity - (countsBySession[s.id] ?? 0)),
    description: (s.description ?? '').slice(0, 180),
  }));

  const compactBazaar = SAMPLE_BAZAAR_STANDS.map((b) => ({
    id: b.id,
    name: b.name,
    boothNumber: b.boothNumber,
    aisle: b.aisle,
    category: b.category,
    ageFit: b.ageGroups.map((g) => AGE_GROUP_LABELS[g]).join(', '),
    promo: b.promoTag,
    sponsored: b.sponsored,
    discountCode: b.discountCode ?? '',
  }));

  const contextBlock = {
    venue: 'McCormick Place, Chicago (Main Hall, Lecture Rooms, Youth Area, Bazaar in North Building Hall B1)',
    attendeeProfile: {
      ageGroups:
        request.profile.ageGroups.length > 0
          ? request.profile.ageGroups.map((g) => AGE_GROUP_LABELS[g])
          : ['Not set yet'],
      vibe: request.profile.vibe ? vibeLabels[request.profile.vibe] : 'Not chosen yet',
      duration: request.profile.duration,
      interests: request.profile.interests,
    },
    currentItinerary: itinerarySessions.map((s) => ({
      id: s.id,
      title: s.title,
      day: s.day,
      time: `${s.startTime}–${s.endTime}`,
      room: s.room,
      area: inferMcCormickArea(s),
    })),
    savedSchedule: savedSessions.map((s) => ({
      id: s.id,
      title: s.title,
      day: s.day,
      time: `${s.startTime}–${s.endTime}`,
      room: s.room,
      area: inferMcCormickArea(s),
    })),
    officialProgramSessions: compactProgram,
    bazaarStandsHallB1: compactBazaar,
  };

  const recentHistory = request.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Attendee' : 'Guide'}: ${m.text}`)
    .join('\n');

  const systemInstruction = [
    'You are Sync Guide, a concise voice-first floor-navigation assistant for Sync — debuting at MASCON 2026 (McCormick Place, Chicago, Dec 26–28, 2026).',
    'STYLE RULES (CRITICAL):',
    '1. The attendee is walking on a crowded convention floor. Keep EVERY reply under 3 short sentences (max ~55 words total).',
    '2. Give clear visual landmarks and exact room/booth numbers (e.g., "Head down to North Building Hall B1, pass the main aisle, and look for Booth #432 on your left.").',
    '3. Use plain conversational text. No bullet lists, no bold markdown, no fluff, no greetings.',
    '4. Only reference REAL session IDs, rooms, and titles from `officialProgramSessions` and REAL booths from `bazaarStandsHallB1`. If no program sessions are loaded yet, say so clearly in one sentence and still help with Bazaar booths or profile updates.',
    '5. When summarizing the next lecture, rewrite it warmly in 2 short sentences tuned to their selected age groups.',
    '6. Never ask for names, emails, or contact details.',
    'ACTION RULES:',
    '- If the user wants to switch their vibe (e.g. to Learn, Have Fun, or Exploring), set actionType="update_vibe" and vibe to "learn", "fun", or "exploring".',
    '- If the user wants to swap a stop in their itinerary/saved schedule with another REAL session from officialProgramSessions, set actionType="swap_session", removeSessionId (from their itinerary/savedSchedule), addSessionId (from officialProgramSessions), and a short one-line reason.',
    '- Otherwise set actionType="none".',
  ].join('\n');

  const prompt = [
    'LIVE CONTEXT:',
    JSON.stringify(contextBlock),
    '',
    recentHistory ? `RECENT CHAT:\n${recentHistory}\n` : '',
    `ATTENDEE MESSAGE: ${request.message}`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: {
            type: 'string',
            description: 'Under 3 short plain-text sentences with clear McCormick Place landmarks.',
          },
          actionType: {
            type: 'string',
            enum: ['none', 'update_vibe', 'swap_session'],
          },
          vibe: {
            type: 'string',
            enum: ['learn', 'fun', 'exploring'],
          },
          removeSessionId: { type: 'string' },
          addSessionId: { type: 'string' },
          swapReason: { type: 'string' },
          actionLabel: { type: 'string' },
        },
        required: ['reply', 'actionType'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Sync Guide could not reply right now. Please try again.');
  }

  let parsed: {
    reply?: string;
    actionType?: string;
    vibe?: string;
    removeSessionId?: string;
    addSessionId?: string;
    swapReason?: string;
    actionLabel?: string;
  };

  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Could not read Sync Guide response. Please try again.');
  }

  const reply =
    typeof parsed.reply === 'string' && parsed.reply.trim()
      ? parsed.reply.replace(/\s+/g, ' ').trim()
      : 'Check your saved schedule or head toward the Grand Concourse info desk for directions.';

  let action: ChatAction | undefined;

  if (
    parsed.actionType === 'update_vibe' &&
    (parsed.vibe === 'learn' || parsed.vibe === 'fun' || parsed.vibe === 'exploring')
  ) {
    action = {
      type: 'update_vibe',
      vibe: parsed.vibe,
      label:
        parsed.actionLabel?.trim() || `Switch vibe to ${vibeLabels[parsed.vibe]}`,
    };
  } else if (
    parsed.actionType === 'swap_session' &&
    typeof parsed.removeSessionId === 'string' &&
    typeof parsed.addSessionId === 'string'
  ) {
    const removeSession = programMap.get(parsed.removeSessionId.trim());
    const addSession = programMap.get(parsed.addSessionId.trim());
    if (removeSession && addSession && removeSession.id !== addSession.id) {
      action = {
        type: 'swap_session',
        removeSessionId: removeSession.id,
        addSessionId: addSession.id,
        reason: toOneLineReason(
          parsed.swapReason || `Swapped in to match your current vibe and interests.`
        ),
        label: `Swap "${removeSession.title}" → "${addSession.title}"`,
      };
    }
  }

  return { reply, action };
}
