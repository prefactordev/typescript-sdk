import { afterEach, describe, expect, test } from 'bun:test';
import { getClient, init } from '@prefactor/core';
import { tool } from 'langchain';
import { z } from 'zod';
import { PrefactorLangChain } from '../src/provider.js';

type Middleware = {
  // biome-ignore lint/suspicious/noExplicitAny: LangChain middleware hook typing is dynamic
  beforeAgent?: (state: any) => Promise<void>;
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function promptVersion(versionNumber: number): Record<string, unknown> {
  return {
    id: `apv-${versionNumber}`,
    agent_id: 'agent-1',
    version_number: versionNumber,
    content_sha256: `hash-${versionNumber}`,
    content: {
      system_prompt: `Prompt ${versionNumber}.`,
      tools: [
        {
          name: 'calculator',
          description: `Stored ${versionNumber}.`,
          parameters: [{ name: 'expression', description: `Expression ${versionNumber}` }],
        },
      ],
    },
  };
}

function recordFetch(): Array<{ path: string; body: Record<string, unknown> }> {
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
  return calls;
}

function lifecycle(calls: Array<{ path: string; body: Record<string, unknown> }>): unknown[] {
  return calls
    .filter((call) => /\/agent_instance\/(register|instance-\d+\/(start|finish))$/.test(call.path))
    .map((call) => (call.body.status ? [call.path, call.body.status] : call.path));
}

const calculator = tool(async ({ expression }) => expression, {
  name: 'calculator',
  description: 'Evaluates maths.',
  schema: z.object({ expression: z.string().describe('Maths to evaluate') }),
});

describe('agentPrompt with PrefactorLangChain', () => {
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await getClient()
      ?.shutdown()
      .catch(() => {});
  });

  test('applies stored tool descriptions and starts a new instance after finishCurrentRun()', async () => {
    const calls = recordFetch();
    const client = init({
      provider: new PrefactorLangChain(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });
    const middleware = client.getMiddleware() as Middleware;

    const first = await client.agentPrompt();
    const [firstTool] = first.tools([calculator]);
    await middleware.beforeAgent?.({});
    client.finishCurrentRun();
    const second = await client.agentPrompt();
    const [secondTool] = second.tools([calculator]);
    await middleware.beforeAgent?.({});
    await client.shutdown();

    expect([
      first.systemPrompt,
      firstTool?.description,
      second.systemPrompt,
      secondTool?.description,
      lifecycle(calls),
    ]).toEqual([
      'Prompt 1.',
      'Stored 1.',
      'Prompt 2.',
      'Stored 2.',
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

  test('starts a new instance after finishCurrentRun() when the run did not start', async () => {
    const calls = recordFetch();
    const client = init({
      provider: new PrefactorLangChain(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });

    const first = await client.agentPrompt();
    client.finishCurrentRun();
    const second = await client.agentPrompt();
    await client.shutdown();

    expect([first.systemPrompt, second.systemPrompt, lifecycle(calls)]).toEqual([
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

  test('finishes a run on shutdown() when the run only called agentPrompt()', async () => {
    const calls = recordFetch();
    const client = init({
      provider: new PrefactorLangChain(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });

    await client.agentPrompt();
    await client.shutdown();

    expect(lifecycle(calls)).toEqual([
      '/api/v1/agent_instance/register',
      ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
    ]);
  });

  test('finishes a run on shutdown() while agentPrompt() is still registering', async () => {
    const calls = recordFetch();
    const client = init({
      provider: new PrefactorLangChain(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });

    const prompt = client.agentPrompt();
    await client.shutdown();
    await prompt.catch(() => {});

    expect(lifecycle(calls)).toEqual([
      '/api/v1/agent_instance/register',
      ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
    ]);
  });
});
