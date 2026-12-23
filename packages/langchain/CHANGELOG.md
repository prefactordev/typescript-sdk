# @prefactor/langchain

## 2.1.0

### Minor Changes

- [#111](https://github.com/prefactordev/typescript-sdk/pull/111) [`3f8a555`](https://github.com/prefactordev/typescript-sdk/commit/3f8a55500cbf72f9317ddc1362035248f956f7b2) Thanks [@Siutan](https://github.com/Siutan)! - Apply stored tool descriptions to LangChain tools.

  - `agentPrompt.tools(tools)` now works with `PrefactorLangChain`. It returns copies of LangChain tools, such as those made with `tool()`, with stored descriptions applied to each tool and its top-level parameters, matched by name. Before, it threw once the agent had a prompt version. Anything without a stored description keeps the description in code, and without a prompt version the tools are returned unchanged. Tools with a Zod object schema keep their Zod checks, defaults, refinements and transforms, including a Zod object inside `.refine()` (Zod 3), `.transform()`, `.optional()` or `.default()`, and `DynamicTool` gets the description of its `input` parameter. Tools with a JSON object schema get the descriptions on its properties. When stored parameter descriptions can't be applied to a tool, such as one whose schema is a union or a refined Zod 4 object on zod older than 4.1, the tool keeps its schema in code and a warning is logged. Entries that aren't LangChain tools, such as provider tool objects, are returned unchanged.
  - `shutdown()` now also finishes a run that called `agentPrompt()` but made no model call, including one whose `agentPrompt()` hadn't settled yet. Before, Prefactor left that run pending. `PrefactorLangChain.resetForNextRun()` now only clears the middleware's started flag, because `finishCurrentRun()` in `@prefactor/core` finishes the run.
  - The `@prefactor/core` peer range is now `^1.4.0`, the release that adds `agentPrompt()`.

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
