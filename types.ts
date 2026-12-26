export interface ProgramSession {
  id: string;
  title: string;
  day: string;
  startTime: string;
  endTime: string;
  room: string;
  capacity: number;
  track?: string;
  speaker?: string;
  description?: string;
  capacityEstimated?: boolean;
  ageGroups?: AgeGroupId[];
  vibes?: VibeId[];
}

export interface TimeWindow {
  id: string;
  day: string;
  period: 'morning' | 'midday' | 'afternoon' | 'evening' | 'all-day';
  label: string;
  startMinutes: number;
  endMinutes: number;
}

export type AgeGroupId = 'kids' | 'youth' | 'adults';
export type VibeId = 'learn' | 'fun' | 'exploring';
export type DurationId = '1-hour' | 'half-day' | 'full-day';

export type McCormickArea =
  | 'Main Hall'
  | 'Lecture Rooms'
  | 'Youth Area'
  | 'Bazaar (North Building Hall B1)';

export interface AttendeePreferences {
  ageGroups: AgeGroupId[];
  vibe: VibeId;
  duration: DurationId;
  interests: string[];
  interestTopics?: string[];
  interestNote?: string;
  helpWith?: string;
  selectedDays: string[];
  selectedPeriods: Array<'morning' | 'midday' | 'afternoon' | 'evening'>;
  availabilityNote?: string;
}

export interface RecommendedSessionItem {
  sessionId: string;
  reason: string;
  session: ProgramSession;
  savedCount: number;
  area: McCormickArea;
  targetAgeGroups: AgeGroupId[];
}

export interface TimelineBlock {
  id: string;
  day: string;
  timeLabel: string;
  isSplit: boolean;
  items: RecommendedSessionItem[];
  walkNote?: string;
  meetupSpot?: string;
}

export interface SeatFillerNudge {
  sessionId: string;
  title: string;
  room: string;
  area: McCormickArea;
  seatsOpen: number;
  startsInMinutes: number;
  perkCode: string;
  perkLabel: string;
  message: string;
  simulated: boolean;
}

export type BazaarCategory =
  | 'Food & Sweets'
  | 'Clothing & Hijabs'
  | 'Books & Art'
  | 'Hajj & Travel'
  | 'Youth & Tech'
  | 'Charity';

export interface BazaarStand {
  id: string;
  name: string;
  boothNumber: string;
  aisle: string;
  category: BazaarCategory;
  ageGroups: AgeGroupId[];
  promoTag: string;
  description: string;
  sponsored: boolean;
  discountCode?: string;
  discountLabel?: string;
}

export interface SuggestedBazaarStand {
  stand: BazaarStand;
  reason: string;
}

export interface RecommendResponse {
  summary: string;
  familyMode: boolean;
  overallMeetupSpot?: string;
  recommendations: RecommendedSessionItem[];
  blocks: TimelineBlock[];
  seatFillerNudge?: SeatFillerNudge;
  suggestedBazaarStands?: SuggestedBazaarStand[];
  notice?: string;
}

export interface SummaryRequest {
  sessionId: string;
  ageGroup: AgeGroupId;
}

export interface SummaryResponse {
  sessionId: string;
  ageGroup: AgeGroupId;
  ageLabel: string;
  bullets: string[];
}

export type ProgramSource = 'official-preload' | 'whova-sync' | 'manual';

export interface ProgramPayload {
  sessions: ProgramSession[];
  countsBySession: Record<string, number>;
  uniqueSchedules: number;
  updatedAt: string | null;
  source?: ProgramSource;
  sourceLabel?: string;
}

export interface SavedScheduleRecord {
  id: string;
  sessionIds: string[];
  reasonsBySession: Record<string, string>;
  updatedAt: string;
}

export interface OrganizerSessionRow {
  session: ProgramSession;
  savedCount: number;
  remaining: number;
  occupancyPct: number;
  status: 'open' | 'filling' | 'full' | 'over';
}

export interface OrganizerSummary {
  totalSessions: number;
  uniqueSchedules: number;
  totalReservations: number;
  totalCapacity: number;
  nearOrFullCount: number;
  overCapacityCount: number;
  rows: OrganizerSessionRow[];
  updatedAt: string | null;
}

export interface ParsedProgramResponse {
  sessions: ProgramSession[];
  warnings: string[];
  sourceLabel?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  action?: ChatAction;
  actionApplied?: boolean;
}

export type ChatAction =
  | {
      type: 'update_vibe';
      vibe: VibeId;
      label: string;
    }
  | {
      type: 'swap_session';
      removeSessionId: string;
      addSessionId: string;
      reason: string;
      label: string;
    };

export interface ChatRequest {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  profile: {
    ageGroups: AgeGroupId[];
    vibe: VibeId | null;
    duration: DurationId;
    interests: string[];
  };
  itinerarySessionIds: string[];
  savedSessionIds: string[];
}

export interface ChatResponse {
  reply: string;
  action?: ChatAction;
}
