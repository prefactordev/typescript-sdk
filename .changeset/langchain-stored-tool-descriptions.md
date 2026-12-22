---
"@prefactor/langchain": minor
---

Apply stored tool descriptions to LangChain tools.

- `agentPrompt.tools(tools)` now works with `PrefactorLangChain`. It returns copies of LangChain tools, such as those made with `tool()`, with stored descriptions applied to each tool and its top-level parameters, matched by name. Before, it threw once the agent had a prompt version. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Tools with a Zod object schema keep their Zod checks, defaults and refinements, and tools with a JSON object schema get the descriptions on its properties. It throws when a stored parameter description is for a tool with any other kind of schema.
- `shutdown()` now also finishes a run that called `agentPrompt()` but made no model call, including one whose `agentPrompt()` hadn't settled yet. Before, Prefactor left that run pending. `PrefactorLangChain.resetForNextRun()` now only clears the middleware's started flag, because `finishCurrentRun()` in `@prefactor/core` finishes the run.
- The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.
