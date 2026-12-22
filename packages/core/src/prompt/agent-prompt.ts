import { HttpClientError } from '../transport/http/http-client.js';

/** A tool parameter's description as stored in an agent prompt version. */
export type AgentPromptVersionToolParameter = {
  name: string;
  description?: string;
};

/** A tool's descriptions as stored in an agent prompt version. */
export type AgentPromptVersionTool = {
  name: string;
  description?: string;
  parameters: AgentPromptVersionToolParameter[];
};

/** The content of an agent prompt version. Any prompt or description may be absent. */
export type AgentPromptVersionContent = {
  system_prompt?: string;
  user_message?: string;
  tools: AgentPromptVersionTool[];
};

/** The agent prompt version Prefactor returned when it registered the run. */
export type AgentPromptVersion = {
  id: string;
  agent_id: string;
  version_number: number;
  content_sha256: string;
  content: AgentPromptVersionContent;
};

/**
 * A tool's stored descriptions, ready to apply to a tool in code. A missing
 * description keeps the one in code.
 */
export type ToolDescription = {
  description?: string;
  /** Descriptions of top-level parameters, keyed by parameter name. */
  parameters: Record<string, string>;
};

/** Applies stored tool descriptions to integration-specific tool objects. */
export type ToolDescriptionApplier = <TTools>(
  tools: TTools,
  descriptions: Record<string, ToolDescription>
) => TTools;

/**
 * Raised by `PrefactorClient.agentPrompt()` when it can't load the agent's
 * prompt from Prefactor. The underlying error is the `cause`.
 *
 * Don't run the agent when this is raised. To run it anyway, catch this error
 * and use your own prompt. The run won't be recorded.
 */
export class AgentPromptLoadError extends Error {
  constructor(message: string, options: { cause: unknown }) {
    super(message, { cause: options.cause });
    this.name = 'AgentPromptLoadError';
  }
}

/**
 * Raised when Prefactor refuses to register a prompt_managed run because the
 * agent's environment has no prompt version.
 */
export class AgentPromptVersionMissingError extends AgentPromptLoadError {
  readonly responseBody: unknown;

  constructor(message: string, options: { responseBody: unknown; cause: unknown }) {
    super(message, { cause: options.cause });
    this.name = 'AgentPromptVersionMissingError';
    this.responseBody = options.responseBody;
  }
}

/**
 * The prompt version Prefactor gave a run, with its values as stored. Any
 * value may be `null` when the prompt version doesn't have it, and all are
 * `null` when the run registered with execution mode 'remote'.
 */
export class AgentPrompt {
  /** Id of the stored prompt version, or `null` when the run isn't prompt_managed. */
  readonly promptVersionId: string | null;
  /** Number of the stored prompt version, or `null` when the run isn't prompt_managed. */
  readonly versionNumber: number | null;
  /** Stored system prompt, or `null` when there isn't one. */
  readonly systemPrompt: string | null;
  /** Stored first user message, or `null` when there isn't one. */
  readonly userMessage: string | null;
  /** Stored tool descriptions, keyed by tool name. */
  readonly toolDescriptions: Record<string, ToolDescription>;

  constructor(
    promptVersion: AgentPromptVersion | null,
    private readonly applyToolDescriptions: ToolDescriptionApplier | undefined
  ) {
    const content = promptVersion?.content;
    this.promptVersionId = promptVersion?.id ?? null;
    this.versionNumber = promptVersion?.version_number ?? null;
    this.systemPrompt = content?.system_prompt ?? null;
    this.userMessage = content?.user_message ?? null;
    this.toolDescriptions = toolDescriptions(content?.tools ?? []);
  }

  /**
   * Returns copies of `tools` with the stored descriptions applied, matched by
   * tool name and top-level parameter name. Anything without a stored
   * description keeps the description in code. Without a prompt version,
   * returns `tools` unchanged.
   *
   * @throws {Error} When the integration does not support stored tool descriptions.
   */
  tools<TTools>(tools: TTools): TTools {
    if (this.promptVersionId === null) {
      return tools;
    }

    if (!this.applyToolDescriptions) {
      throw new Error('This Prefactor integration does not support stored tool descriptions.');
    }

    return this.applyToolDescriptions(tools, this.toolDescriptions);
  }
}

/**
 * Reads the `agent_prompt_version` field of an agent instance register
 * response.
 *
 * @returns The prompt version, `null` when the field is null or absent, or `undefined` when it is unreadable.
 */
export function parseAgentPromptVersion(value: unknown): AgentPromptVersion | null | undefined {
  if (value === null || value === undefined) {
    return null;
  }

  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.agent_id !== 'string' ||
    typeof value.version_number !== 'number' ||
    typeof value.content_sha256 !== 'string' ||
    !isRecord(value.content)
  ) {
    return undefined;
  }

  const content = parseContent(value.content);
  if (!content) {
    return undefined;
  }

  return {
    id: value.id,
    agent_id: value.agent_id,
    version_number: value.version_number,
    content_sha256: value.content_sha256,
    content,
  };
}

/**
 * Returns an `AgentPromptVersionMissingError` when `error` is Prefactor
 * refusing to register a prompt_managed run because the agent has no prompt
 * version in its environment, and otherwise `null`. Only the
 * `agent_prompt_version_missing` error code counts; the message text isn't
 * checked because it may change.
 */
export function promptVersionMissingError(error: unknown): AgentPromptVersionMissingError | null {
  if (!(error instanceof HttpClientError) || !isRecord(error.responseBody)) {
    return null;
  }

  const { code, message } = error.responseBody;
  if (code !== 'agent_prompt_version_missing') {
    return null;
  }

  const detail = typeof message === 'string' ? message : 'the agent has no prompt version';
  return new AgentPromptVersionMissingError(`Prefactor did not register the run: ${detail}`, {
    responseBody: error.responseBody,
    cause: error,
  });
}

function parseContent(value: Record<string, unknown>): AgentPromptVersionContent | null {
  const content: AgentPromptVersionContent = { tools: [] };

  for (const key of ['system_prompt', 'user_message'] as const) {
    const field = value[key];
    if (typeof field === 'string') {
      content[key] = field;
    } else if (field !== null && field !== undefined) {
      return null;
    }
  }

  const tools = optionalArray(value.tools);
  if (!tools) {
    return null;
  }

  for (const tool of tools) {
    const parsedTool = parseNamed(tool);
    const parameters = isRecord(tool) ? optionalArray(tool.parameters) : null;
    if (!parsedTool || !parameters) {
      return null;
    }

    const parsedParameters: AgentPromptVersionToolParameter[] = [];
    for (const parameter of parameters) {
      const parsedParameter = parseNamed(parameter);
      if (!parsedParameter) {
        return null;
      }
      parsedParameters.push(parsedParameter);
    }

    content.tools.push({ ...parsedTool, parameters: parsedParameters });
  }

  return content;
}

function optionalArray(value: unknown): unknown[] | null {
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : null;
}

function parseNamed(value: unknown): { name: string; description?: string } | null {
  if (!isRecord(value) || typeof value.name !== 'string') {
    return null;
  }

  if (typeof value.description === 'string') {
    return { name: value.name, description: value.description };
  }

  return value.description === null || value.description === undefined
    ? { name: value.name }
    : null;
}

function toolDescriptions(tools: AgentPromptVersionTool[]): Record<string, ToolDescription> {
  // Null-prototype maps, so names such as `constructor` or `__proto__` are plain keys.
  const descriptions: Record<string, ToolDescription> = Object.create(null);
  for (const tool of tools) {
    const parameters: Record<string, string> = Object.create(null);
    for (const parameter of tool.parameters) {
      if (parameter.description !== undefined) {
        parameters[parameter.name] = parameter.description;
      }
    }

    descriptions[tool.name] = {
      ...(tool.description !== undefined ? { description: tool.description } : {}),
      parameters,
    };
  }

  return descriptions;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
