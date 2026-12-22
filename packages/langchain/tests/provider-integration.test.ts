import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { AgentInstanceManager, getClient, init } from '@prefactor/core';
import { createSdkHeaderFetchRecorder } from '../../core/tests/shared/sdk-header.js';
import { PrefactorLangChain } from '../src/provider.js';

describe('PrefactorLangChain provider integration', () => {
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await getClient()?.shutdown();
  });

  test('finishes the agent instance when core client shuts down', async () => {
    const { fetch } = createSdkHeaderFetchRecorder();
    globalThis.fetch = fetch;

    const startSpy = spyOn(AgentInstanceManager.prototype, 'startInstance').mockImplementation(
      () => {}
    );
    const finishSpy = spyOn(AgentInstanceManager.prototype, 'finishInstance').mockImplementation(
      () => {}
    );

    try {
      const prefactor = init({
        provider: new PrefactorLangChain(),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
        },
      });

      const middleware = prefactor.getMiddleware() as {
        // biome-ignore lint/suspicious/noExplicitAny: LangChain middleware hook typing is dynamic
        beforeAgent?: (state: any) => Promise<void>;
      };
      await middleware.beforeAgent?.({});

      await prefactor.shutdown();

      expect(startSpy).toHaveBeenCalledTimes(1);
      expect(finishSpy).toHaveBeenCalledTimes(1);
    } finally {
      startSpy.mockRestore();
      finishSpy.mockRestore();
    }
  });

  test('finishes a run that called agentPrompt() but made no model call', async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    let registrations = 0;
    globalThis.fetch = (async (url, init) => {
      const path = String(url).replace('https://example.com', '');
      calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : {} });
      const body = path.endsWith('/agent_instance/register')
        ? {
            status: 'success',
            details: { id: `instance-${++registrations}` },
            agent_prompt_version: null,
          }
        : { status: 'success', details: { id: 'span-1' } };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const prefactor = init({
      provider: new PrefactorLangChain(),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token' },
    });
    await prefactor.agentPrompt();
    prefactor.finishCurrentRun();
    await prefactor.agentPrompt();
    prefactor.finishCurrentRun();
    await prefactor.shutdown();

    expect(
      calls
        .filter((call) => /\/agent_instance\/(register|instance-\d+\/finish)$/.test(call.path))
        .map((call) => (call.path.endsWith('/finish') ? [call.path, call.body.status] : call.path))
    ).toEqual([
      '/api/v1/agent_instance/register',
      ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
      '/api/v1/agent_instance/register',
      ['/api/v1/agent_instance/instance-2/finish', 'cancelled'],
    ]);
  });
});
