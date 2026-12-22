import type { HttpTransportConfig } from '../config.js';
import type {
  FailureHandlingConfig,
  PrefactorTransportHealthState,
  PrefactorTransportOperation,
} from '../errors.js';
import { PrefactorFatalError, PrefactorShutdownError } from '../errors.js';
import {
  type AgentPromptVersion,
  parseAgentPromptVersion,
  promptVersionMissingError,
} from '../prompt/agent-prompt.js';
import type {
  AgentFinishAction,
  AgentRecordQualityAction,
  AgentRegisterAction,
  AgentStartAction,
  SpanEndAction,
  SpanFinishAction,
  TransportAction,
} from '../queue/actions.js';
import { InMemoryQueue } from '../queue/in-memory-queue.js';
import { TaskExecutor } from '../queue/task-executor.js';
import { buildRuntimeEnvironment } from '../runtime-environment.js';
import { buildSpanResultPayload } from '../tracing/result-payload.js';
import type { Span } from '../tracing/span.js';
import { getLogger } from '../utils/logging.js';
import { AgentInstanceClient } from './http/agent-instance-client.js';
import {
  AgentSpanClient,
  type AgentSpanControlSignal,
  type AgentSpanCreatePayload,
  type AgentSpanFinishStatus,
  type AgentSpanStatus,
} from './http/agent-span-client.js';
import { HttpClient, HttpClientError, type HttpRequester } from './http/http-client.js';
import { ensureIdempotencyKey } from './http/idempotency.js';
import { calculateRetryDelay } from './http/retry-policy.js';

export type AgentInstanceOptions = {
  /** Existing backend agent id, when available. */
  agentId?: string;
  /** External agent version identifier. */
  agentIdentifier?: string;
  /** Human-readable agent name. */
  agentName?: string;
  /** Human-readable agent description. */
  agentDescription?: string;
  /** Why this instance ran: 'live' for an actual agent run, 'smoke_test' for a pipeline check, or 'eval' for an evaluation run. Omit to let the API default to 'live'. */
  purpose?: 'live' | 'smoke_test' | 'eval';
};

export type TransientFailureKind =
  | 'agent_not_found'
  | 'network'
  | 'rate_limit'
  | 'backend_transient';

type HttpTransportOptions = {
  failureHandling?: FailureHandlingConfig;
  sdkHeaderEntry?: string;
};

type RetryableAction =
  | AgentStartAction
  | AgentFinishAction
  | AgentRecordQualityAction
  | SpanEndAction
  | SpanFinishAction;
type RetryTimerMetadata = {
  operation: PrefactorTransportOperation;
};

type FailureClassification =
  | {
      type: 'fatal';
      error: PrefactorFatalError;
    }
  | {
      type: 'transient';
      kind: TransientFailureKind;
      error: HttpClientError;
    }
  | {
      type: 'unexpected';
    };

const logger = getLogger('http-transport');

/**
 * Transport contract used by the tracer and runtime.
 */
export interface Transport {
  emit(span: Span): void;

  finishSpan(spanId: string, endTime: number, options?: FinishSpanOptions): void;

  startAgentInstance(options?: AgentInstanceOptions): void;

  /**
   * Finishes the current run's agent instance. Does nothing when no register,
   * start or span was queued since the last finish.
   */
  finishAgentInstance(): void;

  /**
   * Records a quality payload on the agent instance for a named quality schema.
   * A null payload removes the recorded value for that name.
   */
  recordQuality(payload: { name: string; payload: Record<string, unknown> | null }): void;

  registerSchema(schema: Record<string, unknown>): void;

  assertUsable(operation: PrefactorTransportOperation): void;

  getHealthState(): PrefactorTransportHealthState;

  close(): void | Promise<void>;

  getAgentInstanceId(): string | null;

  getHttpRequester(): HttpRequester;

  validateToken(): Promise<void>;

  /**
   * Registers the next agent instance, if it is not registered yet, and
   * returns the prompt version Prefactor gave it. Queued behind earlier work,
   * so a run finished just before gets its own instance.
   */
  registerAgentInstance?(): Promise<AgentPromptVersion | null>;
}

export type FinishSpanOptions = {
  /** Final status sent to backend when finishing deferred spans. */
  status?: AgentSpanFinishStatus;
  /** Optional normalized payload included in finish request. */
  resultPayload?: Record<string, unknown>;
  /** When true, instructs the backend to encode this span's sensitive content. */
  sensitiveEncoding?: boolean;
};

/**
 * HTTP-backed transport that serializes span operations through an internal queue.
 */
export class HttpTransport implements Transport {
  private closed = false;
  private healthState: PrefactorTransportHealthState = 'healthy';
  private fatalError: PrefactorFatalError | null = null;
  private fatalErrorNotified = false;
  private readonly actionQueue = new InMemoryQueue<TransportAction>();
  private readonly taskExecutor: TaskExecutor<TransportAction>;
  private readonly agentInstanceClient: AgentInstanceClient;
  private readonly agentSpanClient: AgentSpanClient;
  private readonly httpClient: HttpClient;
  private readonly onFatalError?: (error: PrefactorFatalError) => void;
  private readonly sdkHeaderEntry: string | undefined;
  private readonly retryTimers = new Map<ReturnType<typeof setTimeout>, RetryTimerMetadata>();
  private readonly transientFailureCounts = new Map<string, number>();
  private previousAgentSchema: string | null = null;
  private requiresNewAgentIdentifier = false;
  private previousAgentIdentifier: string | null = null;
  private latestAgentIdentifier: string | undefined;
  private schemaRevision = 0;
  private agentInstanceId: string | null = null;
  private agentInstanceStarted = false;
  /**
   * True from a queued register, start or span until the next queued finish.
   * A finish is queued only while it is true, so each run gets one finish.
   */
  private agentRunQueued = false;
  /**
   * True after `registerAgentInstance()` failed, until the run's finish or the
   * next registration. The run's start, spans and quality are dropped.
   */
  private agentRunUntraced = false;
  private readonly untracedSpanIds = new Set<string>();
  private currentAgentRegisterIdempotencyKey: string | null = null;
  private agentPurpose: 'live' | 'smoke_test' | 'eval' | undefined;
  private agentPromptVersion: AgentPromptVersion | null = null;
  private registeredAgentOptions: AgentInstanceOptions = {};
  private spanIdMap = new Map<string, string>();
  private pendingFinishes = new Map<string, SpanFinishAction>();
  private pendingChildren = new Map<string, SpanEndAction[]>();
  private droppedAfterClose = 0;
  private cancelledScheduledRetries = 0;
  private partialTelemetryEvents = 0;
  private controlSignalCallback?: (reason: string | null) => void;

  /** @internal */
  constructor(config: HttpTransportConfig, sdkHeaderEntry: string);
  constructor(config: HttpTransportConfig, options?: HttpTransportOptions);
  constructor(
    private config: HttpTransportConfig,
    options: HttpTransportOptions | string = {}
  ) {
    const resolvedOptions = typeof options === 'string' ? { sdkHeaderEntry: options } : options;
    const httpClient = resolvedOptions.sdkHeaderEntry
      ? new HttpClient(config, {}, resolvedOptions.sdkHeaderEntry)
      : new HttpClient(config);
    this.httpClient = httpClient;
    this.agentInstanceClient = new AgentInstanceClient(httpClient);
    this.agentSpanClient = new AgentSpanClient(httpClient);
    this.onFatalError = resolvedOptions.failureHandling?.onFatalError;
    this.sdkHeaderEntry = resolvedOptions.sdkHeaderEntry;
    this.latestAgentIdentifier = config.agentIdentifier;
    this.taskExecutor = new TaskExecutor(this.actionQueue, this.processAction, {
      workerCount: 1,
      onError: async (error) => {
        logger.error('Error processing HTTP action:', error);
      },
    });
    this.taskExecutor.start();
  }

  /**
   * Registers a callback that fires when any span response contains a
   * termination control signal. Called by createCore to wire the monitor.
   */
  registerControlSignalCallback(fn: (reason: string | null) => void): void {
    this.controlSignalCallback = fn;
  }

  registerSchema(schema: Record<string, unknown>): void {
    this.assertUsable('agent_register');

    const incomingSchema = JSON.stringify(schema);
    if (this.previousAgentSchema !== null && this.previousAgentSchema !== incomingSchema) {
      this.schemaRevision += 1;
      this.requiresNewAgentIdentifier = true;
      this.previousAgentIdentifier = this.latestAgentIdentifier ?? this.config.agentIdentifier;
      this.agentInstanceId = null;
      this.agentInstanceStarted = false;
      this.agentPromptVersion = null;
      this.currentAgentRegisterIdempotencyKey = null;
      this.cancelScheduledRetriesForOperation('agent_start');
      this.clearTransientFailuresForOperation('agent_start');
    } else if (this.previousAgentSchema === null) {
      this.schemaRevision = 1;
    }

    this.previousAgentSchema = incomingSchema;
    this.config.agentSchema = schema;
  }

  startAgentInstance(options?: AgentInstanceOptions): void {
    this.assertUsable('agent_start');
    this.assertSchemaIdentifier(options?.agentIdentifier);
    this.latestAgentIdentifier = options?.agentIdentifier ?? this.latestAgentIdentifier;
    this.agentRunQueued = true;
    this.enqueue({
      type: 'agent_start',
      options,
      schemaRevision: this.schemaRevision,
      idempotencyKey: createActionIdempotencyKey(),
      retryAttempt: 0,
    });
  }

  finishAgentInstance(): void {
    if (this.fatalError || this.closed) {
      return;
    }

    this.assertUsable('agent_finish');
    // Without a queued run there is no instance to finish, or a finish is
    // already queued for it.
    if (!this.agentRunQueued) {
      return;
    }
    this.agentRunQueued = false;
    this.enqueue({
      type: 'agent_finish',
      idempotencyKey: createActionIdempotencyKey(),
      retryAttempt: 0,
    });
  }

  /**
   * Enqueues a record-quality action for the current agent instance.
   *
   * A null payload removes the recorded value for that name. The action
   * is queued and retried like other transport actions.
   *
   * @param payload - Quality schema name and payload (or null to remove).
   */
  recordQuality(payload: { name: string; payload: Record<string, unknown> | null }): void {
    if (this.fatalError || this.closed) {
      return;
    }

    this.assertUsable('agent_record_quality');
    this.enqueue({
      type: 'agent_record_quality',
      name: payload.name,
      payload: payload.payload,
      idempotencyKey: createActionIdempotencyKey(),
      retryAttempt: 0,
    });
  }

  emit(span: Span): void {
    this.assertUsable('span_create');
    // A span registers an instance when there isn't one, so it needs a finish.
    this.agentRunQueued = true;
    this.enqueue({
      type: 'span_end',
      span,
      idempotencyKey: createActionIdempotencyKey(),
      retryAttempt: 0,
    });
  }

  finishSpan(spanId: string, endTime: number, options?: FinishSpanOptions): void {
    this.assertUsable('span_finish');
    this.enqueue({
      type: 'span_finish',
      spanId,
      endTime,
      status: options?.status,
      resultPayload: options?.resultPayload,
      sensitiveEncoding: options?.sensitiveEncoding,
      idempotencyKey: createActionIdempotencyKey(),
      retryAttempt: 0,
    });
  }

  assertUsable(operation: PrefactorTransportOperation): void {
    if (this.fatalError) {
      throw this.fatalError;
    }

    if (this.closed || this.healthState === 'closed') {
      this.droppedAfterClose += 1;
      throw this.createQueueClosedError(operation);
    }
  }

  getHealthState(): PrefactorTransportHealthState {
    return this.healthState;
  }

  getAgentInstanceId(): string | null {
    return this.agentInstanceId;
  }

  /**
   * Registers the next agent instance, if it is not registered yet, and
   * returns the prompt version Prefactor gave it, or `null` when the run is
   * not prompt_managed.
   *
   * @throws {AgentPromptVersionMissingError} When the run is prompt_managed and the agent's environment has no prompt version.
   */
  async registerAgentInstance(): Promise<AgentPromptVersion | null> {
    this.assertUsable('agent_register');
    this.agentRunQueued = true;
    return new Promise<AgentPromptVersion | null>((resolve, reject) => {
      this.enqueue({ type: 'agent_register', resolve, reject });
    });
  }

  getHttpRequester(): HttpRequester {
    return this.httpClient;
  }

  async validateToken(): Promise<void> {
    try {
      await this.httpClient.request('/api/v1/ping', { method: 'GET' });
    } catch (error) {
      if (error instanceof HttpClientError && (error.status === 401 || error.status === 403)) {
        throw new PrefactorFatalError('auth', 'API token validation failed.', {
          operation: 'token_validate',
          status: error.status,
          responseBody: error.responseBody,
          consecutiveFailures: 1,
          cause: error,
        });
      }

      throw error;
    }
  }

  async close(): Promise<void> {
    if (this.healthState === 'closed') {
      return;
    }

    this.closed = true;
    this.healthState = 'closed';

    const cancelledTimers = this.retryTimers.size;
    for (const timer of this.retryTimers.keys()) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
    this.cancelledScheduledRetries += cancelledTimers;

    await this.taskExecutor.stop();

    const details = {
      droppedAfterClose: this.droppedAfterClose,
      cancelledScheduledRetries: this.cancelledScheduledRetries,
      unresolvedPendingFinishes: this.pendingFinishes.size,
      unresolvedParentReferences: this.pendingChildren.size,
      partialTelemetryEvents: this.partialTelemetryEvents,
    };

    if (details.unresolvedPendingFinishes > 0) {
      logger.warn(
        `Transport closed with ${details.unresolvedPendingFinishes} pending span finish(es) that could not be processed`
      );
    }

    if (details.unresolvedParentReferences > 0) {
      logger.warn(
        `Transport closed with ${details.unresolvedParentReferences} unresolved parent span reference(s)`
      );
    }

    if (details.cancelledScheduledRetries > 0) {
      logger.warn(
        `Transport closed with ${details.cancelledScheduledRetries} scheduled retry action(s) cancelled`
      );
    }

    if (details.droppedAfterClose > 0) {
      logger.warn(
        `Transport dropped ${details.droppedAfterClose} action(s) after shutdown had already started`
      );
    }

    this.pendingFinishes.clear();
    this.pendingChildren.clear();
    this.untracedSpanIds.clear();

    if (
      details.droppedAfterClose > 0 ||
      details.cancelledScheduledRetries > 0 ||
      details.unresolvedPendingFinishes > 0 ||
      details.unresolvedParentReferences > 0 ||
      details.partialTelemetryEvents > 0
    ) {
      const kind =
        details.droppedAfterClose > 0 || details.cancelledScheduledRetries > 0
          ? 'dropped_on_shutdown'
          : 'partial_telemetry';
      throw new PrefactorShutdownError(
        kind,
        kind === 'dropped_on_shutdown'
          ? 'Transport shutdown dropped telemetry before it could be flushed.'
          : 'Transport shutdown completed with partial telemetry loss.',
        {
          operation: 'shutdown',
          consecutiveFailures: 0,
          responseBody: details,
          details,
        }
      );
    }
  }

  private enqueue(action: TransportAction): void {
    if (this.fatalError) {
      throw this.fatalError;
    }

    if (this.closed) {
      this.droppedAfterClose += 1;
      throw this.createQueueClosedError(operationForAction(action));
    }

    this.actionQueue.put(action).catch((error: unknown) => {
      this.droppedAfterClose += 1;
      logger.error('Failed to enqueue HTTP action:', error);
    });
  }

  private processAction = async (action: TransportAction): Promise<void> => {
    // Once the transport is fatal, queued follow-up work should be ignored rather than
    // generating secondary partial-telemetry noise.
    if (this.fatalError) {
      if (action.type === 'agent_register') {
        action.reject(this.fatalError);
      }
      return;
    }

    switch (action.type) {
      case 'agent_register':
        await this.processAgentRegister(action);
        return;
      case 'agent_start':
        await this.processAgentStart(action);
        return;
      case 'agent_finish':
        await this.processAgentFinish(action);
        return;
      case 'agent_record_quality':
        await this.processAgentRecordQuality(action);
        return;
      case 'span_end':
        await this.processSpanCreate(action);
        return;
      case 'span_finish':
        await this.processSpanFinish(action);
        return;
    }
  };

  private async processAgentStart(action: AgentStartAction): Promise<void> {
    if (this.agentRunUntraced) {
      this.recordActionSuccess(action);
      return;
    }

    if (this.isStaleAgentStartAction(action)) {
      logger.warn(
        `Dropping stale agent_start action for schema revision ${action.schemaRevision}; current revision is ${this.schemaRevision}`
      );
      this.recordActionSuccess(action);
      return;
    }

    try {
      await this.startAgentInstanceHttp(action);
      this.recordActionSuccess(action);
    } catch (error) {
      this.handleActionError('agent_start', action, error);
    }
  }

  private async processAgentRegister(action: AgentRegisterAction): Promise<void> {
    this.agentRunUntraced = false;
    try {
      await this.ensureAgentRegistered();
      action.resolve(this.agentPromptVersion);
    } catch (error) {
      // An app may catch the error and run anyway. Registering again for that
      // run would most likely fail the same way and make the transport fatal,
      // so the run isn't recorded. The next registration uses a new key.
      this.agentRunUntraced = true;
      this.currentAgentRegisterIdempotencyKey = null;
      logger.warn('Prefactor could not register this run, so it will not record it.');
      action.reject(promptVersionMissingError(error) ?? error);
    }
  }

  private async processAgentFinish(action: AgentFinishAction): Promise<void> {
    if (this.agentRunUntraced) {
      this.agentRunUntraced = false;
      this.recordActionSuccess(action);
      return;
    }

    try {
      await this.finishAgentInstanceHttp(action);
      this.recordActionSuccess(action);
    } catch (error) {
      this.handleActionError('agent_finish', action, error);
    }
  }

  private async processAgentRecordQuality(action: AgentRecordQualityAction): Promise<void> {
    if (this.agentRunUntraced) {
      this.recordActionSuccess(action);
      return;
    }

    try {
      await this.recordQualityHttp(action);
      this.recordActionSuccess(action);
    } catch (error) {
      this.handleActionError('agent_record_quality', action, error);
    }
  }

  private async processSpanCreate(action: SpanEndAction): Promise<void> {
    try {
      await this.sendSpan(action);
    } catch (error) {
      this.handleActionError('span_create', action, error);
    }
  }

  private async processSpanFinish(action: SpanFinishAction): Promise<void> {
    if (this.untracedSpanIds.delete(action.spanId)) {
      return;
    }

    if (!this.spanIdMap.has(action.spanId)) {
      this.pendingFinishes.set(action.spanId, action);
      return;
    }

    try {
      await this.finishSpanHttp(action);
      this.deletePendingFinishIfTracked(action);
    } catch (error) {
      try {
        this.handleActionError('span_finish', action, error);
        this.deletePendingFinishIfTracked(action);
      } catch (unexpectedError) {
        if (this.pendingFinishes.get(action.spanId) !== action) {
          this.pendingFinishes.set(action.spanId, action);
        }
        throw unexpectedError;
      }
    }
  }

  private handleActionError(
    operation: PrefactorTransportOperation,
    action: RetryableAction,
    error: unknown
  ): void {
    const classification = this.classifyFailure(operation, error);

    if (classification.type === 'fatal') {
      this.enterFatalState(classification.error);
      return;
    }

    if (classification.type === 'transient') {
      if (classification.kind !== 'agent_not_found') {
        this.enterFatalState(
          this.createRetryExhaustedError(
            operation,
            action,
            classification.kind,
            classification.error
          )
        );
        return;
      }

      this.scheduleRetry(action, classification.kind, classification.error, operation);
      return;
    }

    throw error;
  }

  private classifyFailure(
    operation: PrefactorTransportOperation,
    error: unknown
  ): FailureClassification {
    if (error instanceof PrefactorFatalError) {
      return {
        type: 'fatal',
        error,
      };
    }

    if (!(error instanceof HttpClientError)) {
      return { type: 'unexpected' };
    }

    if (isAgentNotFoundFailure(operation, error)) {
      return {
        type: 'transient',
        kind: 'agent_not_found',
        error,
      };
    }

    if (error.status === 401 || error.status === 403) {
      return {
        type: 'fatal',
        error: new PrefactorFatalError(
          'auth',
          'Authentication failed while sending Prefactor telemetry.',
          {
            operation,
            status: error.status,
            responseBody: error.responseBody,
            consecutiveFailures: 1,
            cause: error,
          }
        ),
      };
    }

    if (error.status === undefined) {
      return {
        type: 'transient',
        kind: 'network',
        error,
      };
    }

    if (error.status === 429) {
      return {
        type: 'transient',
        kind: 'rate_limit',
        error,
      };
    }

    if (error.status >= 500) {
      return {
        type: 'transient',
        kind: 'backend_transient',
        error,
      };
    }

    if (error.status >= 400) {
      return {
        type: 'fatal',
        error: new PrefactorFatalError(
          'contract',
          'Prefactor backend rejected telemetry due to a contract or validation error.',
          {
            operation,
            status: error.status,
            responseBody: error.responseBody,
            consecutiveFailures: 1,
            cause: error,
          }
        ),
      };
    }

    return { type: 'unexpected' };
  }

  private scheduleRetry(
    action: RetryableAction,
    kind: TransientFailureKind,
    error: HttpClientError,
    operation: PrefactorTransportOperation
  ): void {
    if (this.closed || this.fatalError) {
      return;
    }

    const key = transientFailureKey(operation, kind);
    const consecutiveFailures = (this.transientFailureCounts.get(key) ?? 0) + 1;
    this.transientFailureCounts.set(key, consecutiveFailures);
    this.healthState = 'degraded';

    if (action.retryAttempt >= this.config.maxRetries) {
      this.enterFatalState(this.createRetryExhaustedError(operation, action, kind, error));
      return;
    }

    const nextAction = {
      ...action,
      retryAttempt: action.retryAttempt + 1,
      transientKind: kind,
      failureOperation: operation,
    };
    const delayMs = calculateRetryDelay(action.retryAttempt, this.config);

    logger.warn(
      `Retrying ${operation} after transient ${kind} failure (attempt ${nextAction.retryAttempt}) in ${delayMs}ms`
    );

    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);

      if (this.closed || this.fatalError) {
        return;
      }

      try {
        this.enqueue(nextAction);
      } catch (error) {
        if (!(error instanceof PrefactorFatalError)) {
          logger.error('Failed to enqueue scheduled HTTP retry:', error);
        }
      }
    }, delayMs);

    this.retryTimers.set(timer, { operation });
  }

  private recordActionSuccess(action: RetryableAction): void {
    if (action.transientKind) {
      const operation = action.failureOperation ?? operationForAction(action);
      this.transientFailureCounts.delete(transientFailureKey(operation, action.transientKind));
    }

    if (this.healthState === 'degraded' && this.transientFailureCounts.size === 0) {
      this.healthState = 'healthy';
    }
  }

  private clearTransientFailuresForOperation(operation: PrefactorTransportOperation): void {
    for (const key of this.transientFailureCounts.keys()) {
      if (key.startsWith(`${operation}:`)) {
        this.transientFailureCounts.delete(key);
      }
    }

    if (this.healthState === 'degraded' && this.transientFailureCounts.size === 0) {
      this.healthState = 'healthy';
    }
  }

  private cancelScheduledRetriesForOperation(operation: PrefactorTransportOperation): void {
    for (const [timer, metadata] of this.retryTimers) {
      if (metadata.operation !== operation) {
        continue;
      }

      clearTimeout(timer);
      this.retryTimers.delete(timer);
    }
  }

  private enterFatalState(error: PrefactorFatalError): PrefactorFatalError {
    if (this.fatalError) {
      return this.fatalError;
    }

    this.fatalError = error;
    this.healthState = 'fatal';
    logger.error('Transport entered a fatal failure state.', {
      kind: error.kind,
      operation: error.operation,
      status: error.status,
      consecutiveFailures: error.consecutiveFailures,
    });

    if (!this.fatalErrorNotified) {
      this.fatalErrorNotified = true;
      try {
        this.onFatalError?.(error);
      } catch (callbackError) {
        logger.error('Fatal error callback failed:', callbackError);
      }
    }

    return error;
  }

  private createRetryExhaustedError(
    operation: PrefactorTransportOperation,
    action: RetryableAction,
    kind: TransientFailureKind,
    error: HttpClientError
  ): PrefactorFatalError {
    const retryAttempt = kind === 'agent_not_found' ? action.retryAttempt : this.config.maxRetries;
    const consecutiveFailures =
      kind === 'agent_not_found' ? action.retryAttempt + 1 : this.config.maxRetries + 1;

    return new PrefactorFatalError(
      'retry_exhausted',
      'Prefactor transport exhausted its retry budget after transient failures.',
      {
        operation,
        status: error.status,
        responseBody: {
          transientKind: kind,
          retryAttempt,
          responseBody: error.responseBody,
        },
        consecutiveFailures,
        cause: error,
      }
    );
  }

  private assertSchemaIdentifier(nextAgentIdentifier: string | undefined): void {
    if (!this.requiresNewAgentIdentifier) {
      return;
    }

    if (nextAgentIdentifier !== undefined && nextAgentIdentifier !== this.previousAgentIdentifier) {
      return;
    }

    throw this.enterFatalState(
      new PrefactorFatalError(
        'schema_drift',
        'Schema changed; starting an agent requires a new agentIdentifier value.',
        {
          operation: 'agent_start',
          responseBody: {
            previousAgentIdentifier: this.previousAgentIdentifier,
          },
          consecutiveFailures: 1,
        }
      )
    );
  }

  private isStaleAgentStartAction(action: AgentStartAction): boolean {
    return action.schemaRevision !== this.schemaRevision;
  }

  private async processPendingFinishes(spanId: string): Promise<void> {
    const pendingFinish = this.pendingFinishes.get(spanId);
    if (pendingFinish === undefined) {
      return;
    }

    await this.processSpanFinish(pendingFinish);
  }

  private queuePendingChild(parentSpanId: string, childAction: SpanEndAction): void {
    const existingChildren = this.pendingChildren.get(parentSpanId) ?? [];
    existingChildren.push(childAction);
    this.pendingChildren.set(parentSpanId, existingChildren);
  }

  private async processPendingChildren(parentSpanId: string): Promise<void> {
    const waitingChildren = this.pendingChildren.get(parentSpanId);
    if (!waitingChildren || waitingChildren.length === 0) {
      return;
    }

    this.pendingChildren.delete(parentSpanId);
    for (let index = 0; index < waitingChildren.length; index += 1) {
      const childAction = waitingChildren[index];

      try {
        await this.processSpanCreate(childAction);
      } catch (error) {
        const remainingChildren = waitingChildren.slice(index);
        this.pendingChildren.set(parentSpanId, remainingChildren);
        throw error;
      }

      if (this.fatalError) {
        return;
      }
    }
  }

  private transformSpanToApiFormat(span: Span, agentInstanceId: string): AgentSpanCreatePayload {
    const startedAt = new Date(span.startTime).toISOString();
    const finishedAt = span.endTime ? new Date(span.endTime).toISOString() : null;
    const apiStatus = this.mapStatusForApi(span.status);
    const resultPayload = apiStatus === 'active' ? undefined : buildSpanResultPayload(span);

    const payload: Record<string, unknown> = {
      span_id: span.spanId,
      trace_id: span.traceId,
      name: span.name,
      status: apiStatus,
      inputs: span.inputs,
      outputs: span.outputs,
      metadata: span.metadata,
      token_usage: null,
      error: null,
    };

    if (span.tokenUsage) {
      payload.token_usage = {
        prompt_tokens: span.tokenUsage.promptTokens,
        completion_tokens: span.tokenUsage.completionTokens,
        total_tokens: span.tokenUsage.totalTokens,
      };
    }

    if (span.error) {
      payload.error = {
        error_type: span.error.errorType,
        message: span.error.message,
        stacktrace: span.error.stacktrace,
      };
    }

    const parentSpanId = span.parentSpanId ? (this.spanIdMap.get(span.parentSpanId) ?? null) : null;

    return {
      details: {
        agent_instance_id: agentInstanceId,
        schema_name: span.spanType,
        status: apiStatus,
        payload,
        result_payload: resultPayload,
        parent_span_id: parentSpanId,
        started_at: startedAt,
        finished_at: finishedAt,
        ...(span.sensitiveEncoding !== undefined
          ? { sensitive_encoding: span.sensitiveEncoding }
          : {}),
      },
    };
  }

  private mapStatusForApi(status: Span['status']): AgentSpanStatus {
    switch (status) {
      case 'running':
        return 'active';
      case 'success':
        return 'complete';
      case 'error':
        return 'failed';
      default:
        return 'active';
    }
  }

  private buildAgentRegisterPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {};

    if (this.config.agentId) {
      payload.agent_id = this.config.agentId;
    }

    if (this.config.agentIdentifier) {
      payload.agent_version = {
        external_identifier: this.config.agentIdentifier,
        execution_mode: this.config.executionMode ?? 'remote',
        name: this.config.agentName || 'Agent',
        description: this.config.agentDescription || '',
        runtime_environment: buildRuntimeEnvironment(this.sdkHeaderEntry),
      };
    }

    if (this.agentPurpose) {
      payload.purpose = this.agentPurpose;
    }

    if (this.config.agentSchema) {
      payload.agent_schema_version = this.config.agentSchema;
    }

    return payload;
  }

  private async ensureAgentRegistered(): Promise<void> {
    if (this.agentInstanceId) {
      return;
    }

    this.currentAgentRegisterIdempotencyKey ??= createActionIdempotencyKey();

    const data = await this.agentInstanceClient.register({
      ...this.buildAgentRegisterPayload(),
      idempotency_key: this.currentAgentRegisterIdempotencyKey,
    });

    const backendAgentInstanceId = data.details?.id;
    if (!backendAgentInstanceId) {
      throw new PrefactorFatalError(
        'contract',
        'Prefactor agent registration response was missing details.id.',
        {
          operation: 'agent_register',
          responseBody: data,
          consecutiveFailures: 1,
        }
      );
    }

    const agentPromptVersion = parseAgentPromptVersion(data.agent_prompt_version);
    if (agentPromptVersion === undefined) {
      throw new PrefactorFatalError(
        'contract',
        'Prefactor agent registration response had an unreadable agent_prompt_version.',
        {
          operation: 'agent_register',
          responseBody: data,
          consecutiveFailures: 1,
        }
      );
    }

    this.agentInstanceId = backendAgentInstanceId;
    this.agentInstanceStarted = false;
    this.agentPromptVersion = agentPromptVersion;
    this.registeredAgentOptions = {
      agentId: this.config.agentId,
      agentIdentifier: this.config.agentIdentifier,
      agentName: this.config.agentName,
      agentDescription: this.config.agentDescription,
      purpose: this.agentPurpose,
    };
    this.currentAgentRegisterIdempotencyKey = null;
  }

  private async startAgentInstanceHttp(action: AgentStartAction): Promise<void> {
    this.warnAboutIgnoredStartOptions(action.options);
    if (action.options?.agentId !== undefined) {
      this.config.agentId = action.options.agentId;
    }
    if (action.options?.agentIdentifier !== undefined) {
      this.config.agentIdentifier = action.options.agentIdentifier;
      this.latestAgentIdentifier = action.options.agentIdentifier;
      if (this.requiresNewAgentIdentifier && action.schemaRevision === this.schemaRevision) {
        this.requiresNewAgentIdentifier = false;
        this.previousAgentIdentifier = null;
        this.currentAgentRegisterIdempotencyKey = null;
      }
    }
    if (action.options?.agentName !== undefined) {
      this.config.agentName = action.options.agentName;
    }
    if (action.options?.agentDescription !== undefined) {
      this.config.agentDescription = action.options.agentDescription;
    }
    this.agentPurpose = action.options?.purpose;

    await this.ensureAgentRegistered();
    if (!this.agentInstanceId) {
      this.recordPartialTelemetry('Cannot start agent instance: not registered');
      return;
    }

    await this.agentInstanceClient.start(this.agentInstanceId, {
      idempotency_key: action.idempotencyKey,
    });
    this.agentInstanceStarted = true;
  }

  /**
   * Warns when an instance registered before it started, for example by
   * `registerAgentInstance()`, and the start options differ from those it
   * registered with. They are kept for the next run's registration, but
   * this run has already registered, so they don't apply to it.
   */
  private warnAboutIgnoredStartOptions(options: AgentInstanceOptions | undefined): void {
    if (!this.agentInstanceId || !options) {
      return;
    }

    const keys = [
      'agentId',
      'agentIdentifier',
      'agentName',
      'agentDescription',
      'purpose',
    ] as const;
    const ignored = keys.filter(
      (key) => options[key] !== undefined && options[key] !== this.registeredAgentOptions[key]
    );
    if (ignored.length > 0) {
      logger.warn(
        `Agent instance ${this.agentInstanceId} was already registered, so these start options apply from the next run, not this one: ${ignored.join(', ')}.`
      );
    }
  }

  private async finishAgentInstanceHttp(action: AgentFinishAction): Promise<void> {
    if (!this.agentInstanceId) {
      this.recordPartialTelemetry('Cannot finish agent instance: not registered');
      return;
    }

    try {
      // Prefactor accepts only status cancelled for an instance that never started.
      await this.agentInstanceClient.finish(this.agentInstanceId, {
        idempotency_key: action.idempotencyKey,
        ...(this.agentInstanceStarted ? {} : { status: 'cancelled' as const }),
      });
    } catch (error) {
      // 409 means the instance is already in a terminal state (e.g. terminated).
      // Treat as success — the instance is done either way.
      if (error instanceof HttpClientError && error.status === 409) {
        logger.debug(
          `Agent instance ${this.agentInstanceId} already in terminal state; skipping finish.`
        );
      } else {
        throw error;
      }
    }

    this.agentInstanceId = null;
    this.agentInstanceStarted = false;
    this.agentPromptVersion = null;
    this.currentAgentRegisterIdempotencyKey = null;
  }

  private async recordQualityHttp(action: AgentRecordQualityAction): Promise<void> {
    if (!this.agentInstanceId) {
      this.recordPartialTelemetry('Cannot record quality: agent instance not registered');
      return;
    }

    await this.agentInstanceClient.recordQuality(this.agentInstanceId, {
      name: action.name,
      payload: action.payload,
      idempotency_key: action.idempotencyKey,
    });
  }

  private async sendSpan(action: SpanEndAction): Promise<void> {
    const { spanId, parentSpanId } = action.span;
    if (
      (!this.agentInstanceId && this.agentRunUntraced) ||
      (parentSpanId && this.untracedSpanIds.has(parentSpanId))
    ) {
      // Remembered so the span's finish and its children are dropped too.
      this.untracedSpanIds.add(spanId);
      this.pendingFinishes.delete(spanId);
      return;
    }

    if (!this.agentInstanceId) {
      try {
        await this.ensureAgentRegistered();
      } catch (error) {
        this.handleActionError('agent_register', action, error);
        return;
      }
    }

    const agentInstanceId = this.agentInstanceId;
    if (!agentInstanceId) {
      throw new PrefactorFatalError(
        'contract',
        'Prefactor span create requires a registered agent instance id.',
        {
          operation: 'span_create',
          consecutiveFailures: 1,
        }
      );
    }

    if (action.span.parentSpanId && !this.spanIdMap.has(action.span.parentSpanId)) {
      this.queuePendingChild(action.span.parentSpanId, action);
      return;
    }

    const response = await this.agentSpanClient.create({
      ...this.transformSpanToApiFormat(action.span, agentInstanceId),
      idempotency_key: action.idempotencyKey,
    });

    this.checkControlSignal(response.control);

    const backendSpanId = response.details?.id;

    if (!backendSpanId) {
      this.recordPartialTelemetry(
        `Span create response for ${action.span.spanId} was missing details.id`
      );
      this.recordActionSuccess(action);
      return;
    }

    this.spanIdMap.set(action.span.spanId, backendSpanId);
    this.recordActionSuccess(action);
    await this.processPendingFinishes(action.span.spanId);
    if (this.fatalError) {
      return;
    }
    await this.processPendingChildren(action.span.spanId);
  }

  private async finishSpanHttp(action: SpanFinishAction): Promise<void> {
    const backendSpanId = this.spanIdMap.get(action.spanId);
    if (!backendSpanId) {
      this.recordPartialTelemetry(`Cannot finish span ${action.spanId}: backend ID not found`);
      this.recordActionSuccess(action);
      return;
    }

    const finishResponse = await this.agentSpanClient.finish(
      backendSpanId,
      new Date(action.endTime).toISOString(),
      {
        status: action.status,
        result_payload: action.resultPayload ?? {},
        idempotency_key: action.idempotencyKey,
        ...(action.sensitiveEncoding !== undefined
          ? { sensitive_encoding: action.sensitiveEncoding }
          : {}),
      }
    );

    if (!('alreadyFinished' in finishResponse)) {
      this.checkControlSignal(finishResponse.control);
    }
    this.recordActionSuccess(action);
  }

  private checkControlSignal(control: AgentSpanControlSignal | undefined): void {
    if (control?.terminate && this.controlSignalCallback) {
      this.controlSignalCallback(control.reason);
    }
  }

  private recordPartialTelemetry(message: string): void {
    this.partialTelemetryEvents += 1;
    logger.warn(message);
  }

  private deletePendingFinishIfTracked(action: SpanFinishAction): void {
    if (this.pendingFinishes.get(action.spanId) === action) {
      this.pendingFinishes.delete(action.spanId);
    }
  }

  private createQueueClosedError(operation: PrefactorTransportOperation): PrefactorFatalError {
    return new PrefactorFatalError(
      'queue_closed',
      'Prefactor transport queue is closed and cannot accept more telemetry.',
      {
        operation,
        consecutiveFailures: 1,
      }
    );
  }
}

function createActionIdempotencyKey(): string {
  return ensureIdempotencyKey();
}

function operationForAction(action: TransportAction): PrefactorTransportOperation {
  switch (action.type) {
    case 'agent_register':
      return 'agent_register';
    case 'agent_start':
      return 'agent_start';
    case 'agent_finish':
      return 'agent_finish';
    case 'agent_record_quality':
      return 'agent_record_quality';
    case 'span_end':
      return 'span_create';
    case 'span_finish':
      return 'span_finish';
  }
}

function transientFailureKey(
  operation: PrefactorTransportOperation,
  kind: TransientFailureKind
): string {
  return `${operation}:${kind}`;
}

function isAgentNotFoundFailure(
  operation: PrefactorTransportOperation,
  error: HttpClientError
): boolean {
  if (
    operation !== 'agent_register' &&
    operation !== 'agent_start' &&
    operation !== 'agent_finish' &&
    operation !== 'agent_record_quality'
  ) {
    return false;
  }

  if (error.status !== 404) {
    return false;
  }

  const responseText = JSON.stringify(error.responseBody ?? '').toLowerCase();
  return (
    responseText.includes('not_found') ||
    responseText.includes('not found') ||
    (responseText.includes('agent') && responseText.includes('missing'))
  );
}
