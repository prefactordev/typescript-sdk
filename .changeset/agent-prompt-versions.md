---
"@prefactor/core": minor
"@prefactor/ai": minor
---

Load an agent's prompt and tool descriptions from its Prefactor prompt version.

- `@prefactor/core`: `PrefactorClient.agentPrompt()` registers the run and resolves with the agent's stored prompt version. For a prompt_managed agent, Prefactor returns the current prompt version of the agent's deployment and records it on the run, so a new prompt version applies from the next run. The result's `systemPrompt` and `userMessage` are the stored values, or `null` when the prompt version doesn't have them; for an agent that isn't prompt_managed there is no prompt version and both are `null`. The SDK has no built-in fallback prompts. `agentPrompt()` rejects when it can't load the prompt: with `AgentPromptVersionMissingError` when a prompt_managed agent has no prompt version in its environment (Prefactor's `agent_prompt_version_missing` error code), and with `AgentPromptLoadError`, which has the underlying error as its `cause`, for any other failure, such as a network, auth or server error, or an unreadable prompt version. `AgentPromptVersionMissingError` extends `AgentPromptLoadError`. We recommend that the agent doesn't run when `agentPrompt()` rejects; to run it anyway, catch the error and use your own prompt. When `agentPrompt()` has already registered the run, start options passed afterwards, such as `agentName` or `purpose`, can't apply and a warning is logged.
- `@prefactor/ai`: `agentPrompt.tools(tools)` returns AI SDK tools with stored descriptions applied to each tool and its top-level parameters, matched by name. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Each tool keeps its own input schema validator, so Zod checks and defaults still apply. `PrefactorAISDK` now implements `resetForNextRun()`, so after `finishCurrentRun()` the next run starts a new agent instance with the prompt version `agentPrompt()` returned for it.
- `@prefactor/ai` now loads `ai` at runtime rather than only for types, which changes its requirements:
  - The `ai` peer range is now `^6.0.0 || ^7.0.0`. ai@4 has no `asSchema`, ai@5 returns the JSON schema as a promise that stored tool descriptions can't be applied to, and the middleware already needs ai@6 or later.
  - Node.js 22.12.0 or later is required. The CommonJS build `require`s `ai`, and ai@7 is ESM-only, which Node.js can only `require` from 22.12.0.
  - The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.
