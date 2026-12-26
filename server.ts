import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  AttendeePreferences,
  ChatRequest,
  ProgramSession,
  ProgramSource,
} from './shared/types.ts';
import { SAMPLE_BAZAAR_STANDS } from './shared/bazaar.ts';
import {
  addSession,
  deleteSchedule,
  deleteSession,
  getBazaarClaims,
  getOrganizerSummary,
  getProgramPayload,
  getSchedule,
  isValidScheduleId,
  recordBazaarClaim,
  replaceProgram,
  resetToDefaultProgram,
  saveSchedule,
  updateSession,
} from './server/store.ts';
import {
  chatWithMasconGuide,
  generateAgeTailoredSummaryWithGemini,
  parseProgramWithGemini,
  recommendSessionsWithGemini,
} from './server/gemini.ts';

const PORT = Number(process.env.PORT) || 3000;

function formatApiError(err: unknown): { status: number; message: string } {
  const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
    return {
      status: 403,
      message: 'Please check your Gemini API key in Settings > Secrets and try again.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return {
      status: 429,
      message: 'Gemini request quota reached. Please wait a moment and try again.',
    };
  }
  if (/NOT_FOUND|404/i.test(message)) {
    return {
      status: 404,
      message: 'The requested resource or model was not found.',
    };
  }
  if (/GEMINI_API_KEY is not configured/i.test(message)) {
    return { status: 503, message };
  }
  return { status: 400, message };
}

function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const norm = ip.toLowerCase();
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (norm.startsWith('fe8') || norm.startsWith('fe9') || norm.startsWith('fea') || norm.startsWith('feb')) {
      return true;
    }
    if (norm.startsWith('::ffff:')) {
      return isPrivateOrReservedIp(norm.slice('::ffff:'.length));
    }
    return false;
  }
  return true;
}

async function fetchPublicAgendaText(rawUrl: string): Promise<string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid public https:// or http:// agenda URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Private or local network URLs cannot be fetched.');
  }
  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    throw new Error('Private or reserved IP addresses cannot be fetched.');
  }
  const resolved = await dns.lookup(hostname, { all: true });
  if (resolved.length === 0 || resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
    throw new Error('That host does not resolve to a public address.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        Accept: 'text/csv,application/json,text/plain,text/html;q=0.8,*/*;q=0.1',
        'User-Agent': 'Sync-Agenda-Importer/1.0',
      },
    });
    if (!response.ok) {
      throw new Error(`Could not fetch agenda URL (HTTP ${response.status}).`);
    }
    const maxBytes = 250 * 1024;
    const text = (await response.text()).slice(0, maxBytes);
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('text/html') || /<html|<body|<div/i.test(text.slice(0, 400))) {
      return text
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<\/(p|div|li|tr|h[1-6]|br)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }
    return text.trim();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Fetching that agenda URL timed out.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/program', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = await getProgramPayload();
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/program', async (req: Request, res: Response) => {
    try {
      const sessions = req.body?.sessions;
      if (!Array.isArray(sessions)) {
        res.status(400).json({ error: 'Expected a sessions array.' });
        return;
      }
      if (sessions.length > 500) {
        res.status(400).json({ error: 'Maximum of 500 sessions allowed.' });
        return;
      }
      const rawSource = req.body?.source;
      const source: ProgramSource =
        rawSource === 'whova-sync' || rawSource === 'official-preload' || rawSource === 'manual'
          ? rawSource
          : 'manual';
      const sourceLabel =
        typeof req.body?.sourceLabel === 'string' && req.body.sourceLabel.trim()
          ? req.body.sourceLabel.trim().slice(0, 100)
          : source === 'whova-sync'
          ? 'Official MASCON / Whova Agenda'
          : undefined;
      const payload = await replaceProgram(sessions as Partial<ProgramSession>[], {
        source,
        sourceLabel,
      });
      res.json(payload);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/program/parse', async (req: Request, res: Response) => {
    try {
      const rawText = req.body?.rawText;
      if (typeof rawText !== 'string') {
        res.status(400).json({ error: 'Please paste or upload agenda data to parse.' });
        return;
      }
      const result = await parseProgramWithGemini(rawText);
      res.json({
        ...result,
        sourceLabel:
          typeof req.body?.sourceLabel === 'string' && req.body.sourceLabel.trim()
            ? req.body.sourceLabel.trim().slice(0, 100)
            : 'Official MASCON / Whova Agenda',
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/program/sync-url', async (req: Request, res: Response) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!url) {
        res.status(400).json({ error: 'Enter a public agenda URL to sync.' });
        return;
      }
      const fetchedText = await fetchPublicAgendaText(url);
      if (fetchedText.length < 15) {
        res.status(400).json({ error: 'No readable schedule text was found at that URL.' });
        return;
      }
      const result = await parseProgramWithGemini(fetchedText.slice(0, 95000));
      const host = new URL(url).hostname;
      res.json({
        ...result,
        sourceLabel: `Synced from ${host}`,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/program/reset-default', async (_req: Request, res: Response) => {
    try {
      const payload = await resetToDefaultProgram();
      res.json(payload);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/program/sessions', async (req: Request, res: Response) => {
    try {
      const session = await addSession(req.body ?? {});
      const payload = await getProgramPayload();
      res.status(201).json({ session, program: payload });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.patch('/api/program/sessions/:id', async (req: Request, res: Response) => {
    try {
      const updated = await updateSession(req.params.id, req.body ?? {});
      if (!updated) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      const payload = await getProgramPayload();
      res.json({ session: updated, program: payload });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.delete('/api/program/sessions/:id', async (req: Request, res: Response) => {
    try {
      const deleted = await deleteSession(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      const payload = await getProgramPayload();
      res.json({ deleted: true, program: payload });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/schedules/:id', async (req: Request, res: Response) => {
    const id = req.params.id;
    if (!isValidScheduleId(id)) {
      res.status(400).json({ error: 'Invalid schedule ID.' });
      return;
    }
    const schedule = await getSchedule(id);
    if (!schedule) {
      res.json({ schedule: null });
      return;
    }
    res.json({ schedule });
  });

  app.put('/api/schedules/:id', async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      if (!isValidScheduleId(id)) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }
      const sessionIds = req.body?.sessionIds;
      if (!Array.isArray(sessionIds)) {
        res.status(400).json({ error: 'Expected a sessionIds array.' });
        return;
      }
      const reasonsBySession =
        req.body?.reasonsBySession && typeof req.body.reasonsBySession === 'object'
          ? (req.body.reasonsBySession as Record<string, string>)
          : {};

      const result = await saveSchedule(id, sessionIds, reasonsBySession);
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.delete('/api/schedules/:id', async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      if (!isValidScheduleId(id)) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }
      const result = await deleteSchedule(id);
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/recommend', async (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const validAgeGroups = new Set(['kids', 'youth', 'adults']);
      const validVibes = new Set(['learn', 'fun', 'exploring']);
      const validDurations = new Set(['1-hour', 'half-day', 'full-day']);
      const validPeriods = new Set(['morning', 'midday', 'afternoon', 'evening']);

      if (typeof body.vibe !== 'string' || !validVibes.has(body.vibe)) {
        res.status(400).json({
          error: 'Please choose your main vibe today before building your Sync plan.',
        });
        return;
      }

      const preferences: AttendeePreferences = {
        ageGroups: Array.isArray(body.ageGroups)
          ? Array.from(
              new Set(
                body.ageGroups.filter(
                  (g: unknown): g is 'kids' | 'youth' | 'adults' =>
                    typeof g === 'string' && validAgeGroups.has(g)
                )
              )
            )
          : [],
        vibe: body.vibe as 'learn' | 'fun' | 'exploring',
        duration:
          typeof body.duration === 'string' && validDurations.has(body.duration)
            ? (body.duration as '1-hour' | 'half-day' | 'full-day')
            : 'half-day',
        interests: Array.isArray(body.interests)
          ? body.interests
              .filter((t: unknown): t is string => typeof t === 'string')
              .map((t: string) => t.trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, 20)
          : [],
        interestTopics: Array.isArray(body.interestTopics)
          ? body.interestTopics.filter((t: unknown): t is string => typeof t === 'string').slice(0, 20)
          : [],
        interestNote: typeof body.interestNote === 'string' ? body.interestNote.slice(0, 500) : '',
        helpWith: typeof body.helpWith === 'string' ? body.helpWith.slice(0, 500) : '',
        selectedDays: Array.isArray(body.selectedDays)
          ? body.selectedDays.filter((d: unknown): d is string => typeof d === 'string').slice(0, 14)
          : [],
        selectedPeriods: Array.isArray(body.selectedPeriods)
          ? body.selectedPeriods.filter(
              (p: unknown): p is 'morning' | 'midday' | 'afternoon' | 'evening' =>
                typeof p === 'string' && validPeriods.has(p)
            )
          : [],
        availabilityNote:
          typeof body.availabilityNote === 'string' ? body.availabilityNote.slice(0, 300) : '',
      };

      const programPayload = await getProgramPayload();
      const result = await recommendSessionsWithGemini(
        programPayload.sessions,
        programPayload.countsBySession,
        preferences
      );
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/sessions/summary', async (req: Request, res: Response) => {
    try {
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const rawAge = typeof req.body?.ageGroup === 'string' ? req.body.ageGroup.trim() : '';
      if (!sessionId) {
        res.status(400).json({ error: 'Missing sessionId.' });
        return;
      }
      if (rawAge !== 'kids' && rawAge !== 'youth' && rawAge !== 'adults') {
        res.status(400).json({ error: 'ageGroup must be kids, youth, or adults.' });
        return;
      }
      const programPayload = await getProgramPayload();
      const session = programPayload.sessions.find((s) => s.id === sessionId);
      if (!session) {
        res.status(404).json({ error: 'Session not found in the official program.' });
        return;
      }
      const summary = await generateAgeTailoredSummaryWithGemini(session, rawAge);
      res.json(summary);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/organizer/summary', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const summary = await getOrganizerSummary();
      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/bazaar/stats', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const claimsByBooth = await getBazaarClaims();
      res.json({ claimsByBooth });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/bazaar/:boothId/claim', async (req: Request, res: Response) => {
    try {
      const boothId = req.params.boothId;
      const booth = SAMPLE_BAZAAR_STANDS.find((b) => b.id === boothId);
      if (!booth || !booth.discountCode) {
        res.status(404).json({ error: 'Bazaar offer not found.' });
        return;
      }
      const result = await recordBazaarClaim(boothId);
      res.json({ ...result, discountCode: booth.discountCode, discountLabel: booth.discountLabel });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Partial<ChatRequest>;
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 600) : '';
      if (!message) {
        res.status(400).json({ error: 'Enter a question for Sync Guide.' });
        return;
      }

      const validAges = new Set(['kids', 'youth', 'adults']);
      const validVibes = new Set(['learn', 'fun', 'exploring']);
      const validDurations = new Set(['1-hour', 'half-day', 'full-day']);

      const chatReq: ChatRequest = {
        message,
        history: Array.isArray(body.history)
          ? body.history
              .filter(
                (m): m is { role: 'user' | 'assistant'; text: string } =>
                  Boolean(m) &&
                  (m.role === 'user' || m.role === 'assistant') &&
                  typeof m.text === 'string'
              )
              .slice(-8)
              .map((m) => ({ role: m.role, text: m.text.slice(0, 500) }))
          : [],
        profile: {
          ageGroups: Array.isArray(body.profile?.ageGroups)
            ? body.profile.ageGroups.filter((g): g is 'kids' | 'youth' | 'adults' =>
                validAges.has(g)
              )
            : [],
          vibe:
            typeof body.profile?.vibe === 'string' && validVibes.has(body.profile.vibe)
              ? body.profile.vibe
              : null,
          duration:
            typeof body.profile?.duration === 'string' && validDurations.has(body.profile.duration)
              ? body.profile.duration
              : 'half-day',
          interests: Array.isArray(body.profile?.interests)
            ? body.profile.interests.filter((i): i is string => typeof i === 'string').slice(0, 15)
            : [],
        },
        itinerarySessionIds: Array.isArray(body.itinerarySessionIds)
          ? body.itinerarySessionIds.filter((id): id is string => typeof id === 'string').slice(0, 30)
          : [],
        savedSessionIds: Array.isArray(body.savedSessionIds)
          ? body.savedSessionIds.filter((id): id is string => typeof id === 'string').slice(0, 30)
          : [],
      };

      const programPayload = await getProgramPayload();
      const response = await chatWithMasconGuide(
        programPayload.sessions,
        programPayload.countsBySession,
        chatReq
      );
      res.json(response);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/tts/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
      defaultVoiceId: process.env.ELEVENLABS_VOICE_ID?.trim() || 'JBFqnCBsd6RMkjVDRZzb',
    });
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'ElevenLabs voice is not configured yet. Add ELEVENLABS_API_KEY in Settings > Secrets.',
        });
        return;
      }

      const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }
      const text = rawText.slice(0, 1500);

      const fallbackVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim() || 'JBFqnCBsd6RMkjVDRZzb';
      const requestedVoiceId =
        typeof req.body?.voiceId === 'string' ? req.body.voiceId.trim() : '';
      const voiceId = requestedVoiceId || fallbackVoiceId;

      if (!/^[a-zA-Z0-9_-]{8,64}$/.test(voiceId)) {
        res.status(400).json({ error: 'Invalid ElevenLabs Voice ID format.' });
        return;
      }

      const upstream = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text,
            model_id: 'eleven_flash_v2_5',
          }),
        }
      );

      if (!upstream.ok) {
        const errBody = await upstream.text().catch(() => '');
        const detail = errBody.slice(0, 240);
        if (upstream.status === 401 || upstream.status === 403) {
          res.status(403).json({
            error: 'ElevenLabs rejected the API key. Check ELEVENLABS_API_KEY in Settings > Secrets.',
          });
          return;
        }
        res.status(upstream.status).json({
          error: `ElevenLabs TTS failed (${upstream.status})${detail ? `: ${detail}` : '.'}`,
        });
        return;
      }

      const arrayBuffer = await upstream.arrayBuffer();
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(Buffer.from(arrayBuffer));
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Sync server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Sync server:', err);
  process.exit(1);
});
