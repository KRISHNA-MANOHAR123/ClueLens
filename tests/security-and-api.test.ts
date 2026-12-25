import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp, type CreateAppOptions } from '../server/app.ts';
import {
  discoverEndpointFromApiInfo,
  isBlockedModelHost,
  readGradioConfigFromEnv,
  resolveGradioConnectTarget,
  resolveGradioProbeBaseUrl,
} from '../server/gradioClient.ts';
import { BoundedConcurrencyQueue, ModelRateLimiter } from '../server/limits.ts';
import { validateAndCapModelOutput } from '../server/validation.ts';
import {
  rebuildPuzzleFromClues,
  splitPuzzleIntoClues,
} from '../shared/clues.ts';
import { EXAMPLE_PUZZLES } from '../shared/examples.ts';
import {
  applyCorrectedAnswer,
  buildTrainingChatExample,
  MAX_MODEL_OUTPUT_CHARS,
  parseReasoningOutput,
  sanitizeCsvCell,
  sanitizeTrainingField,
  toPlainText,
} from '../shared/reasoning.ts';

async function withServer(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = createApp({ silentLogs: true, ...options });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Validation: rejects empty, >2000 chars, unknown fields, and control characters', async () => {
  let modelCalls = 0;
  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      callModel: async () => {
        modelCalls += 1;
        return { base: 'ANSWER: 1', fineTuned: 'ANSWER: 1' };
      },
    },
    async (baseUrl) => {
      // Empty / whitespace
      const emptyRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: '   \n\t  ' }),
      });
      assert.equal(emptyRes.status, 400);

      // Over 2000 characters
      const longRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'a'.repeat(2001) }),
      });
      assert.equal(longRes.status, 400);

      // Unknown field (including attempted MODEL_URL injection)
      const unknownRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          puzzle: 'What is 2 + 2?',
          modelUrl: 'http://169.254.169.254',
        }),
      });
      assert.equal(unknownRes.status, 400);

      // Control characters (NUL and ESC)
      const ctrlRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'Valid text\u0000hidden' }),
      });
      assert.equal(ctrlRes.status, 400);

      const escRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'ANSI \u001b[31mred' }),
      });
      assert.equal(escRes.status, 400);

      assert.equal(modelCalls, 0);

      // Valid puzzle succeeds
      const okRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'What is 2 + 2?' }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(modelCalls, 1);
    },
  );
});

test('Oversized body: rejects JSON payload above 10 KB with 413', async () => {
  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      callModel: async () => ({ base: 'ok', fineTuned: 'ok' }),
    },
    async (baseUrl) => {
      const oversizedPayload = JSON.stringify({ puzzle: 'x'.repeat(12 * 1024) });
      const res = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: oversizedPayload,
      });
      assert.equal(res.status, 413);
      const body = (await res.json()) as { error: string };
      assert.match(body.error, /10 KB/i);
    },
  );
});

test('Rate limits: enforces 10 calls/min per IP (including clue reruns) and global cap', async () => {
  let fakeNow = 1_000_000;
  const limiter = new ModelRateLimiter({
    windowMs: 60_000,
    maxPerIp: 10,
    maxGlobal: 12,
    now: () => fakeNow,
  });

  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      trustProxy: 1,
      rateLimiter: limiter,
      callModel: async (puzzle) => ({
        base: `ANSWER: ${puzzle.length}`,
        fineTuned: `ANSWER: ${puzzle.length}`,
      }),
    },
    async (baseUrl) => {
      // 10 calls from IP A (mixing initial solves and clue reruns) all succeed
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${baseUrl}/api/solve`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.10',
          },
          body: JSON.stringify({ puzzle: `Puzzle iteration ${i}` }),
        });
        assert.equal(res.status, 200);
      }

      // 11th call from IP A fails with 429 + Retry-After
      const blockedIp = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ puzzle: 'Clue rerun 11' }),
      });
      assert.equal(blockedIp.status, 429);
      assert.ok(Number(blockedIp.headers.get('retry-after')) >= 1);

      // IP B can make 2 more calls before hitting the 12/min global cap
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${baseUrl}/api/solve`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.20',
          },
          body: JSON.stringify({ puzzle: `Global call ${i}` }),
        });
        assert.equal(res.status, 200);
      }

      const blockedGlobal = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.30',
        },
        body: JSON.stringify({ puzzle: 'Over global cap' }),
      });
      assert.equal(blockedGlobal.status, 429);
      const body = (await blockedGlobal.json()) as { error: string };
      assert.match(body.error, /global/i);

      // Advancing clock past 60s restores quota
      fakeNow += 61_000;
      const afterWindow = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ puzzle: 'After window reset' }),
      });
      assert.equal(afterWindow.status, 200);
    },
  );
});

test('Concurrency & queue: enforces max 2 concurrent calls and rejects queue overflow with 503', async () => {
  let active = 0;
  let peakActive = 0;
  const resolvers: Array<() => void> = [];

  const queue = new BoundedConcurrencyQueue({
    maxConcurrent: 2,
    maxQueueSize: 1,
    queueTimeoutMs: 5_000,
    callTimeoutMs: 5_000,
  });

  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      concurrencyQueue: queue,
      callModel: async () => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        active -= 1;
        return { base: 'ANSWER: ok', fineTuned: 'ANSWER: ok' };
      },
    },
    async (baseUrl) => {
      const fire = () =>
        fetch(`${baseUrl}/api/solve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ puzzle: 'Concurrent puzzle' }),
        });

      // Launch 4 simultaneous requests: 2 active + 1 queued + 1 rejected (503)
      const p1 = fire();
      const p2 = fire();
      const p3 = fire();
      await new Promise((r) => setTimeout(r, 30));
      const p4 = fire();

      const res4 = await p4;
      assert.equal(res4.status, 503);
      assert.equal(peakActive, 2);

      // Release all 3 active/queued tasks cleanly
      let released = 0;
      while (released < 3) {
        while (resolvers.length > 0) {
          resolvers.shift()?.();
          released += 1;
        }
        if (released < 3) {
          await new Promise((r) => setTimeout(r, 15));
        }
      }

      const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 200);
      assert.equal(peakActive, 2);
    },
  );
});

test('Timeouts: aborts slow upstream call and returns 504 with generic message', async () => {
  let sawAbort = false;
  const queue = new BoundedConcurrencyQueue({
    maxConcurrent: 2,
    maxQueueSize: 2,
    queueTimeoutMs: 1_000,
    callTimeoutMs: 80,
  });

  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      concurrencyQueue: queue,
      callModel: async (_puzzle, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              sawAbort = true;
              reject(new Error('aborted'));
            },
            { once: true },
          );
        }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'Slow puzzle' }),
      });
      assert.equal(res.status, 504);
      const body = (await res.json()) as { error: string };
      assert.match(body.error, /timed out/i);
      assert.equal(sawAbort, true);
    },
  );
});

test('XSS strings, output capping, and CSV formula-injection sanitisation', async () => {
  const xssInput = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
  const hugeOutput = 'A'.repeat(MAX_MODEL_OUTPUT_CHARS + 500);

  await withServer(
    {
      isDev: true,
      enforceHttps: false,
      callModel: async (puzzle) => ({
        base: `ANSWER: ${puzzle}\u0000`,
        fineTuned: hugeOutput,
      }),
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: xssInput }),
      });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /application\/json/i);

      const data = (await res.json()) as { base: string; fineTuned: string };
      assert.equal(data.base, `ANSWER: ${xssInput}`);
      assert.ok(data.fineTuned.includes('Output truncated'));
      assert.ok(data.fineTuned.length < MAX_MODEL_OUTPUT_CHARS + 100);
    },
  );

  // Model validator rejects non-string responses
  assert.throws(() => validateAndCapModelOutput({ base: 123, fineTuned: 'ok' }));

  // CSV formula injection defence
  assert.equal(sanitizeCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(sanitizeCsvCell('+cmd|calc'), `"'+cmd|calc"`);
  assert.equal(sanitizeCsvCell('-2+3'), `"'-2+3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), `"'@SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('\t=1+1'), `"'\t=1+1"`);
  assert.equal(sanitizeCsvCell('  =HYPERLINK("http://evil")'), `"'  =HYPERLINK(""http://evil"")"`);
  assert.equal(sanitizeCsvCell('Normal answer 36'), '"Normal answer 36"');

  // JSONL training field sanitisation & corrected-answer rewriting
  assert.equal(sanitizeTrainingField('=1+1\u0007\n@SUM(A1)'), "'=1+1\n'@SUM(A1)");
  const corrected = applyCorrectedAnswer(
    'FACTS: A=3B\nGOAL: Find A\nMODEL: Linear\nSTEPS: Solve\nCHECK: Ok\nANSWER: 24',
    '36 years',
  );
  assert.match(corrected, /ANSWER: 36 years$/);
  const chatRow = buildTrainingChatExample('=evil prompt', corrected);
  assert.equal(chatRow.messages.length, 3);
  assert.equal(chatRow.messages[0].role, 'system');
  assert.equal(chatRow.messages[1].content, "'=evil prompt");
  assert.equal(chatRow.messages[2].role, 'assistant');

  // Verify frontend source never uses dangerouslySetInnerHTML, innerHTML, or eval
  const srcFiles = [
    'src/App.tsx',
    'src/pages/LandingPage.tsx',
    'src/pages/ChatApp.tsx',
    'src/pages/DemoTourPage.tsx',
    'src/pages/NotFoundPage.tsx',
    'src/landing/LandingCharts.tsx',
    'src/landing/waterfallScene.ts',
    'src/landing/chartsData.ts',
    'src/components/ReasoningStage.tsx',
    'src/components/SeatingDiagram.tsx',
    'shared/verifier.ts',
    'src/components/ClueTester.tsx',
    'src/components/HistorySidebar.tsx',
    'src/components/FlaggedDrawer.tsx',
    'src/components/ProgressView.tsx',
    'src/components/PracticeView.tsx',
    'src/components/ShortcutsDialog.tsx',
    'src/components/ErrorBoundary.tsx',
    'src/components/ResultsView.tsx',
    'src/components/AboutView.tsx',
  ];
  for (const relPath of srcFiles) {
    const content = await fs.readFile(path.resolve(process.cwd(), relPath), 'utf-8');
    assert.equal(content.includes('dangerouslySetInnerHTML'), false, relPath);
    assert.equal(/\beval\s*\(/.test(content), false, relPath);
    assert.equal(content.includes('innerHTML'), false, relPath);
  }
});

test('Security headers, strict production CSP, own-origin CORS, and HTTPS enforcement', async () => {
  await withServer(
    {
      isDev: false,
      enforceHttps: true,
      callModel: async () => ({ base: 'ANSWER: 1', fineTuned: 'ANSWER: 1' }),
    },
    async (baseUrl) => {
      // Production CSP check on loopback request
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const csp = healthRes.headers.get('content-security-policy') ?? '';
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /script-src 'self'(?! 'unsafe-inline')/);
      assert.match(csp, /object-src 'none'/);
      assert.match(csp, /frame-ancestors 'self' https:\/\/aistudio\.google\.com/);
      assert.equal(csp.includes('*.run.app'), false);
      assert.equal(healthRes.headers.get('x-powered-by'), null);

      // Cross-origin request is rejected with 403 and no ACAO header
      const badOriginRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      assert.equal(badOriginRes.status, 403);
      assert.equal(badOriginRes.headers.get('access-control-allow-origin'), null);

      // Own-origin request is allowed
      const ownOriginRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: baseUrl },
      });
      assert.equal(ownOriginRes.status, 200);
      assert.equal(ownOriginRes.headers.get('access-control-allow-origin'), baseUrl);

      // Plain HTTP request to non-local host in production returns 426
      const parsedBase = new URL(baseUrl);
      const httpProdStatus = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: parsedBase.hostname,
            port: Number(parsedBase.port),
            path: '/api/health',
            method: 'GET',
            headers: {
              Host: 'cluelens.example.com',
              'X-Forwarded-Proto': 'http',
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on('error', reject);
        req.end();
      });
      assert.equal(httpProdStatus, 426);
    },
  );
});

test('Results endpoint handles empty, valid, and malformed results.json safely', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cluelens-results-'));
  const resultsPath = path.join(tmpDir, 'results.json');

  try {
    // Empty rows -> status empty
    await fs.writeFile(resultsPath, JSON.stringify({ rows: [] }), 'utf-8');
    await withServer({ isDev: true, enforceHttps: false, resultsFilePath: resultsPath }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/results`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as { status: string; rows: unknown[] };
      assert.equal(body.status, 'empty');
      assert.equal(body.rows.length, 0);
    });

    // Valid rows -> status measured
    await fs.writeFile(
      resultsPath,
      JSON.stringify({
        rows: [{ model: 'Qwen3-1.7B', metric: 'Accuracy', value: '50%' }],
      }),
      'utf-8',
    );
    await withServer({ isDev: true, enforceHttps: false, resultsFilePath: resultsPath }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/results`);
      const body = (await res.json()) as { status: string; rows: Array<{ model: string }> };
      assert.equal(body.status, 'measured');
      assert.equal(body.rows[0].model, 'Qwen3-1.7B');
    });

    // Invalid schema -> status invalid
    await fs.writeFile(resultsPath, JSON.stringify({ rows: [{ bad: true }] }), 'utf-8');
    await withServer({ isDev: true, enforceHttps: false, resultsFilePath: resultsPath }, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/results`);
      const body = (await res.json()) as { status: string; rows: unknown[] };
      assert.equal(body.status, 'invalid');
      assert.equal(body.rows.length, 0);
    });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Clue splitter locks question and answer-format sentences and Gradio endpoint discovery works', () => {
  const ageClues = splitPuzzleIntoClues(EXAMPLE_PUZZLES[0].puzzle);
  assert.equal(ageClues.length, 4);
  assert.equal(ageClues[0].locked, false);
  assert.equal(ageClues[1].locked, false);
  assert.equal(ageClues[2].locked, true);
  assert.equal(ageClues[2].lockReason, 'question');
  assert.equal(ageClues[3].locked, true);
  assert.equal(ageClues[3].lockReason, 'answer-format');

  ageClues[0].enabled = false;
  const rebuilt = rebuildPuzzleFromClues(ageClues);
  assert.equal(
    rebuilt,
    'In 12 years, Alice will be twice as old as Ben. How old is Alice now? Give your answer in years.',
  );

  // Reasoning parser handles structured 6-heading output
  const parsed = parseReasoningOutput(
    'FACTS: A=3B\nGOAL: Find A\nMODEL: Linear\nSTEPS: B=12\nCHECK: 48=2*24\nANSWER: 36',
  );
  assert.equal(parsed.structured, true);
  assert.equal(parsed.extractedAnswer, '36');

  // Gradio view_api endpoint discovery selects /predict
  const discovered = discoverEndpointFromApiInfo({
    named_endpoints: {
      '/predict': {
        parameters: [{ label: 'Puzzle' } as never],
        returns: [{ label: 'Base' } as never, { label: 'Fine-tuned' } as never],
        type: { generator: false, cancel: false },
      },
    },
    unnamed_endpoints: {},
  });
  assert.equal(discovered, '/predict');
});

test('Security hardening: redirect allowlist, prototype pollution, non-JSON 415, Permissions-Policy, SSRF, and progressive lockout', async () => {
  let fakeNow = 5_000_000;
  const lockoutLimiter = new ModelRateLimiter({
    windowMs: 60_000,
    maxPerIp: 1,
    maxGlobal: 50,
    lockoutAfterViolations: 2,
    lockoutMs: 120_000,
    now: () => fakeNow,
  });

  await withServer(
    {
      isDev: false,
      enforceHttps: true,
      allowedHosts: ['app.cluelens.example'],
      rateLimiter: lockoutLimiter,
      callModel: async () => ({ base: 'ANSWER: 4', fineTuned: 'ANSWER: 4' }),
    },
    async (baseUrl) => {
      const parsedBase = new URL(baseUrl);

      // 1. Permissions-Policy header present
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.match(
        healthRes.headers.get('permissions-policy') ?? '',
        /camera=\(\), microphone=\(\), geolocation=\(\)/,
      );

      // 2. Host-header open redirect blocked for untrusted host (returns 426, never 301 to evil host)
      const untrustedHostRes = await new Promise<{ status: number; location?: string }>(
        (resolve, reject) => {
          const req = http.request(
            {
              hostname: parsedBase.hostname,
              port: Number(parsedBase.port),
              path: '/chat',
              method: 'GET',
              headers: {
                Host: 'evil.attacker.example',
                'X-Forwarded-Proto': 'http',
              },
            },
            (res) => {
              res.resume();
              resolve({
                status: res.statusCode ?? 0,
                location: res.headers.location,
              });
            },
          );
          req.on('error', reject);
          req.end();
        },
      );
      assert.equal(untrustedHostRes.status, 426);
      assert.equal(untrustedHostRes.location, undefined);

      // 3. Allowlisted host redirects cleanly to https and sanitizes double-slash path
      const allowedHostRes = await new Promise<{ status: number; location?: string }>(
        (resolve, reject) => {
          const req = http.request(
            {
              hostname: parsedBase.hostname,
              port: Number(parsedBase.port),
              path: '//evil.example/steal',
              method: 'GET',
              headers: {
                Host: 'app.cluelens.example',
                'X-Forwarded-Proto': 'http',
              },
            },
            (res) => {
              res.resume();
              resolve({
                status: res.statusCode ?? 0,
                location: res.headers.location,
              });
            },
          );
          req.on('error', reject);
          req.end();
        },
      );
      assert.equal(allowedHostRes.status, 301);
      assert.equal(allowedHostRes.location, 'https://app.cluelens.example/');

      // 4. Non-JSON / XML POST rejected with 415 Unsupported Media Type (blocks XXE & form CSRF)
      const xmlRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml' },
        body: '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><x>&xxe;</x>',
      });
      assert.equal(xmlRes.status, 415);

      // 5. Prototype pollution payload keys rejected with 400
      const protoRes = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"puzzle":"2+2","__proto__":{"polluted":true}}',
      });
      assert.equal(protoRes.status, 400);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);

      // 6. Progressive IP lockout triggers after repeated rate-limit violations
      const firstOk = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'What is 2 + 2?' }),
      });
      assert.equal(firstOk.status, 200);

      const violation1 = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'What is 2 + 2?' }),
      });
      assert.equal(violation1.status, 429);

      const violation2Lockout = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'What is 2 + 2?' }),
      });
      assert.equal(violation2Lockout.status, 429);
      const lockoutBody = (await violation2Lockout.json()) as { error: string };
      assert.match(lockoutBody.error, /locked out/i);
      assert.ok(Number(violation2Lockout.headers.get('retry-after')) >= 100);

      // Even after the 60s window expires, IP stays locked out until lockoutMs elapses
      fakeNow += 65_000;
      const stillLocked = await fetch(`${baseUrl}/api/solve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ puzzle: 'What is 2 + 2?' }),
      });
      assert.equal(stillLocked.status, 429);
    },
  );

  // 7. SSRF metadata & embedded credential blocking on MODEL_URL
  assert.equal(isBlockedModelHost('169.254.169.254'), true);
  assert.equal(isBlockedModelHost('metadata.google.internal'), true);
  assert.equal(isBlockedModelHost('fe80::1'), true);
  assert.equal(isBlockedModelHost('example.hf.space'), false);

  const prevGradioUrl = process.env.GRADIO_URL;
  const prevGradioUser = process.env.GRADIO_USER;
  const prevGradioPass = process.env.GRADIO_PASS;
  const prevUrl = process.env.MODEL_URL;
  const prevUser = process.env.APP_USER;
  const prevPass = process.env.APP_PASS;
  try {
    delete process.env.MODEL_URL;
    delete process.env.APP_USER;
    delete process.env.APP_PASS;

    process.env.GRADIO_URL = 'https://example-space.gradio.live/';
    process.env.GRADIO_USER = 'team';
    process.env.GRADIO_PASS = 'test-secret';
    const parsedGradio = readGradioConfigFromEnv();
    assert.deepEqual(parsedGradio, {
      modelUrl: 'https://example-space.gradio.live',
      appUser: 'team',
      appPass: 'test-secret',
    });

    process.env.GRADIO_URL = 'http://169.254.169.254/latest/meta-data/';
    assert.throws(() => readGradioConfigFromEnv(), /restricted metadata/i);

    process.env.GRADIO_URL = 'https://user:pass@example.hf.space';
    assert.throws(() => readGradioConfigFromEnv(), /must not embed credentials/i);
  } finally {
    if (prevGradioUrl === undefined) delete process.env.GRADIO_URL;
    else process.env.GRADIO_URL = prevGradioUrl;
    if (prevGradioUser === undefined) delete process.env.GRADIO_USER;
    else process.env.GRADIO_USER = prevGradioUser;
    if (prevGradioPass === undefined) delete process.env.GRADIO_PASS;
    else process.env.GRADIO_PASS = prevGradioPass;
    if (prevUrl === undefined) delete process.env.MODEL_URL;
    else process.env.MODEL_URL = prevUrl;
    if (prevUser === undefined) delete process.env.APP_USER;
    else process.env.APP_USER = prevUser;
    if (prevPass === undefined) delete process.env.APP_PASS;
    else process.env.APP_PASS = prevPass;
  }
});

test('Step 1 plain-text cleaning: strips HTML, inline styles, server banners, and non-English scripts while keeping math', () => {
  const htmlSample = [
    '<style>.box { color: red; }</style>',
    '<div style="padding:12px;color:#fff">',
    '<h3>Qwen3-1.7B (Fine-tuned)</h3>',
    '<p>Hello! ClueLens is optimized specifically for structured exam puzzles. Outside this domain accuracy may vary.</p>',
    '<p><strong>FACTS:</strong> A &lt; B and B &lt; C (中文测试)</p>',
    '<p><b>GOAL:</b> Find order with A < C</p>',
    '<p><span>MODEL:</span> Strict inequality A < B < C</p>',
    '<p>STEPS: Since A < B and B < C, we get A < C. 日本語</p>',
    '<p>CHECK: Verified with 1 < 2 < 3</p>',
    '<p>ANSWER: A < B < C</p>',
    '</div>',
  ].join('');

  const cleaned = toPlainText(htmlSample);
  assert.equal(cleaned.includes('<div'), false);
  assert.equal(cleaned.includes('padding:12px'), false);
  assert.equal(cleaned.includes('color: red'), false);
  assert.equal(cleaned.includes('optimized specifically'), false);
  assert.equal(cleaned.includes('Qwen3-1.7B'), false);
  assert.equal(cleaned.includes('中文'), false);
  assert.equal(cleaned.includes('日本語'), false);
  assert.ok(cleaned.includes('A < B'));
  assert.ok(cleaned.includes('A < C'));

  const parsed = parseReasoningOutput(htmlSample);
  assert.equal(parsed.structured, true);
  assert.equal(parsed.sections.ANSWER, 'A < B < C');

  // Inline-only tags and plain-text math
  assert.equal(
    toPlainText('<span>Check:</span> x < y and y < z — Привет مرحبا'),
    'Check: x < y and y < z —',
  );
  assert.equal(toPlainText('Plain math: A < B and 2 < 5'), 'Plain math: A < B and 2 < 5');
});

test('Gradio URL helpers normalize HF Space web URLs while leaving direct endpoints intact', () => {
  assert.equal(
    resolveGradioConnectTarget('https://huggingface.co/spaces/team/cluelens_demo'),
    'team/cluelens_demo',
  );
  assert.equal(
    resolveGradioProbeBaseUrl('https://huggingface.co/spaces/team/cluelens_demo'),
    'https://team-cluelens-demo.hf.space',
  );
  assert.equal(
    resolveGradioConnectTarget('https://abc123.gradio.live'),
    'https://abc123.gradio.live',
  );
  assert.equal(
    resolveGradioConnectTarget('https://huggingface.co/spaces/bad..user/space'),
    'https://huggingface.co/spaces/bad..user/space',
  );
});

