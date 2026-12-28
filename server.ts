import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.resolve(__dirname, 'dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');

interface FirebaseConfigFile {
  apiKey?: string;
  projectId?: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AttachmentPayload {
  fileName?: unknown;
  mimeType?: unknown;
  base64Data?: unknown;
}

interface AnalyzeRequestBody {
  subjectName?: unknown;
  questionTitle?: unknown;
  commonScenario?: unknown;
  questionPrompt?: unknown;
  maxMarks?: unknown;
  expectedKeyPoints?: unknown;
  suggestedAnswer?: unknown;
  markingScheme?: unknown;
  markingRubric?: unknown;
  mode?: unknown;
  typedAnswer?: unknown;
  attachments?: unknown;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_TOTAL_BINARY_BYTES = 14 * 1024 * 1024; // 14 MB decoded safety cap (supports multi-question batch PDFs)
const MAX_BATCH_QUESTIONS = 10;
const PRIMARY_GEMINI_MODEL = (process.env.GEMINI_MODEL || '').trim() || 'gemini-helium';
const FALLBACK_GEMINI_MODEL =
  process.env.GEMINI_FALLBACK_MODEL !== undefined
    ? process.env.GEMINI_FALLBACK_MODEL.trim()
    : 'gemini-3.5-flash-lite';

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let cachedServerJwks: { keys: JsonWebKey[]; expiresAtMs: number } = { keys: [], expiresAtMs: 0 };

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseConfigFile;
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  const decoded = Buffer.from(padded, 'base64');
  const out = new Uint8Array(new ArrayBuffer(decoded.length));
  out.set(decoded);
  return out;
}

async function fetchFirebaseJwks(forceRefresh = false): Promise<Array<JsonWebKey & { kid?: string }>> {
  const now = Date.now();
  if (!forceRefresh && cachedServerJwks.keys.length > 0 && now < cachedServerJwks.expiresAtMs) {
    return cachedServerJwks.keys as Array<JsonWebKey & { kid?: string }>;
  }
  const res = await fetch(FIREBASE_JWKS_URL, { headers: { Accept: 'application/json' } });
  if (!res.ok) return [];
  const data = (await res.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  const cc = res.headers.get('cache-control') || '';
  const m = /max-age=(\d+)/i.exec(cc);
  const ttlSec = m ? Math.min(21600, Math.max(300, Number(m[1]))) : 3600;
  cachedServerJwks = { keys, expiresAtMs: now + ttlSec * 1000 };
  return keys;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 JWT) via Google's official
 * Firebase Secure Token JWKS endpoint without relying on the Browser API Key.
 */
async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser | null> {
  if (!idToken || idToken.length < 40 || idToken.length > 6000 || !FIREBASE_PROJECT_ID) {
    return null;
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  try {
    const header = JSON.parse(Buffer.from(base64UrlToUint8Array(headerB64)).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(base64UrlToUint8Array(payloadB64)).toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };

    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (
      !payload ||
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== expectedIssuer ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300 ||
      (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) ||
      typeof payload.sub !== 'string' ||
      payload.sub.trim().length === 0 ||
      typeof payload.email !== 'string' ||
      payload.email.trim().length === 0 ||
      payload.email_verified !== true
    ) {
      return null;
    }

    let keys = await fetchFirebaseJwks(false);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) {
      keys = await fetchFirebaseJwks(true);
      jwk = keys.find((k) => k.kid === header.kid);
    }
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signatureBytes = base64UrlToUint8Array(signatureB64);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBytes,
      signingInput,
    );
    if (!valid) return null;

    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: true,
    };
  } catch {
    return null;
  }
}

const CA_CRAFT_SUBJECT_GUIDES: Record<'fr' | 'afm' | 'audit' | 'dt' | 'idt', string> = {
  fr:
    'Paper 1 (FR) Exam Craft: Rubric weights — Standard & Principle 20%, Working Notes & Schedules 40%, Journal Entries/Schedule III Presentation 25%, Conclusion & Alternatives 15%. ' +
    'Formula vs. Schedule: Expect direct PVAF/PVF for initial recognition or single-point valuation; full amortization/reconciliation schedules for multi-year subsequent measurement (e.g., Ind AS 109/116/19 DBO, Plan Assets, Actuarial Gain/Loss, P&L & OCI extracts) with final-year rounding plug and footnote. ' +
    'Presentation: Dr./Cr. journal entries with narrations ("Being..."), Schedule III Div II Consolidated BS with Note No., Notes table (Particulars | Parent | Subsidiary | Adjustment | Total), and sequenced W.N. 1–4 (PC, FV Net Assets, Goodwill/Bargain Purchase, Consolidated Equity). ' +
    'Audit Indian Ind AS carve-outs (Ind AS 103 Bargain Purchase via OCI to Capital Reserve, Ind AS 19 Govt Bond yields, Ind AS 1 waiver, Ind AS 40 Cost Model) and recognize valid Ind AS alternatives (e.g., Ind AS 20, Ind AS 108).',
  afm:
    'Paper 2 (AFM) Exam Craft: Rubric weights — Formula & Conceptual Setup 20%, Working Notes & Intermediate Rates 30%, Core Computation & Tables 35%, Final Recommendation/Interpretation 15%. ' +
    'Formula vs. Table: Expect explicit formulas + variable definitions for H-Model, Gordon, CAPM, APT, Sharpe Z_i, and BSM (d_2, Put-Call Parity), algebraic equations for Zero-Cost Collar/Implied g/Long-Short, and 4-line linear interpolation for N(d_1)/N(d_2); columnar tables for DCF/Intl Capital Budgeting/APV (cumulative PVFA for uniform annual charges), vertical step tables for Mutual Funds, and comparative tables (ITM/ATM/OTM | Intrinsic | Time Value | Net P&L) for Options. ' +
    'Conventions: 4 decimals for FX/PVF/N(d), 2 decimals for INR/%; recognize valid ICAI alternatives (entry load on NAV vs. investment; 1/4 vs. 90/365 EaR); require an explicit closing financial decision tied to the computed figure.',
  audit:
    'Paper 3 (Audit) Exam Craft: Rubric weights — Citation Accuracy 25%, Technical Completeness & Keywords 35%, Case-Fact Integration 25%, Conclusion/Draft Paragraph Quality 15%. ' +
    'Mandatory 3-Part Audit Pattern: (1) Relevant Standard/Provision (exact SA/SRE/SAE/SRS/SIA number & title, Companies Act section/rule, CARO clause, or CA Act Schedule & Clause), (2) Application to specific case facts & refutation of management excuses, (3) Unambiguous audit action, reporting modification (Qualified Opinion, EOM, MURGC, CARO clause), or misconduct verdict. ' +
    'For drafted Audit Report paragraphs (SA 706/570/705), verify mandatory structure (separate section, heading, Note reference, "Our opinion is not modified..." + verbatim draft). Evaluate multi-issue Ethics sub-issues separately with a consolidated conclusion. Check exact technical phrases (e.g., "sufficient appropriate audit evidence", "competence, capabilities and objectivity", "grossly negligent", "substance over form").',
  dt:
    'Paper 4 (DT) Exam Craft: Rubric weights — Adjustment Accuracy & Inline Reasons 45%, Tax Computation & Rounding 20%, IPAC/Advisory Structure 20%, Working Notes & Assumptions 15%. ' +
    'Computation Format: Expect vertical PGBP table (Net Profit -> Add disallowed/separate -> Less exempt/other head -> Add deemed -> Less IT Depreciation -> Less eligible losses -> Total Income) with 2–3 line section-backed bracketed [...] reasons for every item including Nil items. Verify Surcharge, 4% Cess, rounding u/s 288B (nearest Rs. 10), and Regular vs. Concessional regime (e.g., 115BAA) comparison + recommendation. ' +
    'For Transfer Pricing Range Concept, verify ascending sort plus explicit 35th/65th percentile & Median. For procedural/case-law/advisory answers, expect IPAC headings (Issue Involved, Relevant Provision of Law, Analysis, Conclusion; prioritize legal rationale over memorizing case names).',
  idt:
    'Paper 5 (IDT) Exam Craft: Rubric weights — Transaction-wise Taxability & Classification 35%, ITC Eligibility & Utilization Order 30%, Customs/FTP Precision 20%, Presentation & Footnotes 15%. ' +
    'GST Format: Expect 4-column table (Value | CGST | SGST | IGST) with Forward Charge Output Tax -> Less Eligible ITC (separate 4-col ITC Working Note showing blocked credits u/s 17(5) as Nil & credit note reversals as negative; optimal IGST-first utilization sequence) -> Add RCM payable in cash -> Minimum Net GST in cash, plus inline [...] legal reasons and numbered assumption footnotes. ' +
    'Customs/FTP: Expect vertical Assessable Value (FOB -> Rule 10(1) inclusions -> Customs FOB -> Air Freight capped at 20% -> Insurance 1.125% if unascertainable -> CIF x Exchange Rate -> rounded to nearest rupee), exclusions in numbered Notes, and exact day-count interest (Duty x Rate x Days/365 from 1st day of month of provisional assessment).',
};

function resolveCaCraftSubject(subjectName: string): keyof typeof CA_CRAFT_SUBJECT_GUIDES | 'general' {
  const s = String(subjectName || '').toLowerCase();
  if (/\bindirect\b|\bidt\b|\bgst\b|\bcustoms\b|paper\s*5/.test(s)) return 'idt';
  if (/\bdirect\b|\bdt\b|international\s*tax|income[\s-]*tax|paper\s*4/.test(s)) return 'dt';
  if (/\baudit\b|\bethics\b|\bcaro\b|paper\s*3/.test(s)) return 'audit';
  if (/\bafm\b|\bsfm\b|financial\s*management|paper\s*2/.test(s)) return 'afm';
  if (/\bfr\b|financial\s*reporting|ind\s*as|paper\s*1/.test(s)) return 'fr';
  return 'general';
}

function buildCaCraftSystemInstruction(subjectName: string, maxMarks: number): string {
  const subjectKey = resolveCaCraftSubject(subjectName);
  const subjectGuide = subjectKey !== 'general' ? CA_CRAFT_SUBJECT_GUIDES[subjectKey] : '';
  return (
    'You are CA Craft — a senior ICAI CA Final examiner applying CA Final ICAI Exam Craft step-marking in 0.5-mark increments. ' +
    'Universal Rules: ' +
    "1) Conceptual Substance Over Rote Wording: Award credit for correct statutory/standard logic in the student's own words, while checking mandatory citations/keywords. " +
    '2) Nil-Item & Trap Discipline: Expect Nil entries with 1–2 line bracketed [...] reasons rather than silent omissions; never apply outdated rates/limits—defer to the active rubric/suggested answer. ' +
    '3) Working Notes & Consequential Step Marking: Expect explicit cross-referenced working notes (W.N. 1, W.N. 2) and assumption footnotes; award downstream method marks despite earlier arithmetic slips. ' +
    '4) Match Depth to Marks: Reward crisp bullet points on 4-mark theory/case questions; decipher handwritten PDF/images carefully and gently note illegible lines. ' +
    (subjectGuide ? `${subjectGuide} ` : '') +
    `Ensure rubric criterion maxMarks sum to ${maxMarks}, and awardedMarks equals the sum of criterion awardedMarks (clamped to [0, ${maxMarks}]). ` +
    'Keep feedback sharp, encouraging, and directly actionable for scoring 60+ exemptions.'
  );
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function estimateBase64Bytes(b64: string): number {
  const cleaned = b64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function isValidBase64(value: string): boolean {
  if (!value || value.length < 16) return false;
  return /^[A-Za-z0-9+/=\s]+$/.test(value);
}

const EVALUATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    totalMarks: { type: 'number', description: 'Maximum marks for the question.' },
    awardedMarks: {
      type: 'number',
      description: 'Marks awarded to the student (in 0.5-mark increments, 0 to totalMarks).',
    },
    overallSummary: {
      type: 'string',
      description: 'Concise 2-4 sentence ICAI-style examiner verdict on accuracy, reasoning, and completeness.',
    },
    presentationFeedback: {
      type: 'string',
      description: 'Actionable feedback on structure, working notes, tables, journal entries, and readability.',
    },
    missingConcepts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key accounting/audit/tax/finance principles, assumptions, or steps missed by the student.',
    },
    rubric: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string', description: 'Specific rubric step or concept evaluated.' },
          maxMarks: { type: 'number' },
          awardedMarks: { type: 'number' },
          status: { type: 'string', enum: ['met', 'partial', 'missed'] },
          comment: { type: 'string', description: 'Specific constructive feedback for this step.' },
        },
        required: ['criterion', 'maxMarks', 'awardedMarks', 'status', 'comment'],
      },
    },
    icaiSuggestedApproach: {
      type: 'string',
      description: 'Concise model structure and key takeaways aligned with ICAI suggested answer expectations.',
    },
  },
  required: [
    'totalMarks',
    'awardedMarks',
    'overallSummary',
    'presentationFeedback',
    'missingConcepts',
    'rubric',
    'icaiSuggestedApproach',
  ],
};

const BATCH_EVALUATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      description: 'Ordered evaluation list, one object per submitted questionId.',
      items: {
        type: 'object',
        properties: {
          questionId: {
            type: 'string',
            description: 'Exact questionId copied verbatim from the prompt header.',
          },
          evaluation: EVALUATION_JSON_SCHEMA,
        },
        required: ['questionId', 'evaluation'],
      },
    },
  },
  required: ['results'],
};

type InteractionContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'document'; mime_type: string; data: string };

function isFallbackEligibleError(msg: string): boolean {
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE')
  );
}

async function createInteractionWithFallback(params: {
  ai: GoogleGenAI;
  systemInstruction: string;
  contentBlocks: InteractionContentBlock[];
  schema: Record<string, unknown>;
}) {
  const tryModel = async (modelName: string) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await params.ai.interactions.create({
          model: modelName,
          system_instruction: params.systemInstruction,
          input: params.contentBlocks,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('timeout');
        if (attempt === 0 && isTransient) {
          await new Promise((resolve) => setTimeout(resolve, 900));
          continue;
        }
        throw err;
      }
    }
    throw new Error('Gemini interaction failed after retries.');
  };

  try {
    const interaction = await tryModel(PRIMARY_GEMINI_MODEL);
    return { interaction, model: PRIMARY_GEMINI_MODEL, usedFallbackModel: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      FALLBACK_GEMINI_MODEL &&
      FALLBACK_GEMINI_MODEL !== PRIMARY_GEMINI_MODEL &&
      isFallbackEligibleError(msg)
    ) {
      const interaction = await tryModel(FALLBACK_GEMINI_MODEL);
      return { interaction, model: FALLBACK_GEMINI_MODEL, usedFallbackModel: true };
    }
    throw err;
  }
}

function sanitizeEvaluation(parsed: Record<string, unknown> | null | undefined, maxMarks: number) {
  const p = parsed || {};
  const rawRubric = Array.isArray(p.rubric) ? p.rubric : [];
  const sanitizedRubric = rawRubric.slice(0, 10).map((rawItem) => {
    const item = (rawItem || {}) as Record<string, unknown>;
    const cMax = Math.max(0.5, Number(item.maxMarks) || 1);
    const cAward = Math.min(cMax, Math.max(0, Number(item.awardedMarks) || 0));
    const status =
      item.status === 'met' || item.status === 'partial' || item.status === 'missed'
        ? item.status
        : cAward >= cMax
          ? 'met'
          : cAward > 0
            ? 'partial'
            : 'missed';
    return {
      criterion: String(item.criterion || 'Evaluation Criterion').slice(0, 200),
      maxMarks: Number(cMax.toFixed(1)),
      awardedMarks: Number(cAward.toFixed(1)),
      status,
      comment: String(item.comment || '').slice(0, 600),
    };
  });

  const safeAwarded = Math.min(
    maxMarks,
    Math.max(0, Number((Number(p.awardedMarks) || 0).toFixed(1))),
  );

  return {
    totalMarks: maxMarks,
    awardedMarks: safeAwarded,
    overallSummary: String(p.overallSummary || 'Evaluation completed.').slice(0, 1500),
    presentationFeedback: String(p.presentationFeedback || '').slice(0, 1000),
    missingConcepts: Array.isArray(p.missingConcepts)
      ? p.missingConcepts
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 8)
          .map((x) => x.trim().slice(0, 260))
      : [],
    rubric: sanitizedRubric,
    icaiSuggestedApproach: String(p.icaiSuggestedApproach || '').slice(0, 2500),
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '24mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Allow authenticated cross-origin API calls from GitHub Pages / Cloud Run / localhost
    const origin = req.headers.origin;
    if (
      origin &&
      (/^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin) ||
        /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin) ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }

    if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  /**
   * POST /api/descriptive/analyze
   * Verifies Firebase Auth token, validates question + typed/PDF/image payload,
   * and evaluates the descriptive answer using Gemini (free-tier gemini-helium, store: false).
   */
  app.post('/api/descriptive/analyze', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!bearerMatch) {
      res.status(401).json({ error: 'Please sign in with a verified Google account to run AI evaluation.' });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(bearerMatch[1].trim());
    if (!verifiedUser) {
      res.status(401).json({ error: 'Your sign-in session could not be verified. Please sign in again.' });
      return;
    }

    const body = (req.body || {}) as AnalyzeRequestBody;
    const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const questionTitle = typeof body.questionTitle === 'string' ? body.questionTitle.trim().slice(0, 240) : '';
    const commonScenario =
      typeof body.commonScenario === 'string' ? body.commonScenario.trim().slice(0, 3000) : '';
    const questionPrompt = typeof body.questionPrompt === 'string' ? body.questionPrompt.trim().slice(0, 6000) : '';
    const rawMaxMarks = typeof body.maxMarks === 'number' ? body.maxMarks : Number(body.maxMarks);
    const maxMarks = Number.isFinite(rawMaxMarks) ? Math.min(40, Math.max(1, Math.round(rawMaxMarks))) : 8;
    const mode = body.mode;

    if (subjectName.length < 2 || questionTitle.length < 3 || questionPrompt.length < 15) {
      res.status(400).json({ error: 'Question details are incomplete. Please provide a valid subject, title, and prompt.' });
      return;
    }

    if (mode !== 'typed' && mode !== 'pdf' && mode !== 'images') {
      res.status(400).json({ error: 'Unsupported answer mode. Choose typed, pdf, or images.' });
      return;
    }

    const expectedKeyPoints = Array.isArray(body.expectedKeyPoints)
      ? body.expectedKeyPoints
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(0, 12)
          .map((item) => item.trim().slice(0, 600))
      : [];

    const markingSchemeJson =
      Array.isArray(body.markingScheme) && body.markingScheme.length > 0
        ? JSON.stringify(body.markingScheme).slice(0, 3000)
        : '';
    const markingRubricJson =
      body.markingRubric && typeof body.markingRubric === 'object'
        ? JSON.stringify(body.markingRubric).slice(0, 7500)
        : '';
    const suggestedAnswerJson =
      body.suggestedAnswer && typeof body.suggestedAnswer === 'object'
        ? JSON.stringify(body.suggestedAnswer).slice(0, 7500)
        : '';

    const typedAnswer =
      typeof body.typedAnswer === 'string' ? body.typedAnswer.trim().slice(0, 25000) : '';

    const contentBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
    > = [];

    if (mode === 'typed') {
      if (typedAnswer.length < 25) {
        res.status(400).json({ error: 'Please write at least 25 characters before requesting evaluation.' });
        return;
      }
    } else {
      const rawAttachments = Array.isArray(body.attachments) ? (body.attachments as AttachmentPayload[]) : [];
      if (rawAttachments.length === 0) {
        res.status(400).json({ error: 'Please attach a PDF or handwritten answer sheet image(s) to analyze.' });
        return;
      }
      if (mode === 'pdf' && rawAttachments.length > 1) {
        res.status(400).json({ error: 'Please upload a single PDF file per question.' });
        return;
      }
      if (mode === 'images' && rawAttachments.length > 6) {
        res.status(400).json({ error: 'You can upload up to 6 page images per question.' });
        return;
      }

      let totalDecodedBytes = 0;
      for (let i = 0; i < rawAttachments.length; i++) {
        const att = rawAttachments[i];
        const mimeType = typeof att.mimeType === 'string' ? att.mimeType.trim().toLowerCase() : '';
        const base64Data = typeof att.base64Data === 'string' ? att.base64Data.trim() : '';

        if (!isValidBase64(base64Data)) {
          res.status(400).json({ error: `Attachment #${i + 1} is malformed or empty.` });
          return;
        }
        const byteCount = estimateBase64Bytes(base64Data);
        totalDecodedBytes += byteCount;
        if (totalDecodedBytes > MAX_TOTAL_BINARY_BYTES) {
          res.status(400).json({ error: 'Total attachment size exceeds the 8 MB limit for analysis.' });
          return;
        }

        if (mode === 'pdf') {
          if (mimeType !== 'application/pdf') {
            res.status(400).json({ error: 'Only application/pdf files are allowed in PDF upload mode.' });
            return;
          }
          contentBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: base64Data,
          });
        } else {
          if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
            res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are allowed in image upload mode.' });
            return;
          }
          contentBlocks.push({
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          });
        }
      }
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable live AI evaluation.',
      });
      return;
    }

    const keyPointsBlock =
      expectedKeyPoints.length > 0
        ? expectedKeyPoints.map((pt, idx) => `${idx + 1}. ${pt}`).join('\n')
        : 'Evaluate against current ICAI CA Final syllabus principles, statutory/accounting accuracy, working notes, and logical conclusion.';

    const promptLines = [
      `Subject: ${subjectName}`,
      `Question Title: ${questionTitle}`,
      `Maximum Marks: ${maxMarks}`,
      '',
    ];

    if (commonScenario) {
      promptLines.push('Common Case Scenario:', commonScenario, '');
    }

    promptLines.push(
      'Question:',
      questionPrompt,
      '',
      'ICAI Evaluation Key Points / Expected Hints:',
      keyPointsBlock,
      '',
    );

    if (markingSchemeJson) {
      promptLines.push('Structured ICAI Marking Scheme:', markingSchemeJson, '');
    }
    if (markingRubricJson) {
      promptLines.push(
        'Detailed AI Evaluation Rubric (mandatory steps, Nil-item & carve-out traps, keywords, partial credit rules):',
        markingRubricJson,
        '',
      );
    }
    if (suggestedAnswerJson) {
      promptLines.push('Reference Suggested Answer (for examiner calibration):', suggestedAnswerJson, '');
    }

    if (mode === 'typed') {
      promptLines.push("Student's Typed Answer (Markdown with tables & working notes):", typedAnswer);
    } else {
      promptLines.push(
        `The student submitted their handwritten/scanned written answer as ${
          mode === 'pdf' ? 'a PDF document' : `${contentBlocks.length} page image(s)`
        } attached above. Read every page carefully (including working notes, tables, and journal entries) and evaluate semantically against the question and rubric.`,
      );
      if (typedAnswer.length > 0) {
        promptLines.push('', 'Additional typed notes from student:', typedAnswer);
      }
    }

    contentBlocks.push({
      type: 'text',
      text: promptLines.join('\n'),
    });

    const systemInstruction = buildCaCraftSystemInstruction(subjectName, maxMarks);

    try {
      const { interaction, model: usedModel, usedFallbackModel } =
        await createInteractionWithFallback({
          ai,
          systemInstruction,
          contentBlocks,
          schema: EVALUATION_JSON_SCHEMA,
        });

      const rawOutput = interaction?.output_text?.trim() || '';
      const rawJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini returned an empty evaluation response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      res.json({
        evaluation: sanitizeEvaluation(parsed, maxMarks),
        evaluatedAt: new Date().toISOString(),
        model: usedModel,
        usedFallbackModel,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({
          error:
            'Gemini free-tier rate limit reached right now. Wait a moment and retry, or check your API key tier in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(502).json({
          error: 'Gemini rejected the server API key. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      console.error('Descriptive analysis error:', msg);
      res.status(500).json({ error: 'Unable to complete AI descriptive evaluation right now. Please try again.' });
    }
  });

  /**
   * POST /api/descriptive/analyze-batch
   * Evaluates up to 10 descriptive questions in a single Gemini Interactions API call
   * (1 RPM / 1 RPD total) with automatic Flash-Lite fallback on 429 rate limit.
   */
  app.post('/api/descriptive/analyze-batch', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!bearerMatch) {
      res.status(401).json({ error: 'Please sign in with a verified account to run batch AI evaluation.' });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(bearerMatch[1].trim());
    if (!verifiedUser) {
      res.status(401).json({ error: 'Your sign-in session could not be verified. Please sign in again.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable live AI evaluation.',
      });
      return;
    }

    const body = (req.body || {}) as {
      subjectName?: unknown;
      combinedPdf?: { fileName?: unknown; mimeType?: unknown; base64Data?: unknown } | null;
      items?: Array<Record<string, unknown>>;
    };

    const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (subjectName.length < 2 || rawItems.length === 0) {
      res.status(400).json({ error: 'Provide a valid subject and at least 1 question for batch evaluation.' });
      return;
    }
    if (rawItems.length > MAX_BATCH_QUESTIONS) {
      res.status(400).json({
        error: `Batch evaluation supports up to ${MAX_BATCH_QUESTIONS} questions per request.`,
      });
      return;
    }

    const contentBlocks: InteractionContentBlock[] = [];
    let hasCombinedPdf = false;

    if (body.combinedPdf && typeof body.combinedPdf === 'object') {
      const mimeType =
        typeof body.combinedPdf.mimeType === 'string'
          ? body.combinedPdf.mimeType.trim().toLowerCase()
          : '';
      const base64Data =
        typeof body.combinedPdf.base64Data === 'string' ? body.combinedPdf.base64Data.trim() : '';

      if (base64Data.length > 0) {
        if (mimeType !== 'application/pdf') {
          res.status(400).json({ error: 'Combined batch attachment must be a PDF document.' });
          return;
        }
        if (!isValidBase64(base64Data)) {
          res.status(400).json({ error: 'Combined batch PDF payload is malformed.' });
          return;
        }
        if (estimateBase64Bytes(base64Data) > MAX_TOTAL_BINARY_BYTES) {
          res.status(413).json({ error: 'Combined batch PDF exceeds the 14 MB size limit for analysis.' });
          return;
        }
        contentBlocks.push({
          type: 'document',
          mime_type: 'application/pdf',
          data: base64Data,
        });
        hasCombinedPdf = true;
      }
    }

    const normalizedItems: Array<{ questionId: string; questionRef: string; maxMarks: number }> = [];
    const seenScenarios = new Map<string, string>();
    const promptLines = [
      `Subject: ${subjectName}`,
      `Batch Evaluation Mode: Evaluate all ${rawItems.length} questions independently in ONE response.`,
      hasCombinedPdf
        ? 'A single combined student answer PDF is attached above. Each question below specifies the exact 1-based page number(s) in the PDF containing the student answer for that question (or typed answer inline). Grade each question strictly against its own rubric and pages.'
        : 'Each question below includes the student typed answer inline. Grade each question strictly against its own rubric.',
      'Return a JSON object with a "results" array containing exactly one object per question, preserving the exact "questionId" string verbatim.',
      '',
    ];

    let totalPaperMarks = 0;
    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i] || {};
      const questionId = typeof raw.questionId === 'string' ? raw.questionId.trim().slice(0, 120) : '';
      const questionRef =
        typeof raw.questionRef === 'string' && raw.questionRef.trim()
          ? raw.questionRef.trim().slice(0, 40)
          : `Q${i + 1}`;
      const questionTitle =
        typeof raw.questionTitle === 'string' ? raw.questionTitle.trim().slice(0, 220) : '';
      const commonScenario =
        typeof raw.commonScenario === 'string' ? raw.commonScenario.trim().slice(0, 2600) : '';
      const questionPrompt =
        typeof raw.questionPrompt === 'string' ? raw.questionPrompt.trim().slice(0, 4500) : '';
      const rawMaxMarks = typeof raw.maxMarks === 'number' ? raw.maxMarks : Number(raw.maxMarks);
      const maxMarks = Number.isFinite(rawMaxMarks) ? Math.min(40, Math.max(1, Math.round(rawMaxMarks))) : 8;
      const mode = raw.mode === 'pdf' || raw.mode === 'images' ? raw.mode : 'typed';
      const typedAnswer =
        typeof raw.typedAnswer === 'string' ? raw.typedAnswer.trim().slice(0, 12000) : '';
      const pdfPageRangeLabel =
        typeof raw.pdfPageRangeLabel === 'string' ? raw.pdfPageRangeLabel.trim().slice(0, 60) : '';

      if (!questionId || questionTitle.length < 2 || questionPrompt.length < 10) {
        res.status(400).json({ error: `Question #${i + 1} is missing required question details.` });
        return;
      }
      if (mode === 'typed' && typedAnswer.length < 15) {
        res.status(400).json({ error: `Question ${questionRef} has an empty or too-short typed answer.` });
        return;
      }
      if (mode !== 'typed' && !hasCombinedPdf) {
        res.status(400).json({
          error: `Question ${questionRef} expects PDF pages, but no combined PDF was attached.`,
        });
        return;
      }

      totalPaperMarks += maxMarks;
      normalizedItems.push({ questionId, questionRef, maxMarks });

      const expectedKeyPoints = Array.isArray(raw.expectedKeyPoints)
        ? raw.expectedKeyPoints
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 10)
            .map((item) => item.trim().slice(0, 450))
        : [];
      const markingSchemeJson =
        Array.isArray(raw.markingScheme) && raw.markingScheme.length > 0
          ? JSON.stringify(raw.markingScheme).slice(0, 2200)
          : '';
      const markingRubricJson =
        raw.markingRubric && typeof raw.markingRubric === 'object'
          ? JSON.stringify(raw.markingRubric).slice(0, 5000)
          : '';
      const suggestedAnswerJson =
        raw.suggestedAnswer && typeof raw.suggestedAnswer === 'object'
          ? JSON.stringify(raw.suggestedAnswer).slice(0, 5000)
          : '';

      promptLines.push(`=== QUESTION ${i + 1} (${questionRef}) ===`);
      promptLines.push(`questionId: "${questionId}"`);
      promptLines.push(`Title: ${questionTitle}`);
      promptLines.push(`Maximum Marks: ${maxMarks}`);
      if (commonScenario) {
        if (seenScenarios.has(commonScenario)) {
          promptLines.push(`Common Case Scenario: Same as ${seenScenarios.get(commonScenario)}.`);
        } else {
          seenScenarios.set(commonScenario, questionRef);
          promptLines.push('Common Case Scenario:', commonScenario);
        }
      }
      promptLines.push('Question:', questionPrompt);
      if (expectedKeyPoints.length > 0) {
        promptLines.push(
          'ICAI Evaluation Key Points:',
          expectedKeyPoints.map((pt, idx) => `${idx + 1}. ${pt}`).join('\n'),
        );
      }
      if (markingSchemeJson) promptLines.push('Structured ICAI Marking Scheme:', markingSchemeJson);
      if (markingRubricJson) promptLines.push('Detailed AI Evaluation Rubric:', markingRubricJson);
      if (suggestedAnswerJson) promptLines.push('Reference Suggested Answer:', suggestedAnswerJson);

      if (mode === 'typed') {
        promptLines.push("Student's Typed Answer:", typedAnswer);
      } else {
        promptLines.push(
          pdfPageRangeLabel
            ? `Student's Written Answer Location: Attached PDF page(s) ${pdfPageRangeLabel}. Read ONLY those page(s) carefully for this question.`
            : "Student's Written Answer Location: Attached PDF above. Locate the section answering this question and grade it carefully.",
        );
        if (typedAnswer.length > 0) {
          promptLines.push('Additional student notes:', typedAnswer);
        }
      }
      promptLines.push('');
    }

    contentBlocks.push({
      type: 'text',
      text: promptLines.join('\n'),
    });

    const systemInstruction =
      buildCaCraftSystemInstruction(subjectName, totalPaperMarks) +
      ' You are grading a multi-question CA Final batch in one response. Evaluate every question independently against its own maximum marks and rubric, and return valid JSON matching the batch schema with every questionId preserved verbatim.';

    try {
      const { interaction, model: usedModel, usedFallbackModel } =
        await createInteractionWithFallback({
          ai,
          systemInstruction,
          contentBlocks,
          schema: BATCH_EVALUATION_JSON_SCHEMA,
        });

      const rawOutput = interaction?.output_text?.trim() || '';
      const rawJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini returned an empty batch evaluation response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as {
        results?: Array<{ questionId?: string; evaluation?: Record<string, unknown> }>;
      };
      const rawResults = Array.isArray(parsed?.results) ? parsed.results : [];
      const byId = new Map<string, Record<string, unknown>>();
      for (const r of rawResults) {
        if (r && typeof r.questionId === 'string' && r.evaluation) {
          byId.set(r.questionId.trim(), r.evaluation);
        }
      }

      const sanitizedResults = normalizedItems.map((item, idx) => {
        const matchedEval = byId.get(item.questionId) || rawResults[idx]?.evaluation || null;
        return {
          questionId: item.questionId,
          evaluation: sanitizeEvaluation(matchedEval, item.maxMarks),
        };
      });

      res.json({
        results: sanitizedResults,
        evaluatedAt: new Date().toISOString(),
        model: usedModel,
        usedFallbackModel,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({
          error:
            'Gemini free-tier rate limit reached right now. Wait a moment and retry, or check your API key tier in Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(502).json({
          error: 'Gemini rejected the server API key. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      console.error('Batch descriptive analysis error:', msg);
      res.status(500).json({ error: 'Unable to complete batch AI evaluation right now. Please try again.' });
    }
  });

  // Return clean JSON errors for oversized PDF payloads or malformed JSON bodies on /api/*
  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const status =
      typeof (err as { status?: unknown })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    if (status === 413) {
      res.status(413).json({
        error: 'The uploaded PDF or image payload is too large for analysis. Please keep PDFs under 7.5 MB.',
      });
      return;
    }
    res.status(status).json({
      error: status === 400 ? 'Invalid request payload.' : 'Server error while processing API request.',
    });
  });

  const isProduction = process.env.NODE_ENV !== 'development' && fs.existsSync(DIST_INDEX);
  if (isProduction) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(DIST_INDEX);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CA Final Revision Hub server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
