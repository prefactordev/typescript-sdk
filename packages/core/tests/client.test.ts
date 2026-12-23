import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { AgentInstanceManager } from '../src/agent/instance-manager.js';
import { getClient, init, PrefactorClient, type PrefactorProvider } from '../src/client.js';
import type { Config } from '../src/config.js';
import type { CoreRuntime } from '../src/create-core.js';
import type { PrefactorFatalError } from '../src/errors.js';
import {
  AgentPromptLoadError,
  AgentPromptVersionMissingError,
} from '../src/prompt/agent-prompt.js';
import type { Tracer } from '../src/tracing/tracer.js';
import { HttpClientError } from '../src/transport/http/http-client.js';

class TestProvider implements PrefactorProvider {
  constructor(
    private readonly middleware: unknown,
    private readonly onShutdown?: () => void,
    private readonly sdkHeaderEntry?: string
  ) {}

  createMiddleware(_tracer: Tracer, _agentManager: AgentInstanceManager, _config: Config): unknown {
    return this.middleware;
  }

  getSdkHeaderEntry(): string | undefined {
    return this.sdkHeaderEntry;
  }

  shutdown(): void {
    this.onShutdown?.();
  }
}

class AlternateProvider implements PrefactorProvider {
  createMiddleware(_tracer: Tracer, _agentManager: AgentInstanceManager, _config: Config): unknown {
    return { name: 'alternate' };
  }
}

describe('core client init', () => {
  afterEach(async () => {
    await getClient()
      ?.shutdown()
      .catch(() => {});
  });

  test('returns existing client for equivalent provider/config', () => {
    const first = init({
      provider: new TestProvider({ name: 'first' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
    });

    const second = init({
      provider: new TestProvider({ name: 'second' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
    });

    expect(second).toBe(first);
    expect(second.getMiddleware()).toEqual({ name: 'first' });
  });

  test('throws when re-initialized with different provider type', () => {
    init({
      provider: new TestProvider({ name: 'first' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
      },
    });

    expect(() =>
      init({
        provider: new AlternateProvider(),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
        },
      })
    ).toThrow(/already initialized/i);
  });

  test('throws when re-initialized with different config', () => {
    init({
      provider: new TestProvider({ name: 'first' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
    });

    expect(() =>
      init({
        provider: new TestProvider({ name: 'first' }),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '2.0.0',
        },
      })
    ).toThrow(/already initialized/i);
  });

  test('throws when re-initialized with different sdk header entries', () => {
    init({
      provider: new TestProvider({ name: 'first' }, undefined, '@prefactor/ai@0.3.1'),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
    });

    expect(() =>
      init({
        provider: new TestProvider({ name: 'second' }, undefined, '@prefactor/langchain@0.3.1'),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '1.0.0',
        },
      })
    ).toThrow(/already initialized/i);
  });

  test('returns existing client when equivalent init recreates onFatalError callback', () => {
    const first = init({
      provider: new TestProvider({ name: 'first' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
      failureHandling: {
        onFatalError: () => {},
      },
    });

    const second = init({
      provider: new TestProvider({ name: 'second' }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
      },
      failureHandling: {
        onFatalError: () => {},
      },
    });

    expect(second).toBe(first);
    expect(second.getMiddleware()).toEqual({ name: 'first' });
  });

  test('keeps the first onFatalError callback for equivalent re-initialization', async () => {
    const originalFetch = globalThis.fetch;
    const firstCallback = { onFatalError: (_error: unknown) => {} };
    const secondCallback = { onFatalError: (_error: unknown) => {} };
    const firstSpy = spyOn(firstCallback, 'onFatalError');
    const secondSpy = spyOn(secondCallback, 'onFatalError');

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'bad token' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;

    try {
      const first = init({
        provider: new TestProvider({ name: 'first' }),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '1.0.0',
        },
        failureHandling: {
          onFatalError: (error) => {
            firstCallback.onFatalError(error);
          },
        },
      });

      const second = init({
        provider: new TestProvider({ name: 'second' }),
        httpConfig: {
          apiUrl: 'https://example.com',
          apiToken: 'token',
          agentIdentifier: '1.0.0',
        },
        failureHandling: {
          onFatalError: (error) => {
            secondCallback.onFatalError(error);
          },
        },
      });

      expect(second).toBe(first);

      first.getTracer().startAgentInstance();
      await new Promise((resolve) => setTimeout(resolve, 25));

      expect(firstSpy).toHaveBeenCalledTimes(1);
      expect(secondSpy).toHaveBeenCalledTimes(0);
    } finally {
      globalThis.fetch = originalFetch;
      firstSpy.mockRestore();
      secondSpy.mockRestore();
    }
  });

  test('invokes provider shutdown when client shuts down', async () => {
    const tracker = {
      onShutdown: () => {},
    };
    const shutdownSpy = spyOn(tracker, 'onShutdown');

    const client = init({
      provider: new TestProvider({ name: 'first' }, () => tracker.onShutdown()),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
      },
    });

    await client.shutdown();

    expect(shutdownSpy).toHaveBeenCalledTimes(1);
    shutdownSpy.mockRestore();
  });
});

describe('PrefactorClient shutdown', () => {
  test('runs core shutdown when provider shutdown throws', async () => {
    const calls: string[] = [];
    const client = new PrefactorClient(
      {
        shutdown: async () => {
          calls.push('core-shutdown');
        },
      } as unknown as CoreRuntime,
      {},
      {
        createMiddleware: () => ({}),
        shutdown: () => {
          calls.push('provider-shutdown');
          throw new Error('provider shutdown failed');
        },
      }
    );

    await expect(client.shutdown()).rejects.toThrow('provider shutdown failed');
    expect(calls).toEqual(['provider-shutdown', 'core-shutdown']);
  });
});

describe('PrefactorClient finishCurrentRun', () => {
  function createFinishCurrentRunClient(
    calls: string[],
    provider: PrefactorProvider
  ): PrefactorClient {
    return new PrefactorClient(
      {
        terminationMonitor: {
          reset: () => calls.push('monitor-reset'),
        },
        agentManager: {
          getAgentInstanceId: () => {
            calls.push('get-instance-id');
            return 'instance-123';
          },
          finishInstance: () => calls.push('finish-instance'),
        },
      } as unknown as CoreRuntime,
      {},
      provider
    );
  }

  test('calls provider reset hook and resets termination monitor', () => {
    const calls: string[] = [];
    const client = createFinishCurrentRunClient(calls, {
      createMiddleware: () => ({}),
      resetForNextRun: () => calls.push('provider-reset'),
    });

    client.finishCurrentRun();

    expect(calls).toEqual(['provider-reset', 'finish-instance', 'monitor-reset']);
  });

  test('finishes the instance and resets termination monitor when provider has no reset hook', () => {
    const calls: string[] = [];
    const client = createFinishCurrentRunClient(calls, {
      createMiddleware: () => ({}),
    });

    client.finishCurrentRun();

    expect(calls).toEqual(['finish-instance', 'monitor-reset']);
  });

  test('resets termination monitor when provider reset hook throws', () => {
    const calls: string[] = [];
    const client = createFinishCurrentRunClient(calls, {
      createMiddleware: () => ({}),
      resetForNextRun: () => {
        calls.push('provider-reset');
        throw new Error('reset failed');
      },
    });

    expect(() => client.finishCurrentRun()).toThrow('reset failed');
    expect(calls).toEqual(['provider-reset', 'monitor-reset']);
  });
});

describe('PrefactorClient.agentPrompt', () => {
  const originalFetch = globalThis.fetch;

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await getClient()
      ?.shutdown()
      .catch(() => {});
  });

  function initPromptClient(name: string): PrefactorClient {
    return init({
      provider: new TestProvider({ name }),
      httpConfig: {
        apiUrl: 'https://example.com',
        apiToken: 'token',
        agentIdentifier: '1.0.0',
        maxRetries: 0,
      },
    });
  }

  function respondToRegister(body: unknown, status = 200): void {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;
  }

  test('returns the stored prompt version as it is', async () => {
    respondToRegister({
      status: 'success',
      details: { id: 'instance-1' },
      agent_prompt_version: {
        id: 'apv-1',
        agent_id: 'agent-1',
        version_number: 2,
        content_sha256: 'hash',
        content: { system_prompt: 'Stored system prompt.', user_message: null },
      },
    });

    const prompt = await initPromptClient('prompt').agentPrompt();

    expect([
      prompt.promptVersionId,
      prompt.versionNumber,
      prompt.systemPrompt,
      prompt.userMessage,
    ]).toEqual(['apv-1', 2, 'Stored system prompt.', null]);
  });

  test('returns no prompt version for an agent that is not prompt_managed', async () => {
    respondToRegister({
      status: 'success',
      details: { id: 'instance-1' },
      agent_prompt_version: null,
    });

    const prompt = await initPromptClient('prompt-unmanaged').agentPrompt();
    const tools = { lookup: { description: 'Code description.' } };

    expect([prompt.promptVersionId, prompt.systemPrompt, prompt.userMessage]).toEqual([
      null,
      null,
      null,
    ]);
    expect(prompt.tools(tools)).toBe(tools);
  });

  test('rejects with AgentPromptVersionMissingError when the environment has no prompt version', async () => {
    respondToRegister(
      { status: 'error', code: 'agent_prompt_version_missing', message: 'No prompt version.' },
      400
    );

    const result = await initPromptClient('prompt-missing')
      .agentPrompt()
      .catch((error: unknown) => error);

    expect([result instanceof AgentPromptVersionMissingError, (result as Error).message]).toEqual([
      true,
      'Prefactor did not register the run: No prompt version.',
    ]);
  });

  test('rejects when Prefactor returns an unreadable prompt version', async () => {
    respondToRegister({
      status: 'success',
      details: { id: 'instance-1' },
      agent_prompt_version: { id: 'apv-1', content: 'not an object' },
    });

    const result = await initPromptClient('prompt-malformed')
      .agentPrompt()
      .catch((error: unknown) => error);

    expect([
      result instanceof AgentPromptLoadError,
      result instanceof AgentPromptVersionMissingError,
      ((result as Error).cause as Error).message,
    ]).toEqual([
      true,
      false,
      'Prefactor agent registration response had an unreadable agent_prompt_version.',
    ]);
  });

  test('rejects when Prefactor returns another error', async () => {
    respondToRegister({ status: 'error', code: 'unexpected', message: 'boom' }, 400);

    const result = await initPromptClient('prompt-error')
      .agentPrompt()
      .catch((error: unknown) => error);

    expect([result instanceof AgentPromptLoadError, (result as Error).cause]).toEqual([
      true,
      expect.any(HttpClientError),
    ]);
  });

  test('rejects when Prefactor cannot be reached', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    const result = await initPromptClient('prompt-offline')
      .agentPrompt()
      .catch((error: unknown) => error);

    expect([result instanceof AgentPromptLoadError, (result as Error).message]).toEqual([
      true,
      expect.stringContaining('Could not load the agent prompt from Prefactor'),
    ]);
  });

  test('keeps rejecting after the transport stops for a fatal error', async () => {
    let reportFatal: (error: PrefactorFatalError) => void = () => {};
    const fatalReported = new Promise<PrefactorFatalError>((resolve) => {
      reportFatal = resolve;
    });
    globalThis.fetch = (async (url) =>
      new Response(
        JSON.stringify(
          String(url).endsWith('/agent_spans')
            ? { status: 'error', code: 'unauthorized' }
            : { status: 'success', details: { id: 'instance-1' }, agent_prompt_version: null }
        ),
        {
          status: String(url).endsWith('/agent_spans') ? 401 : 200,
          headers: { 'Content-Type': 'application/json' },
        }
      )) as unknown as typeof fetch;
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {});

    try {
      const client = init({
        provider: new TestProvider({ name: 'prompt-fatal' }),
        httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
        failureHandling: { onFatalError: (error) => reportFatal(error) },
      });
      await client.agentPrompt();
      await client.withSpan({ name: 'step', spanType: 'custom:step', inputs: {} }, () => 'done');
      const fatalError = await fatalReported;
      respondToRegister({ status: 'success', details: { id: 'instance-2' } });

      const first = await client.agentPrompt().catch((error: unknown) => error);
      const second = await client.agentPrompt().catch((error: unknown) => error);

      expect(
        [first, second].map((error) => [
          error instanceof AgentPromptLoadError,
          (error as Error).cause,
        ])
      ).toEqual([
        [true, fatalError],
        [true, fatalError],
      ]);
    } finally {
      errorSpy.mockRestore();
    }
  });

  test('applies tool descriptions with the provider as `this`', async () => {
    respondToRegister({
      status: 'success',
      details: { id: 'instance-1' },
      agent_prompt_version: {
        id: 'apv-1',
        agent_id: 'agent-1',
        version_number: 1,
        content_sha256: 'hash',
        content: { tools: [{ name: 'lookup', description: 'Stored.', parameters: [] }] },
      },
    });

    class ToolProvider extends TestProvider {
      readonly label = 'tool-provider';

      applyToolDescriptions<TTools>(tools: TTools): TTools {
        return { tools, label: this.label } as TTools;
      }
    }

    const client = init({
      provider: new ToolProvider({ name: 'prompt-tools' }),
      httpConfig: { apiUrl: 'https://example.com', apiToken: 'token', agentIdentifier: '1.0.0' },
    });
    const prompt = await client.agentPrompt();

    expect(prompt.tools({})).toEqual({ tools: {}, label: 'tool-provider' });
  });
});
