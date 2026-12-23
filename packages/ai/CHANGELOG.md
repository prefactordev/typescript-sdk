# @prefactor/ai

## 2.1.0

### Minor Changes

- [#110](https://github.com/prefactordev/typescript-sdk/pull/110) [`f94303f`](https://github.com/prefactordev/typescript-sdk/commit/f94303f4490bd71fd12f94af27d63d0628f3f346) Thanks [@Siutan](https://github.com/Siutan)! - Load an agent's prompt and tool descriptions from its Prefactor prompt version.

  - `@prefactor/core`: `PrefactorClient.agentPrompt()` registers the run and resolves with the agent's stored prompt version. A new `httpConfig.executionMode` setting, `'remote'` (the default) or `'prompt_managed'`, is sent as the agent version's execution mode every time a run registers, including a registration caused by a span. With `'prompt_managed'`, Prefactor returns the current prompt version of the agent's deployment and records it on the run, so a new prompt version applies from the next run. The result's `systemPrompt` and `userMessage` are the stored values, or `null` when the prompt version doesn't have them. With `'remote'` there is no prompt version, every value is `null` and `tools(tools)` returns the tools unchanged. The SDK has no built-in fallback prompts. `agentPrompt()` rejects when it can't load the prompt: with `AgentPromptVersionMissingError` when a prompt_managed run's environment has no prompt version (Prefactor's `agent_prompt_version_missing` error code), and with `AgentPromptLoadError`, which has the underlying error as its `cause`, for any other failure, such as a network, auth or server error, or an unreadable prompt version. `AgentPromptVersionMissingError` extends `AgentPromptLoadError`. We recommend that the agent doesn't run when `agentPrompt()` rejects; to run it anyway, catch the error and use your own prompt. The run won't be recorded: the transport drops that run's start, spans, quality results and finish instead of registering again, so it doesn't go into its fatal state because of the failed `agentPrompt()`, and the next registration uses a new idempotency key. Once the transport has stopped after a fatal error from other telemetry, every later `agentPrompt()` rejects with that `PrefactorFatalError` as the `cause` until the process restarts. When `agentPrompt()` has already registered the run, start options passed afterwards, such as `agentName` or `purpose`, can't apply to that run. They apply from the next run's registration, and a warning is logged. When a run that `agentPrompt()` registered finishes before it starts, the SDK finishes it as cancelled, which is the only way Prefactor accepts for a run that never started. `finishCurrentRun()` now finishes the current agent instance for every integration after the provider's `resetForNextRun()` hook. That includes a run that called `agentPrompt()` but stopped before its first model call, a run whose `agentPrompt()` hadn't settled yet, and a run that a span registered after the previous finish. Finishing the same run twice, for example by `finishCurrentRun()` and then `shutdown()`, sends one finish, and asking to finish when there is no run sends nothing.
  - `@prefactor/ai`: `agentPrompt.tools(tools)` returns AI SDK tools with stored descriptions applied to each tool and its top-level parameters, matched by name. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Each tool keeps its own input schema validator, so Zod checks and defaults still apply. `PrefactorAISDK` now implements `resetForNextRun()`, so after `finishCurrentRun()` the next run starts a new agent instance with the prompt version `agentPrompt()` returned for it. A model call from an earlier run that fails after `finishCurrentRun()` no longer finishes the next run's instance.
  - `@prefactor/ai` now loads `ai` at runtime rather than only for types, which changes its requirements:
    - The `ai` peer range is now `^6.0.0 || ^7.0.0`. ai@4 has no `asSchema`, ai@5 returns the JSON schema as a promise that stored tool descriptions can't be applied to, and the middleware already needs ai@6 or later.
    - Node.js 22.12.0 or later is required. The CommonJS build `require`s `ai`, and ai@7 is ESM-only, which Node.js can only `require` from 22.12.0.
    - The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.

- [#107](https://github.com/prefactordev/typescript-sdk/pull/107) [`4c7b5f6`](https://github.com/prefactordev/typescript-sdk/commit/4c7b5f6bd5ec5b702e3b7efcb9766058e61cb84e) Thanks [@simonrussell](https://github.com/simonrussell)! - Support the latest framework releases and refresh dependencies.

  - `@prefactor/claude`: the traced query now forwards every control method to the underlying Claude Agent SDK query instead of a fixed list. Previously, methods added in newer SDK releases (for example `getContextUsage` and `readFile` in 0.2.141) were missing from the traced query and threw `TypeError` when called. The peer range now also accepts `@anthropic-ai/claude-agent-sdk` 0.3.x.
  - `@prefactor/ai`: the peer range now accepts AI SDK v7, and the middleware records the same spans on v6 and v7. Token usage on AI SDK v5 is now recorded correctly; v5 reports token counts as plain numbers, which were previously read as 0.
  - `@prefactor/cli`: rebuilt against zod 4.6.7, which fixes a memory-exhaustion advisory (GHSA-mrhx-c7xc-m3w5) in the zod version bundled into the CLI binary.

## 2.0.0

### Patch Changes

- [#61](https://github.com/prefactordev/typescript-sdk/pull/61) [`f768847`](https://github.com/prefactordev/typescript-sdk/commit/f768847fa1d1c79a239553cb7e8cf1111554da49) Thanks [@joshgillies](https://github.com/joshgillies)! - Replace `just` commands with `mise` in README development instructions and fix example file references to point to existing files (PRE-417).

- Updated dependencies [[`f768847`](https://github.com/prefactordev/typescript-sdk/commit/f768847fa1d1c79a239553cb7e8cf1111554da49), [`83a3c2f`](https://github.com/prefactordev/typescript-sdk/commit/83a3c2f36366be0021dba16d90799a9ec9e3b782)]:
  - @prefactor/core@1.0.0

## 1.0.1

### Patch Changes

- [#54](https://github.com/prefactordev/typescript-sdk/pull/54) [`f74b890`](https://github.com/prefactordev/typescript-sdk/commit/f74b890de563becb24f3f3e4c74acf43a1b045d8) Thanks [@Siutan](https://github.com/Siutan)! - Add package `repository` metadata so npm provenance validation succeeds on publish.

- Updated dependencies [[`f74b890`](https://github.com/prefactordev/typescript-sdk/commit/f74b890de563becb24f3f3e4c74acf43a1b045d8)]:
  - @prefactor/core@0.5.1

## 1.0.0

### Patch Changes

- Updated dependencies [[`0e9b675`](https://github.com/prefactordev/typescript-sdk/commit/0e9b67519e6a538d9cf09218e75e006387f917b8)]:
  - @prefactor/core@0.5.0
