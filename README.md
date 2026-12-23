# Prefactor SDK for TypeScript

Automatic observability for LangChain.js agents. Capture distributed traces of LLM calls, tool executions, and agent workflows with minimal integration effort.

## Links

- Docs: https://docs.prefactorai.com/sdks/typescript-sdk/
- DeepWiki: https://deepwiki.com/prefactordev/typescript-sdk
- GitHub: https://github.com/prefactordev/typescript-sdk

## Features

- Automatic tracing of LLM calls with token usage
- Tool execution tracking
- Agent workflow visualization
- Parent-child span relationships
- Error tracking and debugging
- Zero-overhead instrumentation
- TypeScript type safety
- HTTP transport with retry and queue controls

## Monorepo Structure

This repository is a Bun monorepo containing three packages:

| Package | Description |
|---------|-------------|
| [`@prefactor/core`](./packages/core/) | Framework-agnostic observability primitives |
| [`@prefactor/langchain`](./packages/langchain/) | LangChain.js integration |
| [`@prefactor/ai`](./packages/ai/) | Vercel AI SDK integration |

Install `@prefactor/core` along with the adapter package for your framework.

## Installation

### For LangChain.js users:

```bash
npm install @prefactor/core @prefactor/langchain
# or
bun add @prefactor/core @prefactor/langchain
```

### For Vercel AI SDK users:

```bash
npm install @prefactor/core @prefactor/ai
# or
bun add @prefactor/core @prefactor/ai
```

## Quick Start

### For LangChain.js users:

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

// Create your agent with middleware
const agent = createAgent({
  model: 'claude-sonnet-4-5-20250929',
  tools: [],
  systemPrompt: 'You are a helpful assistant.',
  middleware: [prefactor.getMiddleware()],
});
// All operations are automatically traced!
const result = await agent.invoke({
  messages: [{ role: 'user', content: 'What is 2+2?' }],
});

console.log(result.messages[result.messages.length - 1].content);

await prefactor.shutdown();
```

Refer to the [Langchain specific documentation](./packages/langchain/README.md) for more details.

### For Vercel AI SDK users:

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

Refer to the [Vercel AI SDK specific documentation](./packages/ai/README.md) for more details.

## Configuration

### Environment Variables

The SDK can be configured using environment variables:

- `PREFACTOR_API_URL`: API endpoint for HTTP transport
- `PREFACTOR_API_TOKEN`: Authentication token for HTTP transport
- `PREFACTOR_SAMPLE_RATE`: Sampling rate 0.0-1.0 (default: `1.0`)
- `PREFACTOR_CAPTURE_INPUTS`: Capture span inputs (default: `true`)
- `PREFACTOR_CAPTURE_OUTPUTS`: Capture span outputs (default: `true`)
- `PREFACTOR_MAX_INPUT_LENGTH`: Max input string length (default: `10000`)
- `PREFACTOR_MAX_OUTPUT_LENGTH`: Max output string length (default: `10000`)
- `PREFACTOR_LOG_LEVEL`: `"debug"` | `"info"` | `"warn"` | `"error"` (default: `"info"`)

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
  },
});

// Custom sampling
const prefactorWithSampling = init({
  provider: new PrefactorLangChain(),
  sampleRate: 0.1, // Sample 10% of traces
  maxInputLength: 5000,
  maxOutputLength: 5000,
  httpConfig: {
    apiUrl: 'https://app.prefactorai.com',
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});
```

## Transports

### HTTP Transport

The HTTP transport sends spans to a remote API endpoint with retry logic and queue-based processing.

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
    maxRetries: 3,
    requestTimeout: 30000,
  },
});
```

## API Reference

### `@prefactor/core`

#### `init(options: PrefactorOptions): PrefactorClient`

Initialize a process-wide Prefactor client and create provider middleware.

**Parameters:**
- `options.provider` - Provider implementation (for example `new PrefactorLangChain()`)
- `options.httpConfig` - HTTP transport configuration

**Returns:**
- `PrefactorClient` with `getMiddleware()`, `getTracer()`, `withSpan()`, and `shutdown()`

**Example:**
```typescript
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
```

### `@prefactor/ai`

#### `PrefactorAISDK`

Provider used with core `init` for Vercel AI SDK middleware.

**Parameters:**
- `options.middleware` - Optional middleware-specific config (e.g., `captureContent`)
- `options.agentSchema` - Optional custom agent schema

**Returns:**
- Provider instance consumed by `@prefactor/core` `init`

**Example:**
```typescript
import { init } from '@prefactor/core';
import { PrefactorAISDK } from '@prefactor/ai';

const prefactor = init({
  provider: new PrefactorAISDK({
    middleware: { captureContent: false },
  }),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
    agentIdentifier: '1.0.0',
  },
});
```

### `PrefactorClient.shutdown(): Promise<void>`

Flush pending spans and close connections. Call before application exit.

**Example:**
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

### `PrefactorClient.getTracer(): Tracer`

Get the global tracer instance for manual instrumentation.

**Returns:**
- `Tracer` - Tracer instance

**Example:**
```typescript
import { init, SpanType } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';

const prefactor = init({
  provider: new PrefactorLangChain(),
  httpConfig: {
    apiUrl: process.env.PREFACTOR_API_URL!,
    apiToken: process.env.PREFACTOR_API_TOKEN!,
  },
});

const tracer = prefactor.getTracer();
const span = tracer.startSpan({
  name: 'custom-operation',
  spanType: SpanType.TOOL,
  inputs: { data: 'example' },
});

try {
  // ... do work ...
  tracer.endSpan(span, { outputs: { result: 'done' } });
} catch (error) {
  tracer.endSpan(span, { error });
}
```

## Advanced Usage

### Stored prompt versions

Prefactor can store an agent's system prompt, first user message and tool descriptions as prompt versions. To use them, set `executionMode: 'prompt_managed'` in `httpConfig`, then call `PrefactorClient.agentPrompt()` at the start of each run, before the first model call. It registers the run and resolves with the prompt version Prefactor gives it.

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
- `prompt.tools(tools)` (supported by `@prefactor/ai`) returns copies of your tools with the stored tool and top-level parameter descriptions applied, matched by name. Anything without a stored description keeps its description in code. Without a prompt version, it returns your tools unchanged.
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

### Manual Instrumentation

For operations not automatically traced by the middleware:

```typescript
import { getTracer, SpanType } from '@prefactor/langchain';

const tracer = getTracer();

const span = tracer.startSpan({
  name: 'database-query',
  spanType: SpanType.TOOL,
  inputs: { query: 'SELECT * FROM users' },
  metadata: { database: 'postgres' },
  tags: ['database', 'query'],
});

try {
  const result = await db.query('SELECT * FROM users');
  tracer.endSpan(span, { outputs: { rowCount: result.rows.length } });
} catch (error) {
  tracer.endSpan(span, { error });
}
```

### Context Propagation

The SDK automatically propagates span context through async operations using Node.js AsyncLocalStorage. Child spans automatically inherit the trace ID and parent span ID from the current context.

```typescript
import { SpanContext } from '@prefactor/langchain';

// Get the current span (if any)
const currentSpan = SpanContext.getCurrent();

// Child spans automatically use the current span as parent
const child = tracer.startSpan({
  name: 'child-operation',
  spanType: SpanType.TOOL,
  inputs: {},
  parentSpanId: currentSpan?.spanId,
  traceId: currentSpan?.traceId,
});
```

## TypeScript Support

The SDK is written in TypeScript and provides full type definitions:

```typescript
import type {
  Config,
  HttpTransportConfig,
  Span,
  SpanType,
  SpanStatus,
  TokenUsage,
  ErrorInfo
} from '@prefactor/core';

const config: Config = {
  transportType: 'http',
  sampleRate: 1.0,
  captureInputs: true,
  captureOutputs: true,
  httpConfig: {
    apiUrl: 'https://app.prefactorai.com',
    apiToken: process.env.PREFACTOR_API_TOKEN!,
  },
};
```

## Examples

See the `examples/` directory for complete examples:

- [`examples/langchain/simple-agent.ts`](./examples/langchain/simple-agent.ts) - Full working example with LangChain
- [`examples/langchain/termination-demo.ts`](./examples/langchain/termination-demo.ts) - LangChain agent termination example
- [`examples/ai-sdk/simple-agent.ts`](./examples/ai-sdk/simple-agent.ts) - Vercel AI SDK example with tools
- [`examples/ai-sdk/custom-schema.ts`](./examples/ai-sdk/custom-schema.ts) - Vercel AI SDK example with a custom agent schema
- [`examples/livekit/simple-session.ts`](./examples/livekit/simple-session.ts) - LiveKit session example
- [`examples/claude-agent/simple-agent.ts`](./examples/claude-agent/simple-agent.ts) - Claude agent example

## Skills

This repo includes reusable skills for coding tools and AI agents.

### Install via skills CLI (recommended)

```bash
# Install skills from this repository
bunx skills add https://github.com/prefactordev/typescript-sdk/
```

### LLM instructions (Copy/Paste)

Use this when a tool does not support direct skills installation yet:

```text
Clone the skills repo to a temporary folder, copy the skill folders, then delete the clone.

1) git clone https://github.com/prefactordev/typescript-sdk /tmp/prefactor-skills
2) Copy the folders into your coding tool's local skills directory:
   - /tmp/prefactor-skills/skills
3) Delete the temporary clone:
   rm -rf /tmp/prefactor-skills
```

## Architecture

The SDK consists of five main layers:

1. **Tracing Layer**: Span data models, Tracer for lifecycle management, Context propagation
2. **Transport Layer**: HTTP backend with resilient queueing for span emission
3. **Instrumentation Layer**: LangChain.js and Vercel AI SDK middleware integrations
4. **Configuration**: Environment variable support, validation with Zod
5. **Utilities**: Logging, serialization helpers

## Requirements

- Node.js >= 22.0.0
- TypeScript >= 5.0.0 (for TypeScript projects)
- Bun >= 1.0.0 (optional, for development)
- LangChain.js >= 1.0.0 (peer dependency for `@prefactor/langchain`)
- AI SDK ^6.0.0 || ^7.0.0 (peer dependency for `@prefactor/ai`, which needs Node.js >= 22.12.0)

## Development

This project uses Bun with mise for toolchain management.

```bash
# Install toolchain
mise install

# Install dependencies (monorepo-wide)
mise run install
```

```bash
# Build all packages
mise run build

# Run tests
mise run test

# Type check
mise run typecheck

# Lint
mise run lint

# Format
mise run format

# Run all checks (typecheck + lint + test)
mise run check

# Clean build artifacts
mise run clean
```

Day-to-day verification commands:

- `bin/preflight` runs the static checks: changeset status, generated version check, lint, typecheck, and build.
- `bin/qc` runs preflight and then the test suite (`bun test`); pass test paths or bun test options to narrow the run.

### Per-Package Commands

```bash
# Build a specific package
bun --filter @prefactor/core build

# Run tests for a specific package
bun test packages/core/tests/
```

## License

MIT

## Support

- Documentation: [https://app.prefactorai.com](https://app.prefactorai.com)
- Issues: [GitHub Issues](https://github.com/prefactordev/typescript-sdk/issues)
- Email: support@prefactor.ai
