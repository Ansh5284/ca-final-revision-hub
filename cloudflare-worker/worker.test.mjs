import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  extractInteractionText,
  resetJwksCacheForTests,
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
