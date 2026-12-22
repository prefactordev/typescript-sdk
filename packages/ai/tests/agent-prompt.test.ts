import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { AgentPromptVersionMissingError, getClient, init } from '@prefactor/core';
import { PrefactorAISDK } from '../src/provider.js';

type WrapGenerate = (options: {
  doGenerate: () => Promise<Record<string, unknown>>;
  model: Record<string, unknown>;
  params: Record<string, unknown>;
}) => Promise<Record<string, unknown>>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function promptVersion(versionNumber: number): Record<string, unknown> {
  return {
    id: `apv-${versionNumber}`,
    agent_id: 'agent-1',
    version_number: versionNumber,
    content_sha256: `hash-${versionNumber}`,
    content: { system_prompt: `Prompt ${versionNumber}.` },
  };
}

describe('agentPrompt with PrefactorAISDK', () => {
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await getClient()
      ?.shutdown()
      .catch(() => {});
  });

  test('starts a new instance with the newer prompt version after finishCurrentRun()', async () => {
    const paths: string[] = [];
    let registrations = 0;
    globalThis.fetch = (async (url) => {
      const path = String(url).replace('https://example.com', '');
      paths.push(path);
      if (path.endsWith('/agent_instance/register')) {
        registrations += 1;
        return json({
          status: 'success',
          details: { id: `instance-${registrations}` },
          agent_prompt_version: promptVersion(registrations),
        });
      }
      return json({ status: 'success', details: { id: 'span-1' } });
    }) as unknown as typeof fetch;

    const client = init({
      provider: new PrefactorAISDK(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });
    const wrapGenerate = (client.getMiddleware() as { wrapGenerate: WrapGenerate }).wrapGenerate;
    const callModel = () =>
      wrapGenerate({
        doGenerate: async () => ({ finishReason: 'stop', text: 'ok' }),
        model: { provider: 'test', modelId: 'test-model' },
        params: {},
      });

    const first = await client.agentPrompt();
    await callModel();
    client.finishCurrentRun();
    const second = await client.agentPrompt();
    await callModel();
    await client.shutdown();

    expect([
      first.systemPrompt,
      second.systemPrompt,
      paths.filter((path) =>
        /\/agent_instance\/(register|instance-\d+\/(start|finish))$/.test(path)
      ),
    ]).toEqual([
      'Prompt 1.',
      'Prompt 2.',
      [
        '/api/v1/agent_instance/register',
        '/api/v1/agent_instance/instance-1/start',
        '/api/v1/agent_instance/instance-1/finish',
        '/api/v1/agent_instance/register',
        '/api/v1/agent_instance/instance-2/start',
        '/api/v1/agent_instance/instance-2/finish',
      ],
    ]);
  });

  test('starts a new instance after finishCurrentRun() when the run made no model call', async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    let registrations = 0;
    globalThis.fetch = (async (url, init) => {
      const path = String(url).replace('https://example.com', '');
      calls.push({
        path,
        body: init?.body ? JSON.parse(String(init.body)) : {},
      });
      if (path.endsWith('/agent_instance/register')) {
        registrations += 1;
        return json({
          status: 'success',
          details: { id: `instance-${registrations}` },
          agent_prompt_version: promptVersion(registrations),
        });
      }
      return json({ status: 'success', details: { id: 'span-1' } });
    }) as unknown as typeof fetch;

    const client = init({
      provider: new PrefactorAISDK(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });

    const first = await client.agentPrompt();
    client.finishCurrentRun();
    const second = await client.agentPrompt();
    await client.shutdown();

    expect([
      first.systemPrompt,
      second.systemPrompt,
      calls
        .filter((call) =>
          /\/agent_instance\/(register|instance-\d+\/(start|finish))$/.test(call.path)
        )
        .map((call) => (call.path.endsWith('/finish') ? [call.path, call.body.status] : call.path)),
    ]).toEqual([
      'Prompt 1.',
      'Prompt 2.',
      [
        '/api/v1/agent_instance/register',
        ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
        '/api/v1/agent_instance/register',
        ['/api/v1/agent_instance/instance-2/finish', 'cancelled'],
      ],
    ]);
  });

  test('finishes a run whose agentPrompt() had not settled at finishCurrentRun()', async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    let registrations = 0;
    globalThis.fetch = (async (url, init) => {
      const path = String(url).replace('https://example.com', '');
      calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : {} });
      if (path.endsWith('/agent_instance/register')) {
        registrations += 1;
        return json({
          status: 'success',
          details: { id: `instance-${registrations}` },
          agent_prompt_version: promptVersion(registrations),
        });
      }
      return json({ status: 'success', details: { id: 'span-1' } });
    }) as unknown as typeof fetch;

    const client = init({
      provider: new PrefactorAISDK(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });

    const abandoned = client.agentPrompt();
    client.finishCurrentRun();
    await abandoned;
    const next = await client.agentPrompt();
    await client.shutdown();

    expect([
      next.systemPrompt,
      calls
        .filter((call) =>
          /\/agent_instance\/(register|instance-\d+\/(start|finish))$/.test(call.path)
        )
        .map((call) => (call.path.endsWith('/finish') ? [call.path, call.body.status] : call.path)),
    ]).toEqual([
      'Prompt 2.',
      [
        '/api/v1/agent_instance/register',
        ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
        '/api/v1/agent_instance/register',
        ['/api/v1/agent_instance/instance-2/finish', 'cancelled'],
      ],
    ]);
  });

  test("runs without recording the run when the app catches agentPrompt()'s error", async () => {
    const paths: string[] = [];
    let hasPromptVersion = false;
    globalThis.fetch = (async (url) => {
      const path = String(url).replace('https://example.com', '');
      paths.push(path);
      if (path.endsWith('/agent_instance/register')) {
        return hasPromptVersion
          ? json({
              status: 'success',
              details: { id: 'instance-2' },
              agent_prompt_version: promptVersion(2),
            })
          : json({ status: 'error', code: 'agent_prompt_version_missing', message: 'None.' }, 400);
      }
      return json({ status: 'success', details: { id: 'span-1' } });
    }) as unknown as typeof fetch;
    const fatalErrors: unknown[] = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const client = init({
        provider: new PrefactorAISDK(),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '1.0.0',
          executionMode: 'prompt_managed',
        },
        failureHandling: { onFatalError: (error) => fatalErrors.push(error) },
      });
      const wrapGenerate = (client.getMiddleware() as { wrapGenerate: WrapGenerate }).wrapGenerate;

      const failure = await client.agentPrompt().catch((error: unknown) => error);
      const output = await wrapGenerate({
        doGenerate: async () => ({ finishReason: 'stop', text: 'ran anyway' }),
        model: { provider: 'test', modelId: 'test-model' },
        params: {},
      });
      client.finishCurrentRun();
      hasPromptVersion = true;
      const next = await client.agentPrompt();
      await client.shutdown();

      expect([
        failure instanceof AgentPromptVersionMissingError,
        output.text,
        next.systemPrompt,
        fatalErrors,
        paths.filter((path) => path.includes('/agent_instance/') || path.includes('/agent_spans')),
      ]).toEqual([
        true,
        'ran anyway',
        'Prompt 2.',
        [],
        [
          '/api/v1/agent_instance/register',
          '/api/v1/agent_instance/register',
          '/api/v1/agent_instance/instance-2/finish',
        ],
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('finishes the instance once when a model call fails before finishCurrentRun()', async () => {
    const paths: string[] = [];
    globalThis.fetch = (async (url) => {
      const path = String(url).replace('https://example.com', '');
      paths.push(path);
      if (path.endsWith('/agent_instance/register')) {
        return json({
          status: 'success',
          details: { id: 'instance-1' },
          agent_prompt_version: promptVersion(1),
        });
      }
      return json({ status: 'success', details: { id: 'span-1' } });
    }) as unknown as typeof fetch;
    const warnings: string[] = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });

    try {
      const client = init({
        provider: new PrefactorAISDK(),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '1.0.0',
        },
      });
      const wrapGenerate = (client.getMiddleware() as { wrapGenerate: WrapGenerate }).wrapGenerate;

      await client.agentPrompt();
      await wrapGenerate({
        doGenerate: async () => {
          throw new Error('Model call failed.');
        },
        model: { provider: 'test', modelId: 'test-model' },
        params: {},
      }).catch(() => {});
      client.finishCurrentRun();
      await client.shutdown();
    } finally {
      warnSpy.mockRestore();
    }

    expect([
      paths.filter((path) => path.endsWith('/finish') && path.includes('/agent_instance/')),
      warnings.filter((warning) => warning.includes('Cannot finish agent instance')),
    ]).toEqual([['/api/v1/agent_instance/instance-1/finish'], []]);
  });
});
