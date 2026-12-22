# @prefactor/ai

Vercel AI SDK middleware integration for Prefactor observability. Provides automatic tracing of LLM calls, tool executions, and agent workflows via middleware for `wrapLanguageModel`.

## Installation

```bash
npm install @prefactor/ai
# or
bun add @prefactor/ai
```

**Note:** This package requires `@prefactor/core` and `ai` as peer dependencies:

```bash
npm install @prefactor/core ai
# or
bun add @prefactor/core ai
```

## Quick Start

```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';
import { generateText, wrapLanguageModel } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';

const prefactor = init({
  provider: new PrefactorAISDK(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});

// Wrap your model with the middleware
const model = wrapLanguageModel({
  model: anthropic('claude-3-haiku-20240307'),
  middleware: prefactor.getMiddleware(),
});

// All operations are automatically traced!
const result = await generateText({
  model,
  prompt: 'What is 2+2?',
});

console.log(result.text);

await prefactor.shutdown();
```

## Exports

### Provider

```typescript
import {
  PrefactorAISDK,
  DEFAULT_AI_AGENT_SCHEMA,
} from '@prefactor/ai';
```

### Types

```typescript
import type {
  LanguageModelMiddleware,
  MiddlewareConfig,
} from '@prefactor/ai';
```

Core initialization and lifecycle utilities come from `@prefactor/core`:

```typescript
import {
  init,
  type PrefactorOptions,
} from '@prefactor/core';
```

## Configuration

### Environment Variables

The SDK can be configured using environment variables:

- `PREFACTOR_API_URL`: API endpoint for HTTP transport
- `PREFACTOR_API_TOKEN`: Authentication token for HTTP transport
- `PREFACTOR_AGENT_ID`: Optional agent instance identifier
- `PREFACTOR_SAMPLE_RATE`: Sampling rate 0.0-1.0 (default: `1.0`)
- `PREFACTOR_CAPTURE_INPUTS`: Capture span inputs (default: `true`)
- `PREFACTOR_CAPTURE_OUTPUTS`: Capture span outputs (default: `true`)
- `PREFACTOR_MAX_INPUT_LENGTH`: Max input string length (default: `10000`)
- `PREFACTOR_MAX_OUTPUT_LENGTH`: Max output string length (default: `10000`)
- `PREFACTOR_LOG_LEVEL`: `"debug"` | `"info"` | `"warn"` | `"error"` (default: `"info"`)

### Programmatic Configuration

```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';

const prefactor = init({
  provider: new PrefactorAISDK({
    middleware: { captureContent: false },
  }),
  httpConfig: {
    apiUrl: 'https://app.prefactorai.com',
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentId: 'my-agent',
    agentIdentifier: '1.0.0',
    agentName: 'My Agent',
    agentDescription: 'An AI agent',
  },
});
```

## What Gets Traced

The middleware automatically captures:

- **LLM Calls**: Model name, inputs, outputs, token usage
- **Tool Executions**: Tool name, inputs, outputs, duration
- **Agent Operations**: Full workflow with parent-child relationships
- **Errors**: Stack traces and error messages

## Manual Instrumentation

For operations not automatically traced, use `prefactor.withSpan(...)` from the core client.

```typescript
await prefactor.withSpan(
  {
    name: 'custom-operation',
    spanType: 'ai-sdk:tool',
    inputs: { data: 'example' },
  },
  async () => doWork()
);
```

## Complete Example with Tools

```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';
import { generateText, wrapLanguageModel, tool } from 'ai';
import { anthropic } from '@ai-sdk/anthropic';
import { z } from 'zod';

const calculatorTool = tool({
  description: 'Perform basic calculations',
  inputSchema: z.object({
    operation: z.enum(['+', '-', '*', '/']),
    a: z.number(),
    b: z.number(),
  }),
  execute: async ({ operation, a, b }) => {
    switch (operation) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return b !== 0 ? a / b : 'Error: Division by zero';
    }
  },
});

const prefactor = init({
  provider: new PrefactorAISDK(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});

const model = wrapLanguageModel({
  model: anthropic('claude-3-haiku-20240307'),
  middleware: prefactor.getMiddleware(),
});

const result = await generateText({
  model,
  prompt: 'Calculate 25 * 4',
  tools: {
    calculator: calculatorTool,
  },
});

console.log(result.text);
await prefactor.shutdown();
```

## Stored prompt versions

Prefactor can store an agent's system prompt, first user message and tool descriptions as prompt versions. To use them, set `executionMode: 'prompt_managed'` in `httpConfig`, then call `agentPrompt()` at the start of each run, before the first model call. It registers the run and resolves with the prompt version Prefactor gives it.

```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';
import { generateText, wrapLanguageModel } from 'ai';

const prefactor = init({
  provider: new PrefactorAISDK(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
    executionMode: 'prompt_managed',
  },
});

const prompt = await prefactor.agentPrompt();

const result = await generateText({
  model: wrapLanguageModel({ model: anthropic('claude-sonnet-4-5'), middleware: prefactor.getMiddleware() }),
  system: prompt.systemPrompt ?? mySystemPrompt,
  prompt: prompt.userMessage ?? myUserMessage,
  tools: prompt.tools(tools),
});

// Between runs in a long-running process, so the next run registers again
// and picks up a newer prompt version.
prefactor.finishCurrentRun();
```

- `executionMode` is sent as the agent version's execution mode every time a run registers. It defaults to `'remote'`, for an agent whose prompt is in its own code. With `'remote'`, Prefactor doesn't return a prompt version, so every value of the prompt is `null` and `prompt.tools(tools)` returns your tools unchanged.
- `systemPrompt` and `userMessage` are the stored values, or `null` when the prompt version doesn't have them.
- `prompt.tools(tools)` returns copies of your tools with the stored tool and top-level parameter descriptions applied, matched by name. Anything without a stored description keeps its description in code. Without a prompt version, it returns your tools unchanged.
- `finishCurrentRun()` also finishes a run that called `agentPrompt()` but stopped before its first model call. Prefactor records that run as cancelled, and the next `agentPrompt()` registers a new run.
- The SDK has no built-in fallback prompts. If `agentPrompt()` rejects, we recommend that you don't run the agent, because it doesn't have its current prompt. It rejects with `AgentPromptVersionMissingError` when the agent's environment has no prompt version, and with `AgentPromptLoadError` for any other failure, such as when Prefactor can't be reached. `AgentPromptVersionMissingError` extends `AgentPromptLoadError`, and both are exported from `@prefactor/core`.
- If the SDK has stopped sending telemetry after a fatal error, such as a rejected API token, every later `agentPrompt()` call rejects with `AgentPromptLoadError` until the process restarts. Its `cause` is the `PrefactorFatalError` that stopped the SDK, which is also passed to `failureHandling.onFatalError`.
- If you choose to run the agent anyway, catch the error and use your own prompt. The run won't be recorded: the SDK drops that run's spans, and nothing fails later because of it. After `finishCurrentRun()`, the next `agentPrompt()` registers a new run as usual.

```typescript
import { AgentPromptLoadError } from '@prefactor/core';

let systemPrompt = mySystemPrompt;
try {
  const prompt = await prefactor.agentPrompt();
  systemPrompt = prompt.systemPrompt ?? mySystemPrompt;
} catch (error) {
  if (!(error instanceof AgentPromptLoadError)) throw error;
  console.warn('Running with the prompt in code:', error.message);
}
```

## Graceful Shutdown

Always call `prefactor.shutdown()` before your application exits to ensure all pending spans are flushed:

```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';

const prefactor = init({
  provider: new PrefactorAISDK(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});

process.on('SIGTERM', async () => {
  await prefactor.shutdown();
  process.exit(0);
});
```

## Requirements

- Node.js >= 22.12.0
- AI SDK ^6.0.0 || ^7.0.0
- `@prefactor/core` ^1.4.0

## License

MIT
