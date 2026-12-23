# @prefactor/cli

## 0.7.2

### Patch Changes

- [#107](https://github.com/prefactordev/typescript-sdk/pull/107) [`4c7b5f6`](https://github.com/prefactordev/typescript-sdk/commit/4c7b5f6bd5ec5b702e3b7efcb9766058e61cb84e) Thanks [@simonrussell](https://github.com/simonrussell)! - Support the latest framework releases and refresh dependencies.

  - `@prefactor/claude`: the traced query now forwards every control method to the underlying Claude Agent SDK query instead of a fixed list. Previously, methods added in newer SDK releases (for example `getContextUsage` and `readFile` in 0.2.141) were missing from the traced query and threw `TypeError` when called. The peer range now also accepts `@anthropic-ai/claude-agent-sdk` 0.3.x.
  - `@prefactor/ai`: the peer range now accepts AI SDK v7, and the middleware records the same spans on v6 and v7. Token usage on AI SDK v5 is now recorded correctly; v5 reports token counts as plain numbers, which were previously read as 0.
  - `@prefactor/cli`: rebuilt against zod 4.6.7, which fixes a memory-exhaustion advisory (GHSA-mrhx-c7xc-m3w5) in the zod version bundled into the CLI binary.

- Updated dependencies [[`f94303f`](https://github.com/prefactordev/typescript-sdk/commit/f94303f4490bd71fd12f94af27d63d0628f3f346)]:
  - @prefactor/core@1.4.0

## 0.7.1

### Patch Changes

- Updated dependencies [[`0777c39`](https://github.com/prefactordev/typescript-sdk/commit/0777c3943b3ba3006d4bd3d51881cc173c6673a1)]:
  - @prefactor/core@1.3.0

## 0.7.0

### Minor Changes

- [#84](https://github.com/prefactordev/typescript-sdk/pull/84) [`89505be`](https://github.com/prefactordev/typescript-sdk/commit/89505beb186919a15347218acbabda2c5d978b2e) Thanks [@Siutan](https://github.com/Siutan)! - Add CLI commands to render a Liquid template, validate a JSON schema, and process a $sensitive payload without creating a span.

### Patch Changes

- [#86](https://github.com/prefactordev/typescript-sdk/pull/86) [`c4b1a18`](https://github.com/prefactordev/typescript-sdk/commit/c4b1a18461616f8eac8fa933d6c484b52ec4207c) Thanks [@Siutan](https://github.com/Siutan)! - This is the last release of the TypeScript CLI. The Prefactor CLI now lives at [prefactordev/cli](https://github.com/prefactordev/cli), and `prefactor update` on this version installs it in place, keeping your profiles in `~/.prefactor/prefactor.json`. Installs older than this release reach it after two updates. `prefactor update --version` now only accepts versions released from prefactordev/cli (0.8.0 and later).

  The new CLI uses kebab case for every command and option with more than one word, with no snake case aliases. Update scripts and agent prompts that call the CLI:

  - Command groups: `admin_user_invites`, `admin_users`, `agent_associations`, `agent_deployments`, `agent_instance_associations`, `agent_instances`, `agent_schema_versions`, `agent_spans`, `agent_versions`, `api_tokens`, `knowledgebase_document_revisions`, `knowledgebase_documents`, `knowledgebase_revisions`, `llm_provider_models`, `llm_providers` and `risk_profiles` become `admin-user-invites`, `admin-users`, `agent-associations` and so on.
  - Subcommands: `list_from`, `list_to`, `list_promotions`, `agent_context`, `discard_sensitive`, `record_quality`, `create_version`, `list_documents`, `render_liquid_template`, `validate_schema` and `process_sensitive_payload` become `list-from`, `list-to`, `list-promotions`, `agent-context`, `discard-sensitive`, `record-quality`, `create-version`, `list-documents`, `render-liquid-template`, `validate-schema` and `process-sensitive-payload`.
  - Options: every option with an underscore, such as `--agent_id`, `--pagination_page_size`, `--sort_field` and `--start_time`, becomes `--agent-id`, `--pagination-page-size`, `--sort-field` and `--start-time`.
  - The `playground` command is removed.

  For example, `prefactor agent_instances list --agent_id <id>` becomes `prefactor agent-instances list --agent-id <id>`.

## 0.6.1

### Patch Changes

- [#83](https://github.com/prefactordev/typescript-sdk/pull/83) [`cfee24d`](https://github.com/prefactordev/typescript-sdk/commit/cfee24dd44329a1117472d5b3fb6805bc1ffab2e) Thanks [@Siutan](https://github.com/Siutan)! - The shell installer adds `$HOME/.prefactor/bin` to the shell startup file and links `prefactor` into a directory already on PATH, so the command works in the current terminal. It never replaces another `prefactor` command already on PATH. On macOS, bash users get the export in the login file bash actually reads. If the startup file cannot be written, the installer prints the manual PATH line instead of failing.

- [#83](https://github.com/prefactordev/typescript-sdk/pull/83) [`cfee24d`](https://github.com/prefactordev/typescript-sdk/commit/cfee24dd44329a1117472d5b3fb6805bc1ffab2e) Thanks [@Siutan](https://github.com/Siutan)! - `prefactor update` now reports the installed release tag (for example `Updated Prefactor CLI to v0.6.0.`) instead of an empty tag when updating on the stable channel. `prefactor uninstall` also removes the `prefactor` symlink that the shell installer created on PATH, so no broken command is left behind. Symlinks that point at another install are left alone.

## 0.6.0

### Minor Changes

- [#81](https://github.com/prefactordev/typescript-sdk/pull/81) [`80080da`](https://github.com/prefactordev/typescript-sdk/commit/80080da39ae73fe23e7464ea9b0660b2c9105c59) Thanks [@Siutan](https://github.com/Siutan)! - Add the commands needed to run judges end to end from the CLI: `llm_providers` and `llm_provider_models`, `agent_deployments list_promotions` and `promote`, `agent_instances prepare`, `record_quality`, and `discard_sensitive`, a `--statuses` filter on `agent_instances list`, run input, result, and metadata options on `agent_instances register` and `finish`, instance payload schema options on `agent_schema_versions create`, `--agent_schema_version_id` and `--execution_mode` on `agent_versions create`, and `--team_id` and `--owner_person_id` on `judges create` and `update`. Fix `agent_associations list_from`, which sent `agent_id` where the API expects `agent_ids`; it now takes `--agent_ids`.

## 0.5.1

### Patch Changes

- [#77](https://github.com/prefactordev/typescript-sdk/pull/77) [`b22dad1`](https://github.com/prefactordev/typescript-sdk/commit/b22dad1b58d8085caa969a4103bf78a6718c100d) Thanks [@Siutan](https://github.com/Siutan)! - Add judge, agent association, and instance association commands so the CLI can register a judge, attach it to an agent, and ask it to score a run.

## 0.5.0

### Minor Changes

- [#74](https://github.com/prefactordev/typescript-sdk/pull/74) [`40efcbf`](https://github.com/prefactordev/typescript-sdk/commit/40efcbf14bc95bd5517e309b4d11dc6798c57d53) Thanks [@Siutan](https://github.com/Siutan)! - Add browser approval to `prefactor login`. The CLI prints an approval link, and a QR code of it when the terminal is wide enough, opens the link, and saves the account token once the login is approved in the browser. Servers without browser approval still use the paste flow.

## 0.4.1

### Patch Changes

- [#76](https://github.com/prefactordev/typescript-sdk/pull/76) [`f3dd7b5`](https://github.com/prefactordev/typescript-sdk/commit/f3dd7b56c72efbac0dd4ea9271851c8e3222e4a1) Thanks [@Siutan](https://github.com/Siutan)! - Add knowledgebase, document, and revision commands so scripts can read and edit hosted knowledgebases from the CLI.

## 0.4.0

### Minor Changes

- [#72](https://github.com/prefactordev/typescript-sdk/pull/72) [`b70b4bf`](https://github.com/prefactordev/typescript-sdk/commit/b70b4bf0f6f3bbdab3a24e9ca63770d99639f2c2) Thanks [@Siutan](https://github.com/Siutan)! - Add integration commands to configure Slack webhooks, select notification events, retrieve redacted settings, remove integrations and send test notifications. Export a typed integration API client for scripts.

## 0.3.0

### Minor Changes

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add agent instance terminate (`POST /api/v1/agent_instance/{id}/terminate`) to the core client and CLI.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI admin user update for PUT /api/v1/admin_user/{id}.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI retrieve for GET /api/v1/agent_spans/{id}.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI alerts client and commands for list, retrieve, count, raise, and clear.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI discard_sensitive for POST /api/v1/agent_spans/{id}/discard_sensitive.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI person client and commands for list, create, retrieve, update, and delete.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI playground client and commands for all playground create, record, and register operations.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI risk_profile client and commands including template lookup.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI show lookups for agent, agent instance, and environment.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Add CLI team client and commands for list, create, retrieve, update, and delete.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Align CLI list responses with the spec `summaries` / pagination / sorting envelope, and type PFID generate as a top-level `{ account_id, pfids, status }` payload.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Require spec-mandated CLI output fields (still nullable where the spec uses `| null`). This is a TypeScript break for mock or partial constructors of those response types.

  Bump is minor, not major: `@prefactor/cli` is 0.x (a major changeset would publish 1.0.0), and this is a compile-time type tightening.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Require span-create schema_name and status, stop sending current_version_id on agent update, and restrict agent instance finish status to complete, failed, or cancelled.

  Bump is minor, not major: `@prefactor/cli` is 0.x (a major changeset would publish 1.0.0). This is a CLI request-contract break, same level as the bulk rewrite.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Remove the `agent_spans create_test_spans` command. That path is not in the OpenAPI spec.

  Bump is minor, not major: `@prefactor/cli` is 0.x (a major changeset would publish 1.0.0). Command removal is a 0.x contract break, same level as the bulk rewrite.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Point CLI bulk execute at the spec `_type` / `idempotency_key` request items and `outputs` response. Method/path bulk items are no longer accepted.

  Bump is minor, not major: `@prefactor/cli` is 0.x (a major changeset would publish 1.0.0). This is the intended level for CLI contract breaks on this branch.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Type agent schema version retrieve details with SchemaDetails, SchemaValidationResult, and SpanTypeSchemaDetails nested output schemas.

### Patch Changes

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Move agent instance show onto AgentInstanceClient.show and stop exporting the standalone showAgentInstance helper.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Align agent instance register and span create client types with the OpenAPI contract. Register now types optional `id`, `update_current_version`, and instance-level `external_identifier`; span create requires a string `agent_instance_id` and accepts `cancelled` status.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Accept `null` on admin_users update `--job_title` and `--profile_completed_at` so those nullable fields can be cleared.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Type playground register-instance responses with AgentSchemaVersionDetails and AgentVersionDetails, matching the production spec.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Reject pagination offsets that contain trailing characters or decimal portions instead of truncating them with parseInt.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Tighten AgentSpan retrieve status to the same active | complete | failed | cancelled union used by AgentSpanSummary.

- [#70](https://github.com/prefactordev/typescript-sdk/pull/70) [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a) Thanks [@simonrussell](https://github.com/simonrussell)! - Validate `agent_spans finish --status` against complete, failed, and cancelled so invalid values like `finished` fail at the CLI instead of reaching the API.

- Updated dependencies [[`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a), [`666f24c`](https://github.com/prefactordev/typescript-sdk/commit/666f24ca9347bc12e8957eb1bed56977659d6c4a)]:
  - @prefactor/core@1.2.0

## 0.2.2

### Patch Changes

- Updated dependencies [[`3cc5275`](https://github.com/prefactordev/typescript-sdk/commit/3cc527593726818214bdb4fb4c80f592c18dc8cb)]:
  - @prefactor/core@1.1.0

## 0.2.1

### Patch Changes

- Updated dependencies [[`f768847`](https://github.com/prefactordev/typescript-sdk/commit/f768847fa1d1c79a239553cb7e8cf1111554da49), [`83a3c2f`](https://github.com/prefactordev/typescript-sdk/commit/83a3c2f36366be0021dba16d90799a9ec9e3b782)]:
  - @prefactor/core@1.0.0

## 0.2.0

### Minor Changes

- [#57](https://github.com/prefactordev/typescript-sdk/pull/57) [`cbd9aa0`](https://github.com/prefactordev/typescript-sdk/commit/cbd9aa0586893a57b7cb16a04df47da2e89c2d28) Thanks [@Siutan](https://github.com/Siutan)! - Add agent create options, token validation, and JSON output to `prefactor setup`. Setup prints credentials only; package selection is left to the caller.

## 0.1.6

### Patch Changes

- [#53](https://github.com/prefactordev/typescript-sdk/pull/53) [`61f85dd`](https://github.com/prefactordev/typescript-sdk/commit/61f85dd4432a56658e267beca43d126f1634a07d) Thanks [@Siutan](https://github.com/Siutan)! - Stop creating agent deployments manually in `prefactor setup`. Setup now resolves an environment and creates a deployment-scoped token; the backend creates the deployment when the token is issued if one does not already exist.

## 0.1.5

### Patch Changes

- [#54](https://github.com/prefactordev/typescript-sdk/pull/54) [`f74b890`](https://github.com/prefactordev/typescript-sdk/commit/f74b890de563becb24f3f3e4c74acf43a1b045d8) Thanks [@Siutan](https://github.com/Siutan)! - Add package `repository` metadata so npm provenance validation succeeds on publish.

- Updated dependencies [[`f74b890`](https://github.com/prefactordev/typescript-sdk/commit/f74b890de563becb24f3f3e4c74acf43a1b045d8)]:
  - @prefactor/core@0.5.1

## 0.1.4

### Patch Changes

- Updated dependencies [[`0e9b675`](https://github.com/prefactordev/typescript-sdk/commit/0e9b67519e6a538d9cf09218e75e006387f917b8)]:
  - @prefactor/core@0.5.0
