import type { PrefactorTransportOperation } from '../errors.js';
import type { AgentPromptVersion } from '../prompt/agent-prompt.js';
import type { Span } from '../tracing/span.js';
import type {
  AgentInstanceOptions,
  FinishSpanOptions,
  TransientFailureKind,
} from '../transport/http.js';

type RetryableActionMetadata = {
  idempotencyKey: string;
  retryAttempt: number;
  transientKind?: TransientFailureKind;
  /** Operation that scheduled the retry, when it differs from the action queue type. */
  failureOperation?: PrefactorTransportOperation;
};

/** Registers the next agent instance and settles with its prompt version. */
export type AgentRegisterAction = {
  type: 'agent_register';
  resolve: (agentPromptVersion: AgentPromptVersion | null) => void;
  reject: (error: unknown) => void;
};

export type AgentStartAction = {
  type: 'agent_start';
  options?: AgentInstanceOptions;
  schemaRevision: number;
} & RetryableActionMetadata;

export type AgentFinishAction = {
  type: 'agent_finish';
} & RetryableActionMetadata;

export type SpanEndAction = {
  type: 'span_end';
  span: Span;
} & RetryableActionMetadata;

export type SpanFinishAction = {
  type: 'span_finish';
  spanId: string;
  endTime: number;
} & FinishSpanOptions &
  RetryableActionMetadata;

export type AgentRecordQualityAction = {
  type: 'agent_record_quality';
  /** Quality schema name (key in the agent schema version quality_schemas). */
  name: string;
  /** Quality payload for this name, or null to remove the recorded payload. */
  payload: Record<string, unknown> | null;
} & RetryableActionMetadata;

export type TransportAction =
  | AgentRegisterAction
  | AgentStartAction
  | AgentFinishAction
  | AgentRecordQualityAction
  | SpanEndAction
  | SpanFinishAction;
