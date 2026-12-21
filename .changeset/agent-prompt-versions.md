---
"@prefactor/core": minor
"@prefactor/ai": minor
---

Load an agent's prompt and tool descriptions from its Prefactor prompt version.

- `@prefactor/core`: `PrefactorClient.agentPrompt({ fallback: { systemPrompt, userMessage } })` registers the run and returns the prompts to run with. For a prompt_managed agent, Prefactor returns the current prompt version of the agent's deployment and records it on the run, so a new prompt version applies from the next run. Anything the prompt version doesn't have, and every prompt of an agent that isn't prompt_managed, comes from the fallback. When a prompt_managed agent has no prompt version in its environment, Prefactor returns the `agent_prompt_version_missing` error code and `agentPrompt()` rejects with `AgentPromptVersionMissingError`, which carries Prefactor's message. When Prefactor can't be reached, the fallback is used and a warning is logged.
- `@prefactor/ai`: `agentPrompt.tools(tools)` returns AI SDK tools with stored descriptions applied to each tool and its top-level parameters, matched by name. Anything without a stored description keeps the description in code. Each tool keeps its own input schema validator, so Zod checks and defaults still apply. `ai` is now loaded at runtime by the package rather than only for types.
