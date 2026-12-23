---
"@prefactor/langchain": minor
---

Apply stored tool descriptions to LangChain tools.

- `agentPrompt.tools(tools)` now works with `PrefactorLangChain`. It returns copies of LangChain tools, such as those made with `tool()`, with stored descriptions applied to each tool and its top-level parameters, matched by name. Before, it threw once the agent had a prompt version. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Tools with a Zod object schema keep their Zod checks, defaults, refinements and transforms, including a Zod object inside `.refine()` (Zod 3), `.transform()`, `.optional()` or `.default()`, and `DynamicTool` gets the description of its `input` parameter. Tools with a JSON object schema get the descriptions on its properties. When stored parameter descriptions can't be applied to a tool, such as one whose schema is a union or a refined Zod 4 object on zod older than 4.1, the tool keeps its schema in code and a warning is logged. Entries that aren't LangChain tools, such as provider tool objects, are returned unchanged.
- `shutdown()` now also finishes a run that called `agentPrompt()` but made no model call, including one whose `agentPrompt()` hadn't settled yet. Before, Prefactor left that run pending. `PrefactorLangChain.resetForNextRun()` now only clears the middleware's started flag, because `finishCurrentRun()` in `@prefactor/core` finishes the run.
- The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.
