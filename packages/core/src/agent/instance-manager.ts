import type { AgentPromptVersion } from '../prompt/agent-prompt.js';
import type { AgentInstanceOptions, Transport } from '../transport/http.js';

export type AgentInstanceManagerOptions = {
  /** Allows starting instances before a schema has been registered. */
  allowUnregisteredSchema?: boolean;
};

type AgentInstanceStartOptions = AgentInstanceOptions;

type AgentInstanceRecordQualityOptions = {
  /** Quality schema name (key in the agent schema version quality_schemas). */
  name: string;
  /** Quality payload for this name, or null to remove the recorded payload. */
  payload: Record<string, unknown> | null;
};

/**
 * Coordinates agent instance lifecycle and schema registration for a transport.
 */
export class AgentInstanceManager {
  private registeredSchema: Record<string, unknown> | null = null;
  private tokenValidationPromise: Promise<void> | null = null;

  constructor(
    private transport: Transport,
    private options: AgentInstanceManagerOptions
  ) {}

  /**
   * Validates the configured API token against the Prefactor ping endpoint.
   *
   * Runs once per manager instance; subsequent calls return the same promise.
   *
   * @throws {PrefactorFatalError} When the token is invalid, expired, or unauthorized.
   */
  async ensureTokenValid(): Promise<void> {
    if (this.tokenValidationPromise) {
      return this.tokenValidationPromise;
    }

    this.tokenValidationPromise = this.transport.validateToken();
    return this.tokenValidationPromise;
  }

  registerSchema(schema: Record<string, unknown>): void {
    if (this.registeredSchema === null) {
      this.registeredSchema = schema;
      this.transport.registerSchema(schema);
      return;
    }

    const existingSchema = stableStringify(this.registeredSchema);
    const incomingSchema = stableStringify(schema);
    if (existingSchema !== incomingSchema) {
      console.warn(
        'A different schema was provided after registration; ignoring subsequent schema.'
      );
    }
  }

  startInstance(options: AgentInstanceStartOptions = {}): void {
    if (!this.options.allowUnregisteredSchema && this.registeredSchema === null) {
      console.warn('Schema must be registered before starting an agent instance.');
      return;
    }

    this.transport.startAgentInstance(options);
  }

  finishInstance(): void {
    this.transport.finishAgentInstance();
  }

  /**
   * Records a quality payload on the agent instance for a named quality schema.
   * A null payload removes the recorded value for that name.
   */
  recordQuality(options: AgentInstanceRecordQualityOptions): void {
    this.transport.recordQuality({
      name: options.name,
      payload: options.payload,
    });
  }

  getAgentInstanceId(): string | null {
    return this.transport.getAgentInstanceId();
  }

  /**
   * Registers the next agent instance, if it is not registered yet, and
   * returns the prompt version Prefactor gave it. Returns `null` when the
   * run is not prompt_managed.
   *
   * @throws {AgentPromptVersionMissingError} When the run is prompt_managed and the agent's environment has no prompt version.
   * @throws {Error} When the transport can't register agent instances on its own.
   */
  async registerInstance(): Promise<AgentPromptVersion | null> {
    if (!this.transport.registerAgentInstance) {
      throw new Error('This transport cannot register agent instances.');
    }
    return this.transport.registerAgentInstance();
  }
}

function stableStringify(value: unknown): string {
  return JSON.stringify(normalizeValue(value));
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeValue(entry));
  }

  if (value && typeof value === 'object') {
    const normalized: Record<string, unknown> = {};
    const objectValue = value as Record<string, unknown>;
    const keys = Object.keys(objectValue).sort((a, b) => a.localeCompare(b));
    for (const key of keys) {
      normalized[key] = normalizeValue(objectValue[key]);
    }
    return normalized;
  }

  return value;
}
