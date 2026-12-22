import { describe, expect, test } from 'bun:test';
import type { AgentInstanceManager, Config, Span, Tracer } from '@prefactor/core';
import { createPrefactorMiddleware } from '../src/middleware.js';
import { PrefactorAISDK } from '../src/provider.js';

function createSpan(spanId: string, spanType: string): Span {
  return {
    spanId,
    parentSpanId: null,
    traceId: `trace-${spanId}`,
    name: spanId,
    spanType,
    startTime: Date.now(),
    endTime: null,
    status: 'running',
    inputs: {},
    outputs: null,
    tokenUsage: null,
    error: null,
    metadata: {},
  };
}

describe('middleware timeout handling', () => {
  test('fails request without creating a root agent span when generate hangs', async () => {
    const ended: Array<{ span: Span; options?: unknown }> = [];
    const startedSpanTypes: string[] = [];
    const tracer: Tracer = {
      startSpan: (options) => {
        startedSpanTypes.push(options.spanType);
        return createSpan(`span-${options.spanType}-${Math.random()}`, options.spanType);
      },
      endSpan: (span, options) => {
        ended.push({ span, options });
      },
      close: async () => {},
      startAgentInstance: () => {},
      finishAgentInstance: () => {},
    } as unknown as Tracer;

    const lifecycle = { started: false, run: 0 };
    let finished = false;
    const agentManager = {
      ensureTokenValid: async () => {},
      startInstance: () => {
        lifecycle.started = true;
      },
      finishInstance: () => {
        finished = true;
      },
    } as unknown as AgentInstanceManager;

    const middleware = createPrefactorMiddleware(tracer, undefined, {
      agentManager,
      agentLifecycle: lifecycle,
      deadTimeoutMs: 10,
    });

    const run = middleware.wrapGenerate?.({
      doGenerate: async () => await new Promise(() => {}),
      params: {},
      model: { provider: 'test', modelId: 'hang' },
    });

    const result = await Promise.race([
      run?.then(
        () => 'resolved',
        () => 'rejected'
      ),
      new Promise<'timed-out'>((resolve) => setTimeout(() => resolve('timed-out'), 50)),
    ]);

    expect(result).toBe('rejected');
    expect(finished).toBe(true);
    expect(ended).toHaveLength(1);
    expect(startedSpanTypes).not.toContain('ai-sdk:agent');
    expect(startedSpanTypes).toContain('ai-sdk:llm');
  });

  test("does not finish the next run's instance when a call from the previous run fails", async () => {
    const tracer = {
      startSpan: (options: { spanType: string }) =>
        createSpan(`span-${Math.random()}`, options.spanType),
      endSpan: () => {},
    } as unknown as Tracer;
    const events: string[] = [];
    let instances = 0;
    let instanceId: string | null = null;
    const agentManager = {
      ensureTokenValid: async () => {},
      startInstance: () => {
        instances += 1;
        instanceId = `instance-${instances}`;
        events.push(`start ${instanceId}`);
      },
      finishInstance: () => {
        events.push(`finish ${instanceId}`);
        instanceId = null;
      },
      getAgentInstanceId: () => instanceId,
    } as unknown as AgentInstanceManager;

    const provider = new PrefactorAISDK();
    const middleware = provider.createMiddleware(tracer, agentManager, {} as Config);
    let rejectFirstCall: (error: Error) => void = () => {};
    const model = { provider: 'test', modelId: 'test-model' };

    const firstCall = middleware.wrapGenerate?.({
      doGenerate: () =>
        new Promise((_resolve, reject) => {
          rejectFirstCall = reject;
        }),
      params: {},
      model,
    } as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // What PrefactorClient.finishCurrentRun() does.
    provider.resetForNextRun();
    agentManager.finishInstance();
    await middleware.wrapGenerate?.({
      doGenerate: async () => ({ finishReason: 'stop', content: [] }),
      params: {},
      model,
    } as never);
    rejectFirstCall(new Error('Run 1 call failed.'));
    await firstCall?.catch(() => {});

    expect(events).toEqual(['start instance-1', 'finish instance-1', 'start instance-2']);
  });
});
