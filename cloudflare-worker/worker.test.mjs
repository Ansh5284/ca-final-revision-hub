import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  buildCaCraftSystemInstruction,
  classifyGeminiApiError,
  extractInteractionText,
  resetJwksCacheForTests,
  resolveCaCraftSubject,
  verifyFirebaseIdToken,
} from './worker.js';

const MOCK_ENV = {
  GEMINI_API_KEY: 'test-gemini-key',
  FIREBASE_PROJECT_ID: 'boxwood-victor-466510-f0',
};

function toBase64Url(bytes) {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function createTestRsaSigner(kid = 'test-kid-1') {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  publicJwk.kid = kid;
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';

  async function signJwt(payloadOverrides = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: 'RS256', typ: 'JWT', kid };
    const payload = {
      aud: MOCK_ENV.FIREBASE_PROJECT_ID,
      iss: `https://securetoken.google.com/${MOCK_ENV.FIREBASE_PROJECT_ID}`,
      sub: 'uid-123',
      email: 'student@example.com',
      email_verified: true,
      iat: nowSec - 60,
      auth_time: nowSec - 60,
      exp: nowSec + 3600,
      ...payloadOverrides,
    };
    const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(header)));
    const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
    const sigBuf = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      keyPair.privateKey,
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    return `${headerB64}.${payloadB64}.${toBase64Url(new Uint8Array(sigBuf))}`;
  }

  return { publicJwk, signJwt };
}

test('GET /api/health returns 200 ok with strict CORS for GitHub Pages origin', async () => {
  const req = new Request('https://proxy.example.workers.dev/api/health', {
    method: 'GET',
    headers: { Origin: 'https://studenthub.github.io' },
  });
  const res = await worker.fetch(req, MOCK_ENV);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://studenthub.github.io');
  const body = await res.json();
  assert.equal(body.ok, true);
});

test('OPTIONS preflight omits Access-Control-Allow-Origin for untrusted origins', async () => {
  const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze', {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil-site.example.com' },
  });
  const res = await worker.fetch(req, MOCK_ENV);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('POST /api/descriptive/analyze rejects unauthenticated calls with 401', async () => {
  const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  const res = await worker.fetch(req, MOCK_ENV);
  assert.equal(res.status, 401);
});

test('extractInteractionText reads steps and outputs cleanly', () => {
  assert.equal(
    extractInteractionText({
      steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"ok":1}' }] }],
    }),
    '{"ok":1}',
  );
  assert.equal(
    extractInteractionText({
      outputs: [{ type: 'text', text: '{"ok":2}' }],
    }),
    '{"ok":2}',
  );
});

test('verifyFirebaseIdToken cryptographically validates RS256 JWT and rejects tampered/expired/unverified tokens', async () => {
  resetJwksCacheForTests();
  const { publicJwk, signJwt } = await createTestRsaSigner('kid-crypto-test');
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    if (String(url).includes('service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
      });
    }
    throw new Error(`Unexpected fetch URL: ${String(url)}`);
  };

  try {
    const validJwt = await signJwt();
    const verified = await verifyFirebaseIdToken(validJwt, MOCK_ENV.FIREBASE_PROJECT_ID);
    assert.deepEqual(verified, {
      uid: 'uid-123',
      email: 'student@example.com',
      emailVerified: true,
    });

    // Tampered payload fails cryptographic signature verification
    const parts = validJwt.split('.');
    const tampered = `${parts[0]}.${toBase64Url(
      new TextEncoder().encode(JSON.stringify({ aud: MOCK_ENV.FIREBASE_PROJECT_ID, sub: 'admin' })),
    )}.${parts[2]}`;
    assert.equal(await verifyFirebaseIdToken(tampered, MOCK_ENV.FIREBASE_PROJECT_ID), null);

    // Wrong audience fails
    const wrongAud = await signJwt({ aud: 'other-project' });
    assert.equal(await verifyFirebaseIdToken(wrongAud, MOCK_ENV.FIREBASE_PROJECT_ID), null);

    // Expired token fails
    const expired = await signJwt({ exp: Math.floor(Date.now() / 1000) - 10 });
    assert.equal(await verifyFirebaseIdToken(expired, MOCK_ENV.FIREBASE_PROJECT_ID), null);

    // Unverified email fails
    const unverified = await signJwt({ email_verified: false });
    assert.equal(await verifyFirebaseIdToken(unverified, MOCK_ENV.FIREBASE_PROJECT_ID), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/descriptive/analyze verifies RS256 Firebase JWT without Browser API key and returns sanitized CA Craft evaluation', async () => {
  resetJwksCacheForTests();
  const { publicJwk, signJwt } = await createTestRsaSigner('kid-analyze-1');
  const validJwt = await signJwt();
  const originalFetch = globalThis.fetch;
  let capturedGeminiBody = null;

  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.includes('service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (href.includes('generativelanguage.googleapis.com/v1beta/interactions')) {
      capturedGeminiBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          id: 'int_1',
          status: 'completed',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    totalMarks: 8,
                    awardedMarks: 6.5,
                    overallSummary: 'Strong Ind AS 103 bargain purchase reasoning.',
                    presentationFeedback: 'Good working notes.',
                    missingConcepts: ['Mention OCI route explicitly'],
                    rubric: [
                      {
                        criterion: 'Purchase Consideration',
                        maxMarks: 4,
                        awardedMarks: 3.5,
                        status: 'partial',
                        comment: 'Deferred cash PV accurate.',
                      },
                      {
                        criterion: 'Bargain Purchase Carve-out',
                        maxMarks: 4,
                        awardedMarks: 3,
                        status: 'partial',
                        comment: 'Add Capital Reserve wording.',
                      },
                    ],
                    icaiSuggestedApproach: 'Route bargain purchase gain via OCI to Capital Reserve.',
                  }),
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${href}`);
  };

  try {
    const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validJwt}`,
        Origin: 'https://studenthub.github.io',
      },
      body: JSON.stringify({
        subjectName: 'Financial Reporting',
        questionTitle: 'Q1(a) Ind AS 103 Business Combination',
        questionPrompt: 'Compute goodwill or bargain purchase gain under Ind AS 103.',
        maxMarks: 8,
        mode: 'pdf',
        attachments: [
          {
            fileName: 'answer.pdf',
            mimeType: 'application/pdf',
            base64Data: 'JVBERi0xLjQKMSAwIG9iago8PAo+PgplbmRvYmoKdHJhaWxlcgo8PAo+Pgo=',
          },
        ],
      }),
    });

    const res = await worker.fetch(req, MOCK_ENV);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://studenthub.github.io');
    const data = await res.json();
    assert.equal(data.evaluation.awardedMarks, 6.5);
    assert.equal(data.evaluation.rubric.length, 2);
    assert.equal(capturedGeminiBody.model, 'gemini-helium');
    assert.equal(capturedGeminiBody.store, false);
    assert.equal(capturedGeminiBody.input[0].type, 'document');
    assert.equal(capturedGeminiBody.input[0].mime_type, 'application/pdf');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('classifyGeminiApiError surfaces actionable causes and redacts API keys', () => {
  const referrerErr = classifyGeminiApiError(
    JSON.stringify({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'Requests from referer <empty> are blocked.',
        details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }],
      },
    }),
    403,
  );
  assert.equal(referrerErr.status, 502);
  assert.match(referrerErr.message, /HTTP Referrer restrictions/i);

  const serviceErr = classifyGeminiApiError(
    JSON.stringify({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'Requests to this API generativelanguage.googleapis.com are blocked.',
        details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }],
      },
    }),
    403,
  );
  assert.equal(serviceErr.status, 502);
  assert.match(serviceErr.message, /Generative Language API/i);

  const redactedErr = classifyGeminiApiError(
    JSON.stringify({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'Permission denied for key AIzaSySecretKeyValue123456789012345',
      },
    }),
    403,
  );
  assert.equal(redactedErr.status, 502);
  assert.doesNotMatch(redactedErr.message, /AIzaSy/);
  assert.match(redactedErr.message, /\[redacted-key\]/);
});

test('CA Craft subject routing loads only the matching ICAI Exam Craft guide and stays compact', () => {
  assert.equal(resolveCaCraftSubject('Financial Reporting'), 'fr');
  assert.equal(resolveCaCraftSubject('Advanced Financial Management'), 'afm');
  assert.equal(resolveCaCraftSubject('Advanced Audit'), 'audit');
  assert.equal(resolveCaCraftSubject('Direct Tax Laws & International Taxation'), 'dt');
  assert.equal(resolveCaCraftSubject('Indirect Tax Laws (GST & Customs)'), 'idt');
  assert.equal(resolveCaCraftSubject('Indirect Taxes'), 'idt');

  const idtPrompt = buildCaCraftSystemInstruction('Indirect Taxes', 14);
  assert.match(idtPrompt, /Paper 5 \(IDT\) Exam Craft/);
  assert.match(idtPrompt, /Value \| CGST \| SGST \| IGST/);
  assert.doesNotMatch(idtPrompt, /Paper 4 \(DT\) Exam Craft/);
  assert.doesNotMatch(idtPrompt, /Paper 1 \(FR\) Exam Craft/);
  assert.ok(idtPrompt.length < 2200, `Expected compact system instruction, got ${idtPrompt.length} chars`);

  const afmPrompt = buildCaCraftSystemInstruction('Advanced Financial Management', 8);
  assert.match(afmPrompt, /Paper 2 \(AFM\) Exam Craft/);
  assert.match(afmPrompt, /4-line linear interpolation/);
  assert.doesNotMatch(afmPrompt, /Ind AS 103/);

  const auditPrompt = buildCaCraftSystemInstruction('Advanced Audit', 5);
  assert.match(auditPrompt, /Mandatory 3-Part Audit Pattern/);
  assert.match(auditPrompt, /Citation Accuracy 25%/);

  const dtPrompt = buildCaCraftSystemInstruction('Direct Taxes', 14);
  assert.match(dtPrompt, /IPAC headings/);
  assert.match(dtPrompt, /35th\/65th percentile/);

  const frPrompt = buildCaCraftSystemInstruction('Financial Reporting', 14);
  assert.match(frPrompt, /Schedule III Div II/);
  assert.match(frPrompt, /Ind AS 103 Bargain Purchase/);
});

test('POST /api/descriptive/analyze automatically falls back to gemini-3.5-flash-lite on 429 rate limit', async () => {
  resetJwksCacheForTests();
  const { publicJwk, signJwt } = await createTestRsaSigner('kid-fallback-1');
  const validJwt = await signJwt();
  const originalFetch = globalThis.fetch;
  const calledModels = [];

  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.includes('service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (href.includes('generativelanguage.googleapis.com/v1beta/interactions')) {
      const parsedBody = JSON.parse(init.body);
      calledModels.push(parsedBody.model);
      if (parsedBody.model === 'gemini-helium') {
        return new Response(
          JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          id: 'int_fallback',
          status: 'completed',
          output_text: JSON.stringify({
            totalMarks: 6,
            awardedMarks: 5,
            overallSummary: 'Evaluated cleanly via Flash-Lite fallback.',
            presentationFeedback: 'Clear working notes.',
            missingConcepts: [],
            rubric: [
              {
                criterion: 'NRV Computation',
                maxMarks: 6,
                awardedMarks: 5,
                status: 'partial',
                comment: 'Minor rounding difference.',
              },
            ],
            icaiSuggestedApproach: 'Compare cost vs NRV item by item.',
          }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${href}`);
  };

  try {
    const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validJwt}`,
      },
      body: JSON.stringify({
        subjectName: 'Financial Reporting',
        questionTitle: 'Q1 Ind AS 2 Inventory',
        questionPrompt: 'Compute closing inventory value under Ind AS 2.',
        maxMarks: 6,
        mode: 'typed',
        typedAnswer: 'Under Ind AS 2, inventory is valued at lower of Cost or NRV on item-by-item basis.',
      }),
    });

    const res = await worker.fetch(req, MOCK_ENV);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(calledModels, ['gemini-helium', 'gemini-3.5-flash-lite']);
    assert.equal(data.model, 'gemini-3.5-flash-lite');
    assert.equal(data.usedFallbackModel, true);
    assert.equal(data.evaluation.awardedMarks, 5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/descriptive/analyze-batch evaluates multiple questions in ONE Gemini request with page-range mapping', async () => {
  resetJwksCacheForTests();
  const { publicJwk, signJwt } = await createTestRsaSigner('kid-batch-1');
  const validJwt = await signJwt();
  const originalFetch = globalThis.fetch;
  let geminiCalls = 0;
  let capturedBody = null;

  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.includes('service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (href.includes('generativelanguage.googleapis.com/v1beta/interactions')) {
      geminiCalls += 1;
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          id: 'int_batch_1',
          status: 'completed',
          output_text: JSON.stringify({
            results: [
              {
                questionId: 'q_1a',
                evaluation: {
                  totalMarks: 6,
                  awardedMarks: 4.5,
                  overallSummary: 'Good Ind AS 2 analysis.',
                  presentationFeedback: 'Clean table.',
                  missingConcepts: ['Mention abnormal loss exclusion'],
                  rubric: [
                    {
                      criterion: 'Cost vs NRV',
                      maxMarks: 6,
                      awardedMarks: 4.5,
                      status: 'partial',
                      comment: 'Correct NRV.',
                    },
                  ],
                  icaiSuggestedApproach: 'Exclude abnormal waste.',
                },
              },
              {
                questionId: 'q_1b',
                evaluation: {
                  totalMarks: 6,
                  awardedMarks: 5.5,
                  overallSummary: 'Strong Ind AS 23 borrowing costs.',
                  presentationFeedback: 'Good capitalization rate working note.',
                  missingConcepts: [],
                  rubric: [
                    {
                      criterion: 'Capitalization Rate',
                      maxMarks: 6,
                      awardedMarks: 5.5,
                      status: 'partial',
                      comment: 'Accurate weighted average rate.',
                    },
                  ],
                  icaiSuggestedApproach: 'Capitalize general borrowings using weighted average rate.',
                },
              },
            ],
          }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected fetch URL: ${href}`);
  };

  try {
    const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze-batch', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${validJwt}`,
      },
      body: JSON.stringify({
        subjectName: 'Financial Reporting',
        combinedPdf: {
          fileName: 'full-paper.pdf',
          mimeType: 'application/pdf',
          base64Data: 'JVBERi0xLjQKMSAwIG9iago8PAo+PgplbmRvYmoKdHJhaWxlcgo8PAo+Pgo=',
          totalPages: 6,
        },
        items: [
          {
            questionId: 'q_1a',
            questionRef: 'Q1(a)',
            questionTitle: 'Ind AS 2 Inventories',
            commonScenario: 'Alpha Ltd manufactures specialty chemicals.',
            questionPrompt: 'Calculate closing inventory value.',
            maxMarks: 6,
            mode: 'pdf',
            pdfPageRangeLabel: '1-3',
          },
          {
            questionId: 'q_1b',
            questionRef: 'Q1(b)',
            questionTitle: 'Ind AS 23 Borrowing Costs',
            commonScenario: 'Alpha Ltd manufactures specialty chemicals.',
            questionPrompt: 'Calculate borrowing cost eligible for capitalization.',
            maxMarks: 6,
            mode: 'pdf',
            pdfPageRangeLabel: '4-6',
          },
        ],
      }),
    });

    const res = await worker.fetch(req, MOCK_ENV);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(geminiCalls, 1);
    assert.equal(data.results.length, 2);
    assert.equal(data.results[0].questionId, 'q_1a');
    assert.equal(data.results[0].evaluation.awardedMarks, 4.5);
    assert.equal(data.results[1].questionId, 'q_1b');
    assert.equal(data.results[1].evaluation.awardedMarks, 5.5);
    assert.equal(capturedBody.input[0].type, 'document');
    assert.match(capturedBody.input[1].text, /page\(s\) 1-3/i);
    assert.match(capturedBody.input[1].text, /page\(s\) 4-6/i);
    assert.match(capturedBody.input[1].text, /Same as Q1\(a\)/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});



