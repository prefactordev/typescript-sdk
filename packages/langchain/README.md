# @prefactor/langchain

LangChain.js integration for Prefactor observability. Provides automatic tracing of LLM calls, tool executions, and agent workflows with minimal setup.

## Installation

```bash
npm install @prefactor/langchain
# or
bun add @prefactor/langchain
```

Note: This package requires `@prefactor/core` 1.4.0 or later as a peer dependency, which will be installed automatically.

## Peer Dependencies

This package requires LangChain.js v1.0.0 or later:

```bash
npm install langchain@^1.0.0
```

## Quick Start

```typescript
import { createAgent, tool } from 'langchain';
import { z } from 'zod';
import { init } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});

// Create agent with middleware
const agent = createAgent({
  model: 'claude-sonnet-4-5-20250929',
  tools: [],
  systemPrompt: 'You are a helpful assistant.',
  middleware: [prefactor.getMiddleware()],
});

// All operations are automatically traced
const result = await agent.invoke({
  messages: [{ role: 'user', content: 'Hello!' }],
});

await prefactor.shutdown();
```

## Exports

### Provider

```typescript
import {
  PrefactorLangChain,
  DEFAULT_LANGCHAIN_AGENT_SCHEMA,
  type JsonSchema,
  type ToolSchemaConfig,
} from '@prefactor/langchain';
```

### Types

```typescript
import type { AgentMiddleware } from '@prefactor/langchain';
```

Core initialization/lifecycle utilities come from `@prefactor/core`.

## Configuration

### Environment Variables

- `PREFACTOR_API_URL`: API endpoint for HTTP transport
- `PREFACTOR_API_TOKEN`: Authentication token
- `PREFACTOR_SAMPLE_RATE`: Sampling rate 0.0-1.0 (default: `1.0`)
- `PREFACTOR_CAPTURE_INPUTS`: Capture span inputs (default: `true`)
- `PREFACTOR_CAPTURE_OUTPUTS`: Capture span outputs (default: `true`)
- `PREFACTOR_MAX_INPUT_LENGTH`: Max input string length (default: `10000`)
- `PREFACTOR_MAX_OUTPUT_LENGTH`: Max output string length (default: `10000`)
- `PREFACTOR_LOG_LEVEL`: `"debug"` | `"info"` | `"warn"` | `"error"` (default: `"info")`

### Programmatic Configuration

```typescript
import { init } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: 'https://app.prefactorai.com',
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentId: 'my-agent',
    agentIdentifier: '1.0.0',
    agentName: 'My Agent',
    agentDescription: 'An agent description',
  },
});
```

## Tool Schemas

Use `toolSchemas` on `agentSchema` to register per-tool span schemas while continuing to emit the
default `langchain:*` spans.

```typescript
import { init } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: 'support-bot-v1',
    agentSchema: {
      external_identifier: 'support-bot-schema-v1',
      span_schemas: {},
      span_result_schemas: {},
      toolSchemas: {
        send_email: {
          spanType: 'send-email',
          inputSchema: {
            type: 'object',
            properties: {
              to: { type: 'string', format: 'email' },
              subject: { type: 'string' },
            },
            required: ['to', 'subject'],
          },
        },
      },
    },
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

For operations not automatically traced, use `prefactor.withSpan(...)` from core.

```typescript
await prefactor.withSpan(
  {
    name: 'custom-operation',
    spanType: 'langchain:tool',
    inputs: { data: 'example' },
  },
  async () => doWork()
);
```

## Stored prompt versions

Prefactor can store an agent's system prompt, first user message and tool descriptions as prompt versions. To use them, set `executionMode: 'prompt_managed'` in `httpConfig`, then call `agentPrompt()` at the start of each run, before the first model call. It registers the run and resolves with the prompt version Prefactor gives it. Create the agent after `agentPrompt()` resolves, so it gets that run's prompt and tools.

```typescript
import { init } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';
import { createAgent } from 'langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
    executionMode: 'prompt_managed',
  },
});

const prompt = await prefactor.agentPrompt();

const agent = createAgent({
  model: 'claude-sonnet-4-5-20250929',
  tools: prompt.tools(tools),
  systemPrompt: prompt.systemPrompt ?? mySystemPrompt,
  middleware: [prefactor.getMiddleware()],
});

const result = await agent.invoke({
  messages: [{ role: 'user', content: prompt.userMessage ?? myUserMessage }],
});

// Between runs in a long-running process, so the next run registers again
// and picks up a newer prompt version.
prefactor.finishCurrentRun();
```

- `executionMode` is sent as the agent version's execution mode every time a run registers. It defaults to `'remote'`, for an agent whose prompt is in its own code. With `'remote'`, Prefactor doesn't return a prompt version, so every value of the prompt is `null` and `prompt.tools(tools)` returns your tools unchanged.
- `systemPrompt` and `userMessage` are the stored values, or `null` when the prompt version doesn't have them.
- `prompt.tools(tools)` returns copies of your tools with the stored tool and top-level parameter descriptions applied, matched by name. Anything without a stored description keeps its description in code. Without a prompt version, it returns your tools unchanged. It works with tools whose schema is a Zod object or a JSON object schema, including a Zod object inside `.refine()` (Zod 3), `.transform()`, `.optional()` or `.default()`, and with `DynamicTool`. Each tool keeps its own validation, so Zod checks, defaults, refinements and transforms still apply. When it can't apply stored parameter descriptions to a tool, such as one whose schema is a union, the tool keeps its schema in code, still gets its stored description, and a warning is logged. A refined Zod 4 object needs zod 4.1 or later. Entries that aren't LangChain tools, such as provider tool objects, are returned unchanged.
- `finishCurrentRun()` and `shutdown()` also finish a run that called `agentPrompt()` but stopped before its first model call. Prefactor records that run as cancelled, and the next `agentPrompt()` registers a new run.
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
import { PrefactorLangChain } from '@prefactor/langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
  },
});

process.on('SIGTERM', async () => {
  await prefactor.shutdown();
  process.exit(0);
});
```

## Requirements

- Node.js >= 22.0.0
- LangChain.js >= 1.0.0

## License

MIT
