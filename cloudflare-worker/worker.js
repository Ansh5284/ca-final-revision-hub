/**
 * CA Final Revision Hub — Free-Tier Cloudflare Worker AI Proxy
 *
 * Hosts POST /api/descriptive/analyze and GET /api/health at $0/month (no credit card required)
 * so the static GitHub Pages site can run CA Craft AI descriptive answer evaluations securely
 * without exposing your Gemini API key in the browser.
 *
 * Required Cloudflare Worker Secret (Settings -> Variables and Secrets -> Add -> Secret):
 *   - GEMINI_API_KEY        : Free-tier Gemini API key from https://aistudio.google.com/apikey
 *
 * Optional Cloudflare Worker Variables (plain text):
 *   - FIREBASE_PROJECT_ID   : Defaults to "boxwood-victor-466510-f0" (used for cryptographic RS256 JWT verification)
 *   - ALLOWED_ORIGIN        : Optional custom domain origin (e.g. https://notes.example.com)
 *   - GEMINI_MODEL          : Defaults to "gemini-helium"
 *   - GEMINI_FALLBACK_MODEL : Defaults to "gemini-3.5-flash-lite" (used automatically if primary hits 429 rate limit)
 */

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_JSON_BODY_BYTES = 22 * 1024 * 1024; // 22 MB JSON cap (covers ~14 MB combined batch PDF base64 + metadata)
const MAX_TOTAL_BINARY_BYTES = 14 * 1024 * 1024; // 14 MB decoded PDF/image cap
const MAX_BATCH_QUESTIONS = 10;
const DEFAULT_GEMINI_MODEL = 'gemini-helium';
const DEFAULT_FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_FIREBASE_PROJECT_ID = 'boxwood-victor-466510-f0';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks = { keys: [], expiresAtMs: 0 };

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

const CA_CRAFT_SUBJECT_GUIDES = {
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

export function resolveCaCraftSubject(subjectName) {
  const s = String(subjectName || '').toLowerCase();
  if (/\bindirect\b|\bidt\b|\bgst\b|\bcustoms\b|paper\s*5/.test(s)) return 'idt';
  if (/\bdirect\b|\bdt\b|international\s*tax|income[\s-]*tax|paper\s*4/.test(s)) return 'dt';
  if (/\baudit\b|\bethics\b|\bcaro\b|paper\s*3/.test(s)) return 'audit';
  if (/\bafm\b|\bsfm\b|financial\s*management|paper\s*2/.test(s)) return 'afm';
  if (/\bfr\b|financial\s*reporting|ind\s*as|paper\s*1/.test(s)) return 'fr';
  return 'general';
}

export function buildCaCraftSystemInstruction(subjectName, maxMarks) {
  const subjectKey = resolveCaCraftSubject(subjectName);
  const subjectGuide = CA_CRAFT_SUBJECT_GUIDES[subjectKey] || '';
  return (
    'You are CA Craft — a senior ICAI CA Final examiner applying CA Final ICAI Exam Craft step-marking in 0.5-mark increments. ' +
    'Universal Rules: ' +
    '1) Conceptual Substance Over Rote Wording: Award credit for correct statutory/standard logic in the student\'s own words, while checking mandatory citations/keywords. ' +
    '2) Nil-Item & Trap Discipline: Expect Nil entries with 1–2 line bracketed [...] reasons rather than silent omissions; never apply outdated rates/limits—defer to the active rubric/suggested answer. ' +
    '3) Working Notes & Consequential Step Marking: Expect explicit cross-referenced working notes (W.N. 1, W.N. 2) and assumption footnotes; award downstream method marks despite earlier arithmetic slips. ' +
    '4) Match Depth to Marks: Reward crisp bullet points on 4-mark theory/case questions; decipher handwritten PDF/images carefully and gently note illegible lines. ' +
    (subjectGuide ? `${subjectGuide} ` : '') +
    `Ensure rubric criterion maxMarks sum to ${maxMarks}, and awardedMarks equals the sum of criterion awardedMarks (clamped to [0, ${maxMarks}]). ` +
    'Keep feedback sharp, encouraging, and directly actionable for scoring 60+ exemptions.'
  );
}

function isOriginAllowed(origin, env) {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim();
  if (
    /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(trimmed) ||
    /^https:\/\/[a-z0-9-]+\.run\.app$/i.test(trimmed) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed)
  ) {
    return true;
  }
  const customAllowed = typeof env?.ALLOWED_ORIGIN === 'string' ? env.ALLOWED_ORIGIN.trim().replace(/\/+$/, '') : '';
  return Boolean(customAllowed && trimmed.toLowerCase() === customAllowed.toLowerCase());
}

function buildSecurityAndCorsHeaders(request, env) {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store',
  });

  const origin = request.headers.get('Origin');
  if (origin && isOriginAllowed(origin, env)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  return headers;
}

function jsonResponse(payload, status, request, env) {
  const headers = buildSecurityAndCorsHeaders(request, env);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(payload), { status, headers });
}

function estimateBase64Bytes(b64) {
  const cleaned = b64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function isValidBase64(value) {
  if (!value || value.length < 16) return false;
  return /^[A-Za-z0-9+/=\s]+$/.test(value);
}

function base64UrlToUint8Array(base64Url) {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function fetchFirebaseJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwks.keys.length > 0 && now < cachedJwks.expiresAtMs) {
    return cachedJwks.keys;
  }

  const res = await fetch(FIREBASE_JWKS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];

  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  const cacheControl = res.headers.get('Cache-Control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  cachedJwks = { keys, expiresAtMs: now + ttlSec * 1000 };
  return keys;
}

/**
 * Cryptographically verifies a Firebase Auth ID token (RS256 JWT) using Google's official
 * Firebase Secure Token public JWKS endpoint via Web Crypto API.
 * Never depends on the Firebase Browser API Key, so HTTP Referrer restrictions never break auth.
 */
export async function verifyFirebaseIdToken(idToken, projectId) {
  if (!idToken || idToken.length < 40 || idToken.length > 6000 || !projectId) {
    return null;
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  try {
    const decoder = new TextDecoder();
    const header = JSON.parse(decoder.decode(base64UrlToUint8Array(headerB64)));
    const payload = JSON.parse(decoder.decode(base64UrlToUint8Array(payloadB64)));

    if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIssuer = `https://securetoken.google.com/${projectId}`;

    if (
      !payload ||
      payload.aud !== projectId ||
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
    let jwk = keys.find((k) => k?.kid === header.kid);
    if (!jwk) {
      keys = await fetchFirebaseJwks(true);
      jwk = keys.find((k) => k?.kid === header.kid);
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
    const validSig = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signatureBytes, signingInput);
    if (!validSig) return null;

    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: true,
    };
  } catch {
    return null;
  }
}

export function resetJwksCacheForTests() {
  cachedJwks = { keys: [], expiresAtMs: 0 };
}

export function extractInteractionText(interaction) {
  if (!interaction || typeof interaction !== 'object') return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  // Raw REST Interactions API returns `steps` and/or `outputs`
  if (Array.isArray(interaction.steps) && interaction.steps.length > 0) {
    const textParts = [];
    for (const step of interaction.steps) {
      const isModelStep =
        step?.type === 'model_output' || step?.role === 'model' || (!step?.type && Array.isArray(step?.content));
      if (!isModelStep || !Array.isArray(step?.content)) continue;
      for (const block of step.content) {
        if (typeof block?.text === 'string' && block.text.trim()) {
          textParts.push(block.text);
        }
      }
    }
    if (textParts.length > 0) return textParts.join('\n').trim();
  }

  if (Array.isArray(interaction.outputs) && interaction.outputs.length > 0) {
    const textParts = interaction.outputs
      .filter((item) => typeof item?.text === 'string' && item.text.trim())
      .map((item) => item.text);
    if (textParts.length > 0) return textParts.join('\n').trim();
  }

  return '';
}

async function callGeminiInteractions({
  apiKey,
  model,
  systemInstruction,
  contentBlocks,
  responseSchema = EVALUATION_JSON_SCHEMA,
}) {
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const body = JSON.stringify({
    model,
    system_instruction: systemInstruction,
    input: contentBlocks,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: responseSchema,
    },
  });

  let lastErrorText = '';
  let lastStatus = 500;

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
        'User-Agent': 'aistudio-build',
      },
      body,
    });

    if (res.ok) {
      return await res.json();
    }

    lastStatus = res.status;
    lastErrorText = await res.text().catch(() => '');
    const isTransient = res.status === 503 || res.status === 504 || lastErrorText.includes('UNAVAILABLE');
    if (attempt === 0 && isTransient) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      continue;
    }
    break;
  }

  const err = new Error(lastErrorText || `Gemini Interactions API failed with HTTP ${lastStatus}`);
  err.httpStatus = lastStatus;
  throw err;
}

function shouldFallbackModel(err) {
  const status = typeof err?.httpStatus === 'number' ? err.httpStatus : 0;
  const msg = String(err?.message || '');
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE')
  );
}

async function callGeminiWithModelFallback({
  apiKey,
  primaryModel,
  fallbackModel,
  systemInstruction,
  contentBlocks,
  responseSchema = EVALUATION_JSON_SCHEMA,
}) {
  try {
    const interaction = await callGeminiInteractions({
      apiKey,
      model: primaryModel,
      systemInstruction,
      contentBlocks,
      responseSchema,
    });
    return { interaction, model: primaryModel, usedFallbackModel: false };
  } catch (primaryErr) {
    if (fallbackModel && fallbackModel !== primaryModel && shouldFallbackModel(primaryErr)) {
      const interaction = await callGeminiInteractions({
        apiKey,
        model: fallbackModel,
        systemInstruction,
        contentBlocks,
        responseSchema,
      });
      return { interaction, model: fallbackModel, usedFallbackModel: true };
    }
    throw primaryErr;
  }
}

function sanitizeEvaluationObject(parsed, maxMarks) {
  const safeParsed = parsed && typeof parsed === 'object' ? parsed : {};
  const sanitizedRubric = Array.isArray(safeParsed.rubric)
    ? safeParsed.rubric.slice(0, 10).map((item) => {
        const cMax = Math.max(0.5, Number(item?.maxMarks) || 1);
        const cAward = Math.min(cMax, Math.max(0, Number(item?.awardedMarks) || 0));
        const status =
          item?.status === 'met' || item?.status === 'partial' || item?.status === 'missed'
            ? item.status
            : cAward >= cMax
              ? 'met'
              : cAward > 0
                ? 'partial'
                : 'missed';
        return {
          criterion: String(item?.criterion || 'Evaluation Criterion').slice(0, 200),
          maxMarks: Number(cMax.toFixed(1)),
          awardedMarks: Number(cAward.toFixed(1)),
          status,
          comment: String(item?.comment || '').slice(0, 600),
        };
      })
    : [];

  const safeAwarded = Math.min(
    maxMarks,
    Math.max(0, Number((Number(safeParsed.awardedMarks) || 0).toFixed(1))),
  );

  return {
    totalMarks: maxMarks,
    awardedMarks: safeAwarded,
    overallSummary: String(safeParsed.overallSummary || 'Evaluation completed.').slice(0, 1500),
    presentationFeedback: String(safeParsed.presentationFeedback || '').slice(0, 1000),
    missingConcepts: Array.isArray(safeParsed.missingConcepts)
      ? safeParsed.missingConcepts
          .filter((x) => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 8)
          .map((x) => x.trim().slice(0, 260))
      : [],
    rubric: sanitizedRubric,
    icaiSuggestedApproach: String(safeParsed.icaiSuggestedApproach || '').slice(0, 2500),
  };
}

async function handleAnalyze(request, env) {
  const firebaseProjectId =
    (typeof env?.FIREBASE_PROJECT_ID === 'string' && env.FIREBASE_PROJECT_ID.trim()) ||
    DEFAULT_FIREBASE_PROJECT_ID;
  const geminiApiKey = typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  const model = (typeof env?.GEMINI_MODEL === 'string' && env.GEMINI_MODEL.trim()) || DEFAULT_GEMINI_MODEL;
  const fallbackModel =
    typeof env?.GEMINI_FALLBACK_MODEL === 'string'
      ? env.GEMINI_FALLBACK_MODEL.trim()
      : DEFAULT_FALLBACK_GEMINI_MODEL;

  if (!geminiApiKey) {
    return jsonResponse(
      { error: 'Worker is missing the GEMINI_API_KEY secret in Cloudflare settings.' },
      503,
      request,
      env,
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!bearerMatch) {
    return jsonResponse(
      { error: 'Please sign in with a verified Google account to run AI evaluation.' },
      401,
      request,
      env,
    );
  }

  const verifiedUser = await verifyFirebaseIdToken(bearerMatch[1].trim(), firebaseProjectId);
  if (!verifiedUser) {
    return jsonResponse(
      { error: 'Your sign-in session could not be verified. Please sign in again.' },
      401,
      request,
      env,
    );
  }

  const contentLength = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return jsonResponse(
      { error: 'The uploaded PDF or image payload is too large for analysis. Please keep PDFs under 7.5 MB.' },
      413,
      request,
      env,
    );
  }

  let body;
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_JSON_BODY_BYTES) {
      return jsonResponse(
        { error: 'The uploaded PDF or image payload is too large for analysis. Please keep PDFs under 7.5 MB.' },
        413,
        request,
        env,
      );
    }
    body = JSON.parse(rawText || '{}');
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400, request, env);
  }

  const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
  const questionTitle = typeof body.questionTitle === 'string' ? body.questionTitle.trim().slice(0, 240) : '';
  const commonScenario = typeof body.commonScenario === 'string' ? body.commonScenario.trim().slice(0, 3000) : '';
  const questionPrompt = typeof body.questionPrompt === 'string' ? body.questionPrompt.trim().slice(0, 6000) : '';
  const rawMaxMarks = typeof body.maxMarks === 'number' ? body.maxMarks : Number(body.maxMarks);
  const maxMarks = Number.isFinite(rawMaxMarks) ? Math.min(40, Math.max(1, Math.round(rawMaxMarks))) : 8;
  const mode = body.mode;

  if (subjectName.length < 2 || questionTitle.length < 3 || questionPrompt.length < 15) {
    return jsonResponse(
      { error: 'Question details are incomplete. Please provide a valid subject, title, and prompt.' },
      400,
      request,
      env,
    );
  }

  if (mode !== 'typed' && mode !== 'pdf' && mode !== 'images') {
    return jsonResponse(
      { error: 'Unsupported answer mode. Choose typed, pdf, or images.' },
      400,
      request,
      env,
    );
  }

  const expectedKeyPoints = Array.isArray(body.expectedKeyPoints)
    ? body.expectedKeyPoints
        .filter((item) => typeof item === 'string' && item.trim().length > 0)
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

  const typedAnswer = typeof body.typedAnswer === 'string' ? body.typedAnswer.trim().slice(0, 25000) : '';
  const contentBlocks = [];

  if (mode === 'typed') {
    if (typedAnswer.length < 25) {
      return jsonResponse(
        { error: 'Please write at least 25 characters before requesting evaluation.' },
        400,
        request,
        env,
      );
    }
  } else {
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (rawAttachments.length === 0) {
      return jsonResponse(
        { error: 'Please attach a PDF or handwritten answer sheet image(s) to analyze.' },
        400,
        request,
        env,
      );
    }
    if (mode === 'pdf' && rawAttachments.length > 1) {
      return jsonResponse({ error: 'Please upload a single PDF file per question.' }, 400, request, env);
    }
    if (mode === 'images' && rawAttachments.length > 6) {
      return jsonResponse({ error: 'You can upload up to 6 page images per question.' }, 400, request, env);
    }

    let totalDecodedBytes = 0;
    for (let i = 0; i < rawAttachments.length; i++) {
      const att = rawAttachments[i] || {};
      const mimeType = typeof att.mimeType === 'string' ? att.mimeType.trim().toLowerCase() : '';
      const base64Data = typeof att.base64Data === 'string' ? att.base64Data.trim() : '';

      if (!isValidBase64(base64Data)) {
        return jsonResponse({ error: `Attachment #${i + 1} is malformed or empty.` }, 400, request, env);
      }
      totalDecodedBytes += estimateBase64Bytes(base64Data);
      if (totalDecodedBytes > MAX_TOTAL_BINARY_BYTES) {
        return jsonResponse(
          { error: 'Total attachment size exceeds the 8 MB limit for analysis.' },
          400,
          request,
          env,
        );
      }

      if (mode === 'pdf') {
        if (mimeType !== 'application/pdf') {
          return jsonResponse(
            { error: 'Only application/pdf files are allowed in PDF upload mode.' },
            400,
            request,
            env,
          );
        }
        contentBlocks.push({
          type: 'document',
          mime_type: 'application/pdf',
          data: base64Data,
        });
      } else {
        if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
          return jsonResponse(
            { error: 'Only JPEG, PNG, or WebP images are allowed in image upload mode.' },
            400,
            request,
            env,
          );
        }
        contentBlocks.push({
          type: 'image',
          mime_type: mimeType,
          data: base64Data,
        });
      }
    }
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

  promptLines.push('Question:', questionPrompt, '', 'ICAI Evaluation Key Points / Expected Hints:', keyPointsBlock, '');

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
    const { interaction, model: usedModel, usedFallbackModel } = await callGeminiWithModelFallback({
      apiKey: geminiApiKey,
      primaryModel: model,
      fallbackModel,
      systemInstruction,
      contentBlocks,
      responseSchema: EVALUATION_JSON_SCHEMA,
    });

    const rawOutput = extractInteractionText(interaction);
    const rawJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!rawJson) {
      return jsonResponse(
        { error: 'Gemini returned an empty evaluation response. Please try again.' },
        502,
        request,
        env,
      );
    }

    const parsed = JSON.parse(rawJson);
    const evaluation = sanitizeEvaluationObject(parsed, maxMarks);

    return jsonResponse(
      {
        evaluation,
        evaluatedAt: new Date().toISOString(),
        model: usedModel,
        usedFallbackModel,
      },
      200,
      request,
      env,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const httpStatus = typeof err?.httpStatus === 'number' ? err.httpStatus : 500;
    const classified = classifyGeminiApiError(msg, httpStatus);
    return jsonResponse({ error: classified.message }, classified.status, request, env);
  }
}

async function handleAnalyzeBatch(request, env) {
  const firebaseProjectId =
    (typeof env?.FIREBASE_PROJECT_ID === 'string' && env.FIREBASE_PROJECT_ID.trim()) ||
    DEFAULT_FIREBASE_PROJECT_ID;
  const geminiApiKey = typeof env?.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY.trim() : '';
  const model = (typeof env?.GEMINI_MODEL === 'string' && env.GEMINI_MODEL.trim()) || DEFAULT_GEMINI_MODEL;
  const fallbackModel =
    typeof env?.GEMINI_FALLBACK_MODEL === 'string'
      ? env.GEMINI_FALLBACK_MODEL.trim()
      : DEFAULT_FALLBACK_GEMINI_MODEL;

  if (!geminiApiKey) {
    return jsonResponse(
      { error: 'Worker is missing the GEMINI_API_KEY secret in Cloudflare settings.' },
      503,
      request,
      env,
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!bearerMatch) {
    return jsonResponse(
      { error: 'Please sign in with a verified account to run batch AI evaluation.' },
      401,
      request,
      env,
    );
  }

  const verifiedUser = await verifyFirebaseIdToken(bearerMatch[1].trim(), firebaseProjectId);
  if (!verifiedUser) {
    return jsonResponse(
      { error: 'Your sign-in session could not be verified. Please sign in again.' },
      401,
      request,
      env,
    );
  }

  const contentLength = Number(request.headers.get('Content-Length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    return jsonResponse(
      { error: 'The combined batch PDF exceeds the 14 MB limit. Split into smaller batches or compress the PDF.' },
      413,
      request,
      env,
    );
  }

  let body;
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_JSON_BODY_BYTES) {
      return jsonResponse(
        { error: 'The combined batch PDF exceeds the 14 MB limit. Split into smaller batches or compress the PDF.' },
        413,
        request,
        env,
      );
    }
    body = JSON.parse(rawText || '{}');
  } catch {
    return jsonResponse({ error: 'Invalid JSON request payload.' }, 400, request, env);
  }

  const subjectName = typeof body.subjectName === 'string' ? body.subjectName.trim().slice(0, 120) : '';
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (subjectName.length < 2 || rawItems.length === 0) {
    return jsonResponse(
      { error: 'Provide a valid subject and at least 1 question for batch evaluation.' },
      400,
      request,
      env,
    );
  }
  if (rawItems.length > MAX_BATCH_QUESTIONS) {
    return jsonResponse(
      { error: `Batch evaluation supports up to ${MAX_BATCH_QUESTIONS} questions per request.` },
      400,
      request,
      env,
    );
  }

  const contentBlocks = [];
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
        return jsonResponse({ error: 'Combined batch attachment must be a PDF document.' }, 400, request, env);
      }
      if (!isValidBase64(base64Data)) {
        return jsonResponse({ error: 'Combined batch PDF payload is malformed.' }, 400, request, env);
      }
      if (estimateBase64Bytes(base64Data) > MAX_TOTAL_BINARY_BYTES) {
        return jsonResponse(
          { error: 'Combined batch PDF exceeds the 14 MB size limit for analysis.' },
          413,
          request,
          env,
        );
      }
      contentBlocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: base64Data,
      });
      hasCombinedPdf = true;
    }
  }

  const normalizedItems = [];
  const seenScenarios = new Map();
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
      return jsonResponse(
        { error: `Question #${i + 1} is missing required question details.` },
        400,
        request,
        env,
      );
    }
    if (mode === 'typed' && typedAnswer.length < 15) {
      return jsonResponse(
        { error: `Question ${questionRef} has an empty or too-short typed answer.` },
        400,
        request,
        env,
      );
    }
    if (mode !== 'typed' && !hasCombinedPdf) {
      return jsonResponse(
        { error: `Question ${questionRef} expects PDF pages, but no combined PDF was attached.` },
        400,
        request,
        env,
      );
    }

    totalPaperMarks += maxMarks;
    normalizedItems.push({ questionId, questionRef, maxMarks });

    const expectedKeyPoints = Array.isArray(raw.expectedKeyPoints)
      ? raw.expectedKeyPoints
          .filter((item) => typeof item === 'string' && item.trim().length > 0)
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
    if (markingSchemeJson) {
      promptLines.push('Structured ICAI Marking Scheme:', markingSchemeJson);
    }
    if (markingRubricJson) {
      promptLines.push('Detailed AI Evaluation Rubric:', markingRubricJson);
    }
    if (suggestedAnswerJson) {
      promptLines.push('Reference Suggested Answer:', suggestedAnswerJson);
    }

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
    const { interaction, model: usedModel, usedFallbackModel } = await callGeminiWithModelFallback({
      apiKey: geminiApiKey,
      primaryModel: model,
      fallbackModel,
      systemInstruction,
      contentBlocks,
      responseSchema: BATCH_EVALUATION_JSON_SCHEMA,
    });

    const rawOutput = extractInteractionText(interaction);
    const rawJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (!rawJson) {
      return jsonResponse(
        { error: 'Gemini returned an empty batch evaluation response. Please try again.' },
        502,
        request,
        env,
      );
    }

    const parsed = JSON.parse(rawJson);
    const rawResults = Array.isArray(parsed?.results) ? parsed.results : [];
    const byId = new Map();
    for (const r of rawResults) {
      if (r && typeof r.questionId === 'string' && r.evaluation) {
        byId.set(r.questionId.trim(), r.evaluation);
      }
    }

    const sanitizedResults = normalizedItems.map((item, idx) => {
      const matchedEval =
        byId.get(item.questionId) ||
        (rawResults[idx] && rawResults[idx].evaluation) ||
        null;
      return {
        questionId: item.questionId,
        evaluation: sanitizeEvaluationObject(matchedEval, item.maxMarks),
      };
    });

    return jsonResponse(
      {
        results: sanitizedResults,
        evaluatedAt: new Date().toISOString(),
        model: usedModel,
        usedFallbackModel,
      },
      200,
      request,
      env,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const httpStatus = typeof err?.httpStatus === 'number' ? err.httpStatus : 500;
    const classified = classifyGeminiApiError(msg, httpStatus);
    return jsonResponse({ error: classified.message }, classified.status, request, env);
  }
}

export function classifyGeminiApiError(rawMessage, httpStatus = 500) {
  const safeRaw = String(rawMessage || '').replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]');
  let parsedReason = '';
  let parsedStatus = '';
  let parsedMessage = '';

  try {
    const parsed = JSON.parse(safeRaw);
    const errObj = parsed?.error || parsed;
    parsedStatus = typeof errObj?.status === 'string' ? errObj.status : '';
    parsedMessage = typeof errObj?.message === 'string' ? errObj.message : '';
    if (Array.isArray(errObj?.details)) {
      for (const detail of errObj.details) {
        if (typeof detail?.reason === 'string' && detail.reason) {
          parsedReason = detail.reason;
          break;
        }
      }
    }
  } catch {
    parsedMessage = safeRaw;
  }

  const combined = `${parsedReason} ${parsedStatus} ${parsedMessage} ${safeRaw}`;

  if (httpStatus === 429 || combined.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini free-tier rate limit reached right now. Please wait a minute and retry.',
    };
  }

  if (combined.includes('API_KEY_HTTP_REFERRER_BLOCKED') || /referer.*blocked/i.test(combined)) {
    return {
      status: 502,
      message:
        'GEMINI_API_KEY has Website/HTTP Referrer restrictions in Google Cloud Console, which blocks server-side Cloudflare Worker requests. Use a separate Gemini API key with Application restrictions set to None (and Generative Language API allowed) in Cloudflare Secrets.',
    };
  }

  if (
    combined.includes('API_KEY_SERVICE_BLOCKED') ||
    combined.includes('SERVICE_DISABLED') ||
    /Generative Language API has not been used/i.test(combined)
  ) {
    return {
      status: 502,
      message:
        'GEMINI_API_KEY is not allowed to call the Generative Language API. In Google Cloud Console -> Credentials -> your Gemini key -> API restrictions, allow "Generative Language API" (or create a fresh key at aistudio.google.com/apikey) and update GEMINI_API_KEY in Cloudflare Secrets.',
    };
  }

  if (combined.includes('API_KEY_INVALID') || /API key not valid/i.test(combined)) {
    return {
      status: 502,
      message:
        'GEMINI_API_KEY in Cloudflare Secrets is invalid or revoked. Generate a fresh key at aistudio.google.com/apikey and update GEMINI_API_KEY in Cloudflare Secrets.',
    };
  }

  if (httpStatus === 404 || parsedStatus === 'NOT_FOUND') {
    return {
      status: 502,
      message: `Gemini model not found (${parsedMessage.slice(0, 180) || 'NOT_FOUND'}). Check GEMINI_MODEL in Cloudflare Worker Variables.`,
    };
  }

  if (httpStatus === 403 || parsedStatus === 'PERMISSION_DENIED') {
    const detailHint = [parsedReason, parsedMessage].filter(Boolean).join(': ').slice(0, 220);
    return {
      status: 502,
      message: detailHint
        ? `Gemini denied the Worker request (${detailHint}). Check GEMINI_API_KEY restrictions in Google Cloud Console / AI Studio.`
        : 'Gemini rejected the Worker API key. Please check GEMINI_API_KEY in Cloudflare Secrets.',
    };
  }

  return {
    status: 500,
    message: 'Unable to complete AI descriptive evaluation right now. Please try again.',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
      const headers = buildSecurityAndCorsHeaders(request, env);
      return new Response(null, { status: 204, headers });
    }

    if (request.method === 'GET' && (pathname === '/api/health' || pathname === '/')) {
      return jsonResponse({ ok: true, service: 'ca-final-descriptive-proxy' }, 200, request, env);
    }

    if (request.method === 'POST' && pathname === '/api/descriptive/analyze') {
      return handleAnalyze(request, env);
    }

    if (request.method === 'POST' && pathname === '/api/descriptive/analyze-batch') {
      return handleAnalyzeBatch(request, env);
    }

    return jsonResponse({ error: 'Route not found.' }, 404, request, env);
  },
};
