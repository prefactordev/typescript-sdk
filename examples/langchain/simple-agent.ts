/**
 * Simple Anthropic Agent Example for Prefactor SDK
 *
 * This example demonstrates end-to-end tracing of a LangChain agent using
 * Anthropic's Claude model with the Prefactor SDK. It shows how the SDK
 * captures LLM calls, tool executions, and agent operations.
 *
 * Prerequisites:
 * - ANTHROPIC_API_KEY environment variable set
 * - PREFACTOR_API_URL, PREFACTOR_API_TOKEN, and PREFACTOR_AGENT_ID for HTTP transport
 *
 * Each run loads the agent's prompt with `agentPrompt()`. The client sets
 * `executionMode: 'prompt_managed'`, so the stored system prompt and tool
 * descriptions replace the ones in code. When `agentPrompt()` rejects, the example doesn't run the agent and
 * exits with a non-zero status.
 */

import type { StructuredToolInterface } from '@langchain/core/tools';
import { toJsonSchema } from '@langchain/core/utils/json_schema';
import { createAgent, tool } from 'langchain';
import { z } from 'zod';
import { type AgentPrompt, AgentPromptLoadError, init } from '@prefactor/core';
import { PrefactorLangChain } from '@prefactor/langchain';

function safeEval(expr: string): number {
  const cleaned = expr.replace(/[^0-9+\-*/.()% ]/g, '').trim();
  
  if (/[+\-*/%]/.test(cleaned) && /\([^)]+\)/.test(cleaned)) {
    throw new Error('Parentheses not supported');
  }
  
  const hasMixedOperators = /[+\-]/.test(cleaned) && /[*/%]/.test(cleaned);
  if (hasMixedOperators) {
    throw new Error('Mixed operator precedence not supported');
  }
  
  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/%()]/g) ?? [];
  if (tokens.join('') !== cleaned.replace(/\s+/g, '')) {
    throw new Error('Invalid expression');
  }
  let result = 0;
  let operator = '+';
  
  for (const token of tokens) {
    if (token === '+') {
      operator = '+';
    } else if (token === '-') {
      operator = '-';
    } else if (token === '*') {
      operator = '*';
    } else if (token === '/') {
      operator = '/';
    } else if (token === '%') {
      operator = '%';
    } else {
      const num = parseFloat(token);
      if (isNaN(num)) {
        throw new Error('Invalid expression');
      }
      switch (operator) {
        case '+': result += num; break;
        case '-': result -= num; break;
        case '*': result *= num; break;
        case '/': result /= num; break;
        case '%': result %= num; break;
        default: result = num;
      }
    }
  }
  
  if (!isFinite(result)) {
    throw new Error('Invalid result');
  }
  return result;
}

// Define simple tools for the agent
const calculatorTool = tool(
  async ({ expression }: { expression: string }) => {
    try {
      const result = safeEval(expression);
      return `Result: ${result}`;
    } catch (error) {
      return `Error: ${error instanceof Error ? error.message : String(error)}`;
    }
  },
  {
    name: 'calculator',
    description: 'Evaluate a mathematical expression.',
    schema: z.object({
      expression: z.string().describe('The mathematical expression to evaluate'),
    }),
  }
);

const getCurrentTimeTool = tool(
  async () => {
    const now = new Date();
    return now.toISOString().replace('T', ' ').substring(0, 19);
  },
  {
    name: 'get_current_time',
    description: 'Get the current date and time.',
    schema: z.object({}),
  }
);

// The prompt in code, used when the prompt version has no system prompt.
const SYSTEM_PROMPT = 'You are a helpful assistant. Use the available tools to answer questions.';

async function main() {
  // Check for API key
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      'ANTHROPIC_API_KEY environment variable is required. ' +
        'Please set it before running this example.'
    );
  }

  console.log('='.repeat(80));
  console.log('Prefactor SDK - Anthropic Agent Example');
  console.log('='.repeat(80));
  console.log();

  const prefactor = init({
    provider: new PrefactorLangChain(),
    httpConfig: {
      apiUrl: process.env.PREFACTOR_API_URL || 'http://localhost:8000',
      apiToken: process.env.PREFACTOR_API_TOKEN || 'dev-token',
      agentId: process.env.PREFACTOR_AGENT_ID,
      agentIdentifier: 'langchain-v2',
      // Prefactor only returns a stored prompt version for a prompt_managed run.
      executionMode: 'prompt_managed',
      agentSchema: {
        external_identifier: 'langchain-tool-schema-example-v2',
        span_schemas: {
          'custom:example-root': { type: 'object', additionalProperties: true },
        },
        span_result_schemas: {
          'custom:example-root': { type: 'object', additionalProperties: true },
        },
        toolSchemas: {
          calculator: {
            spanType: 'calculator',
            inputSchema: {
              type: 'object',
              properties: {
                expression: { type: 'string' },
              },
              required: ['expression'],
            },
          },
        },
      },
    },
  });

  const examples = [
    { title: 'Example 1: Getting Current Time', question: 'What is the current date and time?' },
    { title: 'Example 2: Simple Calculation', question: 'What is 42 multiplied by 17?' },
  ];

  try {
    console.log('Prefactor middleware initialized');
    console.log();

    for (const [index, example] of examples.entries()) {
      // Each run registers with Prefactor and gets the agent's current prompt version.
      let prompt: AgentPrompt;
      try {
        prompt = await prefactor.agentPrompt();
      } catch (error) {
        if (!(error instanceof AgentPromptLoadError)) throw error;
        // There is no fallback prompt: don't run the agent without its current prompt.
        console.error(`Not running the agent: ${error.name}: ${error.message}`);
        process.exitCode = 1;
        return;
      }

      const tools = prompt.tools([calculatorTool, getCurrentTimeTool]);
      logPrompt(prompt, tools);

      const agent = createAgent({
        model: 'claude-haiku-4-5-20251001',
        tools,
        systemPrompt: prompt.systemPrompt ?? SYSTEM_PROMPT,
        middleware: [prefactor.getMiddleware()],
      });

      console.log('='.repeat(80));
      console.log(example.title);
      console.log('='.repeat(80));
      console.log();

      await prefactor.withSpan(
        {
          name: 'langchain:example-root',
          spanType: 'custom:example-root',
          inputs: { example: 'langchain/simple-agent.ts', question: example.question },
        },
        async () => {
          const result = await agent.invoke({
            messages: [{ role: 'user', content: example.question }],
          });
          for (const message of result.messages) {
            for (const toolCall of (message as { tool_calls?: ToolCall[] }).tool_calls ?? []) {
              console.log(`Tool call: ${toolCall.name} ${JSON.stringify(toolCall.args)}`);
            }
          }
          console.log('\nAgent Response:');
          console.log(result.messages[result.messages.length - 1].content);
          console.log();
        }
      );

      if (index < examples.length - 1) {
        // Finish this run so the next one registers again and picks up a newer prompt version.
        prefactor.finishCurrentRun();
      }
    }

    console.log('='.repeat(80));
    console.log('Example Complete!');
    console.log('='.repeat(80));
    console.log();
    console.log('The trace spans have been sent to the Prefactor API.');
    console.log('You should see spans for:');
    console.log('  - LLM: Claude API calls with token usage');
    console.log('  - TOOL: calculator and get_current_time executions');
    console.log();
  } finally {
    console.log('Flushing pending spans...');
    await prefactor.shutdown();
    console.log('Shutdown complete');
    console.log();
  }
}

type ToolCall = { name: string; args: unknown };

/** Prints the prompt version and the tool descriptions the model will see. */
function logPrompt(prompt: AgentPrompt, tools: StructuredToolInterface[]): void {
  console.log(
    prompt.promptVersionId === null
      ? 'Prompt version: none (the run is not prompt_managed)'
      : `Prompt version: ${prompt.promptVersionId} (version ${prompt.versionNumber})`
  );
  console.log(`System prompt: ${prompt.systemPrompt ?? SYSTEM_PROMPT}`);
  for (const tool of tools) {
    console.log(`Tool ${tool.name}: ${tool.description}`);
    const schema = toJsonSchema(tool.schema) as {
      properties?: Record<string, { description?: string }>;
    };
    for (const [name, property] of Object.entries(schema.properties ?? {})) {
      console.log(`  Parameter ${name}: ${property.description ?? '(no description)'}`);
    }
  }
  console.log();
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
