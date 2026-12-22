import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
  AgentPrompt,
  type AgentPromptVersion,
  AgentPromptVersionMissingError,
  parseAgentPromptVersion,
} from '../../src/prompt/agent-prompt.js';
import { HttpClientError } from '../../src/transport/http/http-client.js';
import { HttpTransport } from '../../src/transport/http.js';

const PROMPT_VERSION_JSON = {
  type: 'agent_prompt_version',
  id: 'apv-1',
  account_id: 'acc-1',
  agent_id: 'agent-1',
  version_number: 3,
  content_sha256: 'hash',
  created_by_admin_user_id: null,
  created_by_api_token_id: 'token-1',
  inserted_at: '2026-12-01T00:00:00Z',
  content: {
    system_prompt: 'You are brief.',
    tools: [
      {
        name: 'lookup',
        description: 'Finds things.',
        parameters: [{ name: 'query', description: 'Search text' }, { name: 'limit' }],
      },
      { name: 'extra', parameters: [] },
    ],
  },
};

const PROMPT_VERSION: AgentPromptVersion = {
  id: 'apv-1',
  agent_id: 'agent-1',
  version_number: 3,
  content_sha256: 'hash',
  content: {
    system_prompt: 'You are brief.',
    tools: [
      {
        name: 'lookup',
        description: 'Finds things.',
        parameters: [{ name: 'query', description: 'Search text' }, { name: 'limit' }],
      },
      { name: 'extra', parameters: [] },
    ],
  },
};

const createConfig = () => ({
  apiUrl: 'https://example.com',
  apiToken: 'test-token',
  agentIdentifier: '1.0.0',
  requestTimeout: 1_000,
  maxRetries: 0,
  initialRetryDelay: 1,
  maxRetryDelay: 1,
  retryMultiplier: 1,
  retryOnStatusCodes: [],
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('parseAgentPromptVersion', () => {
  test('reads the prompt version from a register response', () => {
    expect(parseAgentPromptVersion(PROMPT_VERSION_JSON)).toEqual(PROMPT_VERSION);
  });

  test('returns null for an agent that is not prompt_managed', () => {
    expect(parseAgentPromptVersion(null)).toBeNull();
  });

  test('returns undefined for unreadable content', () => {
    expect(
      parseAgentPromptVersion({
        ...PROMPT_VERSION_JSON,
        content: { tools: [{ description: 'No name' }] },
      })
    ).toBeUndefined();
  });
});

describe('AgentPrompt', () => {
  test('takes the stored prompts and tool descriptions as they are', () => {
    const prompt = new AgentPrompt(PROMPT_VERSION, undefined);

    expect({
      promptVersionId: prompt.promptVersionId,
      versionNumber: prompt.versionNumber,
      systemPrompt: prompt.systemPrompt,
      userMessage: prompt.userMessage,
      toolDescriptions: prompt.toolDescriptions,
    }).toEqual({
      promptVersionId: 'apv-1',
      versionNumber: 3,
      systemPrompt: 'You are brief.',
      userMessage: null,
      toolDescriptions: {
        lookup: { description: 'Finds things.', parameters: { query: 'Search text' } },
        extra: { parameters: {} },
      },
    });
  });

  test('has no prompts and leaves tools unchanged without a prompt version', () => {
    const prompt = new AgentPrompt(null, undefined);
    const tools = { lookup: {} };

    expect([
      prompt.promptVersionId,
      prompt.systemPrompt,
      prompt.userMessage,
      prompt.toolDescriptions,
      prompt.tools(tools),
    ]).toEqual([null, null, null, {}, tools]);
  });

  test('keys tool descriptions by name without Object.prototype members', () => {
    const prompt = new AgentPrompt(
      {
        ...PROMPT_VERSION,
        content: {
          tools: [{ name: 'constructor', parameters: [{ name: '__proto__', description: 'P' }] }],
        },
      },
      undefined
    );

    expect([
      Object.keys(prompt.toolDescriptions),
      Object.keys(prompt.toolDescriptions.constructor?.parameters ?? {}),
      'toString' in prompt.toolDescriptions,
    ]).toEqual([['constructor'], ['__proto__'], false]);
  });

  test('refuses tools when the integration cannot apply them', () => {
    const prompt = new AgentPrompt(PROMPT_VERSION, undefined);

    expect(() => prompt.tools({})).toThrow(
      'This Prefactor integration does not support stored tool descriptions.'
    );
  });
});

describe('HttpTransport.registerAgentInstance', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('returns the prompt version and registers the run only once', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return String(url).endsWith('/agent_instance/register')
        ? json({
            status: 'success',
            details: { id: 'instance-1' },
            agent_prompt_version: PROMPT_VERSION_JSON,
          })
        : json({ status: 'success', details: { id: 'instance-1' } });
    }) as unknown as typeof fetch;

    const transport = new HttpTransport(createConfig());
    const promptVersion = await transport.registerAgentInstance();
    transport.startAgentInstance();
    await transport.close();

    expect([
      promptVersion,
      calls.map((call) => call.url.replace('https://example.com', '')),
    ]).toEqual([
      PROMPT_VERSION,
      ['/api/v1/agent_instance/register', '/api/v1/agent_instance/instance-1/start'],
    ]);
  });

  test('warns when start options differ from those the run registered with', async () => {
    globalThis.fetch = (async () =>
      json({
        status: 'success',
        details: { id: 'instance-1' },
        agent_prompt_version: null,
      })) as unknown as typeof fetch;
    const warnings: string[] = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });

    try {
      const transport = new HttpTransport(createConfig());
      await transport.registerAgentInstance();
      transport.startAgentInstance({
        agentIdentifier: '1.0.0',
        agentName: 'Other',
        purpose: 'eval',
      });
      await transport.close();
    } finally {
      warnSpy.mockRestore();
    }

    expect(warnings.filter((warning) => warning.includes('already registered'))).toEqual([
      '[prefactor:http-transport] Agent instance instance-1 was already registered, so these start options were ignored: agentName, purpose.',
    ]);
  });

  test('registers a new run after the previous run finishes', async () => {
    let registrations = 0;
    globalThis.fetch = (async (url) => {
      if (String(url).endsWith('/agent_instance/register')) {
        registrations += 1;
        return json({
          status: 'success',
          details: { id: `instance-${registrations}` },
          agent_prompt_version: registrations === 1 ? PROMPT_VERSION_JSON : null,
        });
      }
      return json({ status: 'success', details: { id: 'instance' } });
    }) as unknown as typeof fetch;

    const transport = new HttpTransport(createConfig());
    await transport.registerAgentInstance();
    transport.startAgentInstance();
    transport.finishAgentInstance();
    const second = await transport.registerAgentInstance();
    await transport.close();

    expect([registrations, second]).toEqual([2, null]);
  });

  test('cancels a registered run that finishes before it starts', async () => {
    const calls: Array<{ path: string; body: Record<string, unknown> }> = [];
    let registrations = 0;
    globalThis.fetch = (async (url, init) => {
      const path = String(url).replace('https://example.com', '');
      calls.push({ path, body: JSON.parse(String(init?.body)) });
      if (path.endsWith('/agent_instance/register')) {
        registrations += 1;
        return json({
          status: 'success',
          details: { id: `instance-${registrations}` },
          agent_prompt_version: null,
        });
      }
      return json({ status: 'success', details: { id: 'instance' } });
    }) as unknown as typeof fetch;

    const transport = new HttpTransport(createConfig());
    await transport.registerAgentInstance();
    transport.finishAgentInstance();
    await transport.registerAgentInstance();
    transport.startAgentInstance();
    transport.finishAgentInstance();
    await transport.close();

    expect(
      calls
        .filter((call) => call.path.endsWith('/finish'))
        .map((call) => [call.path, call.body.status])
    ).toEqual([
      ['/api/v1/agent_instance/instance-1/finish', 'cancelled'],
      ['/api/v1/agent_instance/instance-2/finish', undefined],
    ]);
  });

  test('rejects with a clear error when a prompt_managed agent has no prompt version', async () => {
    const message =
      'The agent is prompt_managed but has no prompt version in this environment. ' +
      'Set one with agent_prompt_versions/create or agent_deployments/set_prompt_version.';
    globalThis.fetch = (async () =>
      json(
        { status: 'error', code: 'agent_prompt_version_missing', message },
        400
      )) as unknown as typeof fetch;

    const transport = new HttpTransport(createConfig());
    const result = await transport.registerAgentInstance().catch((error: unknown) => error);
    await transport.close();

    expect([result instanceof AgentPromptVersionMissingError, (result as Error).message]).toEqual([
      true,
      `Prefactor did not register the run: ${message}`,
    ]);
  });

  test('leaves other invalid_value errors as API errors, whatever their message', async () => {
    const message =
      'The agent is prompt_managed but has no prompt version in this environment. ' +
      'Set one with agent_prompt_versions/create or agent_deployments/set_prompt_version.';
    globalThis.fetch = (async () =>
      json({ status: 'error', code: 'invalid_value', message }, 400)) as unknown as typeof fetch;

    const transport = new HttpTransport(createConfig());
    const result = await transport.registerAgentInstance().catch((error: unknown) => error);
    await transport.close();

    expect([
      result instanceof AgentPromptVersionMissingError,
      result instanceof HttpClientError,
      (result as HttpClientError).status,
    ]).toEqual([false, true, 400]);
  });
});
