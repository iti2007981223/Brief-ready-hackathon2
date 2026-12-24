import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { registerShareRoutes } from './shareRoutes.ts';
import { createDefaultEssentials, normalizeEssentials } from './src/lib/essentials.ts';
import {
  MAX_RAW_INPUT_LENGTH,
  MIN_RAW_INPUT_LENGTH,
  makeId,
  runDeterministicExtraction,
  sanitizeInput,
} from './src/lib/extractor.ts';
import { calculateReadinessScore } from './src/lib/scoring.ts';
import type { BriefDocument, Deliverable, GapQuestion, Milestone, RiskItem } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const AI_MODEL = 'gemini-helium';
const AI_TIMEOUT_MS = 20000;

const ExtractRequestSchema = z.object({
  rawInput: z
    .string()
    .trim()
    .min(MIN_RAW_INPUT_LENGTH, `Input must be at least ${MIN_RAW_INPUT_LENGTH} characters.`)
    .max(MAX_RAW_INPUT_LENGTH, `Input exceeds ${MAX_RAW_INPUT_LENGTH.toLocaleString()} characters.`),
  ownerId: z.string().trim().max(128).optional(),
  clientName: z.string().trim().max(120).optional(),
  projectTitle: z.string().trim().max(160).optional(),
  strictness: z.enum(['balanced', 'strict']).optional(),
});

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return sanitizeInput(val).slice(0, maxLen) || fallback;
}

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function normalizeAiBrief(
  rawJson: Record<string, unknown>,
  rawInput: string,
  meta: {
    ownerId: string;
    clientName?: string;
    projectTitle?: string;
    strictness: 'balanced' | 'strict';
  },
  fallbackBrief: BriefDocument
): { brief: BriefDocument; warnings: string[] } {
  const nowIso = new Date().toISOString();

  const rawGoals = Array.isArray(rawJson.goals) ? rawJson.goals : [];
  const goals = rawGoals
    .map((g) => cleanStr(g, 200))
    .filter(Boolean)
    .slice(0, 12);

  const rawMetrics = Array.isArray(rawJson.goalMetrics) ? rawJson.goalMetrics : [];
  const goalMetrics = goals.map((_, idx) => cleanStr(rawMetrics[idx], 100));

  const rawDeliverables = Array.isArray(rawJson.deliverables) ? rawJson.deliverables : [];
  const deliverables: Deliverable[] = [];
  for (const item of rawDeliverables) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = cleanStr(obj.title, 90);
    if (!title) continue;
    const ownerRaw = String(obj.owner || 'agency').toLowerCase();
    const owner = ownerRaw === 'client' || ownerRaw === 'shared' ? ownerRaw : 'agency';
    deliverables.push({
      id: makeId('del'),
      title,
      description: cleanStr(obj.description, 240, title),
      owner,
      included: true,
    });
    if (deliverables.length >= 20) break;
  }

  const rawOut = Array.isArray(rawJson.outOfScope) ? rawJson.outOfScope : [];
  const outOfScope = rawOut
    .map((item) => cleanStr(item, 140))
    .filter(Boolean)
    .slice(0, 15);

  const rawMilestones = Array.isArray(rawJson.milestones) ? rawJson.milestones : [];
  const milestones: Milestone[] = [];
  for (const item of rawMilestones) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const phase = cleanStr(obj.phase, 100);
    if (!phase) continue;
    milestones.push({
      id: makeId('ms'),
      phase,
      targetWindow: cleanStr(obj.targetWindow, 60, 'TBD'),
      output: cleanStr(obj.output, 200, 'Confirm deliverable output'),
      completed: false,
    });
    if (milestones.length >= 12) break;
  }

  const rawRisks = Array.isArray(rawJson.risks) ? rawJson.risks : [];
  const risks: RiskItem[] = [];
  for (const item of rawRisks) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = cleanStr(obj.title, 120);
    if (!title) continue;
    const lvl = String(obj.level || 'medium').toLowerCase();
    const level = lvl === 'high' || lvl === 'low' ? lvl : 'medium';
    risks.push({
      id: makeId('rsk'),
      title,
      level,
      mitigation: cleanStr(obj.mitigation, 240, 'Confirm scope boundary before kickoff.'),
    });
    if (risks.length >= 15) break;
  }

  const rawGaps = Array.isArray(rawJson.gapQuestions) ? rawJson.gapQuestions : [];
  const validCategories = new Set([
    'budget',
    'timeline',
    'scope',
    'tech',
    'brand',
    'stakeholders',
  ]);
  const gapQuestions: GapQuestion[] = [];
  for (const item of rawGaps) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const question = cleanStr(obj.question, 220);
    if (!question) continue;
    const cat = String(obj.category || 'scope').toLowerCase();
    const category = (validCategories.has(cat) ? cat : 'scope') as GapQuestion['category'];
    gapQuestions.push({
      id: makeId('gap'),
      category,
      question,
      answered: false,
      answer: '',
    });
    if (gapQuestions.length >= 15) break;
  }

  const warnings = (Array.isArray(rawJson.warnings) ? rawJson.warnings : [])
    .map((w) => cleanStr(w, 180))
    .filter(Boolean)
    .slice(0, 8);

  const brief: BriefDocument = {
    id: makeId('brf'),
    ownerId: meta.ownerId,
    shareId: '',
    title: cleanStr(meta.projectTitle || rawJson.title, 160, fallbackBrief.title),
    clientName: cleanStr(meta.clientName || rawJson.clientName, 120, fallbackBrief.clientName),
    projectType: cleanStr(rawJson.projectType, 80, fallbackBrief.projectType),
    status: 'draft',
    readinessScore: 0,
    strictness: meta.strictness,
    rawInput,
    createdAt: nowIso,
    updatedAt: nowIso,
    executiveSummary: cleanStr(rawJson.executiveSummary, 500, fallbackBrief.executiveSummary),
    goals: goals.length > 0 ? goals : fallbackBrief.goals,
    goalMetrics: goals.length > 0 ? goalMetrics : fallbackBrief.goalMetrics,
    targetAudience: cleanStr(rawJson.targetAudience, 220, fallbackBrief.targetAudience),
    budgetRange: cleanStr(rawJson.budgetRange, 120, fallbackBrief.budgetRange),
    deadline: cleanStr(rawJson.deadline, 120, fallbackBrief.deadline),
    paymentTerms: cleanStr(rawJson.paymentTerms, 140, fallbackBrief.paymentTerms),
    kickoffDate: cleanStr(rawJson.kickoffDate, 100, fallbackBrief.kickoffDate),
    revisionPolicy: cleanStr(rawJson.revisionPolicy, 140, ''),
    supportWindow: cleanStr(rawJson.supportWindow, 140, ''),
    primaryStakeholder: cleanStr(rawJson.primaryStakeholder, 140, fallbackBrief.primaryStakeholder),
    communicationChannel: '',
    deliverables: deliverables.length > 0 ? deliverables : fallbackBrief.deliverables,
    outOfScope: outOfScope.length > 0 ? outOfScope : fallbackBrief.outOfScope,
    milestones: milestones.length > 0 ? milestones : fallbackBrief.milestones,
    risks: risks.length > 0 ? risks : fallbackBrief.risks,
    gapQuestions: gapQuestions.length > 0 ? gapQuestions : fallbackBrief.gapQuestions,
    essentials: normalizeEssentials(createDefaultEssentials()),
    hasApproval: false,
    approvalName: '',
    approvalNote: '',
    approvalAt: '',
  };

  const { score } = calculateReadinessScore(brief);
  brief.readinessScore = score;
  brief.status =
    score >= 80 && brief.gapQuestions.length === 0
      ? 'ready'
      : score >= 50
      ? 'needs_review'
      : 'draft';

  return { brief, warnings };
}

async function runServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    res.status(400).json({ error: 'Invalid request body.' });
  });

  registerShareRoutes(app);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(getConfiguredApiKey()) });
  });

  app.post('/api/extract', async (req, res) => {
    const startMs = Date.now();
    const parsed = ExtractRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid extraction request payload.',
      });
    }

    const sanitizedRaw = sanitizeInput(parsed.data.rawInput);
    if (sanitizedRaw.length < MIN_RAW_INPUT_LENGTH) {
      return res.status(400).json({
        error: `Input must contain at least ${MIN_RAW_INPUT_LENGTH} readable characters.`,
      });
    }

    const meta = {
      ownerId: parsed.data.ownerId || 'demo-preview',
      clientName: parsed.data.clientName ? sanitizeInput(parsed.data.clientName) : undefined,
      projectTitle: parsed.data.projectTitle ? sanitizeInput(parsed.data.projectTitle) : undefined,
      strictness: parsed.data.strictness ?? ('balanced' as const),
    };

    const fallback = runDeterministicExtraction(sanitizedRaw, meta);
    const apiKey = getConfiguredApiKey();

    if (!apiKey) {
      return res.json({
        success: true,
        engine: 'deterministic_fallback',
        processingTimeMs: Math.max(1, Date.now() - startMs),
        brief: fallback.brief,
        warnings: [
          'Server AI key is not configured — used local deterministic parser fallback.',
          ...fallback.warnings,
        ],
      });
    }

    let timeoutHandle: NodeJS.Timeout | undefined;
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = [
        'You are BriefReady, a disciplined agency project-scope extraction engine.',
        'Convert messy client notes into a strict, accurate JSON object with these exact keys:',
        '{ "title": string, "clientName": string, "projectType": string, "executiveSummary": string, "targetAudience": string, "budgetRange": string, "deadline": string, "paymentTerms": string, "kickoffDate": string, "revisionPolicy": string, "supportWindow": string, "primaryStakeholder": string, "goals": string[], "goalMetrics": string[], "deliverables": [{ "title": string, "description": string, "owner": "agency"|"client"|"shared" }], "outOfScope": string[], "milestones": [{ "phase": string, "targetWindow": string, "output": string }], "risks": [{ "title": string, "level": "high"|"medium"|"low", "mitigation": string }], "gapQuestions": [{ "category": "budget"|"timeline"|"scope"|"tech"|"brand"|"stakeholders", "question": string }], "warnings": string[] }',
        'Rules:',
        '1. Never invent missing budgets, deadlines, payment terms, or kickoff dates. Return "Not specified" when missing or vague (flag vague words like ASAP/urgent/tomorrow in deadline and add a gapQuestion).',
        '2. Put negated requests (e.g., "no mobile app", "without SSO", "no delivery", "don\'t include blog", "skip analytics", "Phase 2") strictly into outOfScope — NEVER into goals or deliverables. Do NOT mark client-supplied assets (like "brother will send photos later") as outOfScope; list them as a "client"-owned deliverable instead.',
        '3. Write executiveSummary as 2–3 plain, client-ready sentences about the project — never mention extraction, heuristics, or item counts.',
        '4. Keep goals (business outcomes) distinct from deliverables (concrete handoffs with owner "agency", "client", or "shared").',
        meta.strictness === 'strict'
          ? '5. Apply Strict Agency Guardrails: add conservative out-of-scope protections (e.g. ongoing SEO, paid marketing, copywriting if unrequested) and flag scope-creep risks.'
          : '5. Apply Balanced mode: only add out-of-scope items supported by the note or clear scope boundaries.',
        '6. Return valid JSON only with no markdown fences or extra commentary.',
      ].join('\n');

      const promptParts = [
        meta.clientName ? `Explicit client name: ${meta.clientName}` : '',
        meta.projectTitle ? `Explicit project title: ${meta.projectTitle}` : '',
        `Client note:\n${sanitizedRaw}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error('AI extraction timed out'));
        }, AI_TIMEOUT_MS);
      });

      const interaction = await Promise.race([
        ai.interactions.create({
          model: AI_MODEL,
          store: false,
          system_instruction: systemInstruction,
          input: promptParts,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
          },
        }),
        timeoutPromise,
      ]);

      const outputText = (interaction.output_text || '')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '');
      const parsedJson = JSON.parse(outputText) as Record<string, unknown>;
      const { brief, warnings } = normalizeAiBrief(parsedJson, sanitizedRaw, meta, fallback.brief);

      return res.json({
        success: true,
        engine: 'ai',
        model: AI_MODEL,
        processingTimeMs: Math.max(1, Date.now() - startMs),
        brief,
        warnings,
      });
    } catch (err) {
      console.error('AI extraction failed:', err instanceof Error ? err.message : err);
      return res.json({
        success: true,
        engine: 'deterministic_fallback',
        processingTimeMs: Math.max(1, Date.now() - startMs),
        brief: fallback.brief,
        warnings: [
          'AI extraction was unavailable or timed out — used local deterministic parser fallback.',
          ...fallback.warnings,
        ],
      });
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BriefReady server running on http://localhost:${PORT}`);
  });
}

runServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
