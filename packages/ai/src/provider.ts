import type {
  AgentInstanceManager,
  Config,
  PrefactorProvider,
  ToolDescription,
  Tracer,
} from '@prefactor/core';
import { type AgentLifecycle, createPrefactorMiddleware } from './middleware.js';
import {
  DEFAULT_AI_AGENT_SCHEMA as DEFAULT_AI_AGENT_SCHEMA_BASE,
  normalizeAgentSchema,
} from './schema.js';
import { applyAiToolDescriptions } from './tool-descriptions.js';
import type { LanguageModelMiddleware, MiddlewareConfig } from './types.js';
import { PACKAGE_NAME, PACKAGE_VERSION } from './version.js';

export const DEFAULT_AI_AGENT_SCHEMA = DEFAULT_AI_AGENT_SCHEMA_BASE;
const SDK_HEADER_ENTRY = `${PACKAGE_NAME}@${PACKAGE_VERSION}`;

export interface PrefactorAISDKOptions {
  middleware?: MiddlewareConfig;
  agentSchema?: Record<string, unknown>;
}

export class PrefactorAISDK implements PrefactorProvider<LanguageModelMiddleware> {
  private readonly options: PrefactorAISDKOptions;
  private toolSpanTypes: Record<string, string> | undefined;
  private agentManager: AgentInstanceManager | null = null;
  private agentLifecycle: AgentLifecycle | null = null;

  constructor(options: PrefactorAISDKOptions = {}) {
    this.options = options;
  }

  createMiddleware(
    tracer: Tracer,
    agentManager: AgentInstanceManager,
    coreConfig: Config,
    _getAbortSignal?: () => AbortSignal
  ): LanguageModelMiddleware {
    this.agentManager = agentManager;
    const httpConfig = coreConfig.httpConfig;
    const agentInfo = httpConfig
      ? {
          agentId: httpConfig.agentId,
          agentIdentifier: httpConfig.agentIdentifier,
          agentName: httpConfig.agentName,
          agentDescription: httpConfig.agentDescription,
        }
      : undefined;

    const agentLifecycle: AgentLifecycle = { started: false, run: 0 };
    this.agentLifecycle = agentLifecycle;

    return createPrefactorMiddleware(tracer, this.options.middleware, {
      agentManager,
      agentInfo,
      agentLifecycle,
      deadTimeoutMs: 5 * 60 * 1000,
      toolSpanTypes: this.toolSpanTypes,
    });
  }

  /**
   * Finishes the current agent instance, if one started or `agentPrompt()`
   * registered one, so the next run registers and starts a new one. Called by
   * `PrefactorClient.finishCurrentRun()`.
   */
  resetForNextRun(): void {
    if (this.agentLifecycle?.started || this.agentManager?.getAgentInstanceId()) {
      this.agentManager?.finishInstance();
    }
    if (this.agentLifecycle) {
      this.agentLifecycle.started = false;
      this.agentLifecycle.run += 1;
    }
  }

  shutdown(): void {
    this.resetForNextRun();

    this.agentManager = null;
    this.agentLifecycle = null;
  }

  getSdkHeaderEntry(): string {
    return SDK_HEADER_ENTRY;
  }

  normalizeAgentSchema(agentSchema: Record<string, unknown>): Record<string, unknown> {
    const normalizedSchema = normalizeAgentSchema(agentSchema);
    this.toolSpanTypes = normalizedSchema.toolSpanTypes;
    return normalizedSchema.agentSchema;
  }

  applyToolDescriptions<TTools>(
    tools: TTools,
    descriptions: Record<string, ToolDescription>
  ): TTools {
    return applyAiToolDescriptions(tools, descriptions);
  }

  getDefaultAgentSchema(): Record<string, unknown> | undefined {
    return this.options.agentSchema ?? DEFAULT_AI_AGENT_SCHEMA;
  }
}
