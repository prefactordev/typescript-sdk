# @prefactor/core

## 1.4.0

### Minor Changes

- [#110](https://github.com/prefactordev/typescript-sdk/pull/110) [`f94303f`](https://github.com/prefactordev/typescript-sdk/commit/f94303f4490bd71fd12f94af27d63d0628f3f346) Thanks [@Siutan](https://github.com/Siutan)! - Load an agent's prompt and tool descriptions from its Prefactor prompt version.

  - `@prefactor/core`: `PrefactorClient.agentPrompt()` registers the run and resolves with the agent's stored prompt version. A new `httpConfig.executionMode` setting, `'remote'` (the default) or `'prompt_managed'`, is sent as the agent version's execution mode every time a run registers, including a registration caused by a span. With `'prompt_managed'`, Prefactor returns the current prompt version of the agent's deployment and records it on the run, so a new prompt version applies from the next run. The result's `systemPrompt` and `userMessage` are the stored values, or `null` when the prompt version doesn't have them. With `'remote'` there is no prompt version, every value is `null` and `tools(tools)` returns the tools unchanged. The SDK has no built-in fallback prompts. `agentPrompt()` rejects when it can't load the prompt: with `AgentPromptVersionMissingError` when a prompt_managed run's environment has no prompt version (Prefactor's `agent_prompt_version_missing` error code), and with `AgentPromptLoadError`, which has the underlying error as its `cause`, for any other failure, such as a network, auth or server error, or an unreadable prompt version. `AgentPromptVersionMissingError` extends `AgentPromptLoadError`. We recommend that the agent doesn't run when `agentPrompt()` rejects; to run it anyway, catch the error and use your own prompt. The run won't be recorded: the transport drops that run's start, spans, quality results and finish instead of registering again, so it doesn't go into its fatal state because of the failed `agentPrompt()`, and the next registration uses a new idempotency key. Once the transport has stopped after a fatal error from other telemetry, every later `agentPrompt()` rejects with that `PrefactorFatalError` as the `cause` until the process restarts. When `agentPrompt()` has already registered the run, start options passed afterwards, such as `agentName` or `purpose`, can't apply to that run. They apply from the next run's registration, and a warning is logged. When a run that `agentPrompt()` registered finishes before it starts, the SDK finishes it as cancelled, which is the only way Prefactor accepts for a run that never started. `finishCurrentRun()` now finishes the current agent instance for every integration after the provider's `resetForNextRun()` hook. That includes a run that called `agentPrompt()` but stopped before its first model call, a run whose `agentPrompt()` hadn't settled yet, and a run that a span registered after the previous finish. Finishing the same run twice, for example by `finishCurrentRun()` and then `shutdown()`, sends one finish, and asking to finish when there is no run sends nothing.
  - `@prefactor/ai`: `agentPrompt.tools(tools)` returns AI SDK tools with stored descriptions applied to each tool and its top-level parameters, matched by name. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Each tool keeps its own input schema validator, so Zod checks and defaults still apply. `PrefactorAISDK` now implements `resetForNextRun()`, so after `finishCurrentRun()` the next run starts a new agent instance with the prompt version `agentPrompt()` returned for it. A model call from an earlier run that fails after `finishCurrentRun()` no longer finishes the next run's instance.
  - `@prefactor/ai` now loads `ai` at runtime rather than only for types, which changes its requirements:
    - The `ai` peer range is now `^6.0.0 || ^7.0.0`. ai@4 has no `asSchema`, ai@5 returns the JSON schema as a promise that stored tool descriptions can't be applied to, and the middleware already needs ai@6 or later.
    - Node.js 22.12.0 or later is required. The CommonJS build `require`s `ai`, and ai@7 is ESM-only, which Node.js can only `require` from 22.12.0.
    - The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.

## 1.3.0

### Minor Changes

- [#99](https://github.com/prefactordev/typescript-sdk/pull/99) [`0777c39`](https://github.com/prefactordev/typescript-sdk/commit/0777c3943b3ba3006d4bd3d51881cc173c6673a1) Thanks [@joshgillies](https://github.com/joshgillies)! - Let agents built on pi's SDK add to what `@prefactor/pi` records. `prefactorExtension()` now takes extra span types, quality schemas and alert schemas, and per-tool span type details that keep each tool's `$agent:tool:<name>` type. Its `onSessionStart` option receives a recorder for the session, which opens custom spans in the session's span tree and records quality and raises alerts on the session's agent instance with the agent-deployment token. The agent version is identified by the `agentVersion` option, and the extension no longer sends a name or description for it, which Prefactor does not store.

  `@prefactor/core` gains `alert_schemas` on `AgentSchemaVersion` (the `AlertSchema` type) and `AgentInstanceClient.raiseAlert()`, so alerts can be declared and raised on an agent instance without calling the API directly.

## 1.2.0

### Minor Changes

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add agent instance terminate (`POST /api/v1/agent_instance/{id}/terminate`) to the core client and CLI.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add an ApiError union matching the OpenAPI error envelope so callers can type HTTP error bodies without changing retry or classification behavior.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Require spec-mandated fields on core span and instance HTTP response types (`details.id`, control `terminate`/`reason`, instance `status`/`termination_reason`). This is a TypeScript break for mock or partial constructors of those types.

  Bump is minor, not major: this is a compile-time type tightening with no runtime contract change, and it matches the other spec-alignment type changesets on this branch.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Align agent instance register and span create client types with the OpenAPI contract. Register now types optional `id`, `update_current_version`, and instance-level `external_identifier`; span create requires a string `agent_instance_id` and accepts `cancelled` status.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Stop sending `result_template` on span type schemas. The OpenAPI contract only has `template`.

### Patch Changes

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Return a distinct already-finished result from agent span finish on 409 invalid_action instead of an empty object cast as AgentSpanResponse.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Re-export AgentSpanControlSignal from the package entry so callers can name the control field on AgentSpanResponse.

## 1.1.0

### Minor Changes

- [#68](https://github.com/prefactordev/typescript-sdk/pull/68) [`3cc5275`](https://github.com/prefactordev/typescript-sdk/commit/3cc527593726818214bdb4fb4c80f592c18dc8cb) Thanks [@joshgillies](https://github.com/joshgillies)! - Report runtime environment at agent registration. The SDK now automatically populates the optional `runtime_environment` field of `agent_version` with `prefactor_sdk` (the core SDK `@prefactor/core@<version>` entry), `agent_sdk` (upstream adaptor packages from the SDK header chain), `runtime` (the JavaScript runtime and version, e.g. `node@22.12.0` or `bun@1.2.3`), and `os` (the host platform). No user configuration is required.

## 1.0.0

### Major Changes

- [#59](https://github.com/prefactordev/typescript-sdk/pull/59) [`83a3c2f`](https://github.com/prefactordev/typescript-sdk/commit/83a3c2f36366be0021dba16d90799a9ec9e3b782) Thanks [@joshgillies](https://github.com/joshgillies)! - Add named quality schema support. Replace the singular `quality_schema` / `quality_payload` API with named quality schemas and keyed payloads (PRE-445).

  - `QualitySchema` gains a required `name` field
  - `AgentSchemaVersion.quality_schema` → `quality_schemas: QualitySchema[]`
  - `AgentInstanceManager.updateInstance({ qualityPayload })` → `recordQuality({ name, payload })`
  - `AgentInstanceClient.update()` (PUT) → `recordQuality()` (POST to `/record_quality`)
  - `Transport.updateAgentInstance()` → `Transport.recordQuality()`
  - `AgentInstanceUpdatePayload` → `AgentInstanceRecordQualityPayload`
  - `AgentUpdateAction` → `AgentRecordQualityAction`
  - `PrefactorTransportOperation` `'agent_update'` → `'agent_record_quality'`

  A null payload removes the recorded value for that name. Unknown fields are dropped by the API, so a client left on the old single-payload shape writes nothing and gets no error.

### Patch Changes

- [#61](https://github.com/prefactordev/typescript-sdk/pull/61) [`f768847`](https://github.com/prefactordev/typescript-sdk/commit/f768847fa1d1c79a239553cb7e8cf1111554da49) Thanks [@joshgillies](https://github.com/joshgillies)! - Replace `just` commands with `mise` in README development instructions and fix example file references to point to existing files (PRE-417).

## 0.5.1

### Patch Changes

- [#54](https://github.com/prefactordev/typescript-sdk/pull/54) [`f74b890`](https://github.com/prefactordev/typescript-sdk/commit/f74b890de563becb24f3f3e4c74acf43a1b045d8) Thanks [@Siutan](https://github.com/Siutan)! - Add package `repository` metadata so npm provenance validation succeeds on publish.

## 0.5.0

### Minor Changes

- [#51](https://github.com/prefactordev/typescript-sdk/pull/51) [`0e9b675`](https://github.com/prefactordev/typescript-sdk/commit/0e9b67519e6a538d9cf09218e75e006387f917b8) Thanks [@joshgillies](https://github.com/joshgillies)! - Add instance purpose and quality schema support to the core SDK. Agent instance registration now accepts an optional `purpose` field (`'live' | 'smoke_test' | 'eval'`), forwarded to the API with no SDK-imposed default. Agent schema versions now support an optional `quality_schema` field mirroring span type schema shape. Agent instances can be updated with a `quality_payload` via the new `updateInstance()` method on `AgentInstanceManager` and `updateAgentInstance()` on the transport.
