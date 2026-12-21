import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { extractInteractionText } from './worker.js';

const MOCK_ENV = {
  GEMINI_API_KEY: 'test-gemini-key',
  FIREBASE_WEB_API_KEY: 'test-firebase-web-key',
};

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

test('POST /api/descriptive/analyze verifies Firebase token and returns sanitized CA Craft evaluation', async () => {
  const originalFetch = globalThis.fetch;
  let capturedGeminiBody = null;

  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.includes('identitytoolkit.googleapis.com')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'uid-123', email: 'student@example.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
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
    const fakeToken = 'x'.repeat(80);
    const req = new Request('https://proxy.example.workers.dev/api/descriptive/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fakeToken}`,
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
