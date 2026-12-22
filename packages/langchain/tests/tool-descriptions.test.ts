import { describe, expect, test } from 'bun:test';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { tool } from 'langchain';
import { z } from 'zod';
import { applyLangChainToolDescriptions } from '../src/tool-descriptions.js';

const detectBlocked = tool(async ({ staleDays }) => `Stale after ${staleDays} days`, {
  name: 'detect_blocked',
  description: 'Finds blocked issues.',
  schema: z.object({
    staleDays: z.number().min(1).default(3).describe('Days without updates'),
    team: z.string().optional().describe('Team key'),
  }),
});

const lookup = tool(async ({ query }: { query: string }) => `Found ${query}`, {
  name: 'lookup',
  description: 'Looks things up.',
  schema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Search text' },
      limit: { type: 'number', description: 'Most results' },
    },
    required: ['query'],
  },
});

type ModelTool = {
  function: {
    description?: string;
    parameters: { properties: Record<string, { description?: string; default?: unknown }> };
  };
};

function modelTool(value: unknown): ModelTool {
  return convertToOpenAITool(value as Parameters<typeof convertToOpenAITool>[0]) as ModelTool;
}

describe('applyLangChainToolDescriptions', () => {
  test('applies stored descriptions to a Zod tool and keeps its validation', async () => {
    const [applied] = applyLangChainToolDescriptions([detectBlocked], {
      detect_blocked: { description: 'Lists stuck work.', parameters: { staleDays: 'Days idle' } },
    });
    const sent = modelTool(applied).function;

    expect([
      sent.description,
      sent.parameters.properties.staleDays?.description,
      sent.parameters.properties.staleDays?.default,
      sent.parameters.properties.team?.description,
      await applied?.invoke({}),
      await applied?.invoke({ staleDays: 0 }).catch((error: Error) => error.constructor.name),
      detectBlocked.description,
      modelTool(detectBlocked).function.parameters.properties.staleDays?.description,
    ]).toEqual([
      'Lists stuck work.',
      'Days idle',
      3,
      'Team key',
      'Stale after 3 days',
      'ToolInputParsingException',
      'Finds blocked issues.',
      'Days without updates',
    ]);
  });

  test('keeps the refinements of a Zod object schema', async () => {
    const range = tool(async ({ from, to }) => `${from}-${to}`, {
      name: 'range',
      description: 'Makes a range.',
      schema: z
        .object({ from: z.number().describe('Start'), to: z.number().describe('End') })
        .refine((value) => value.from < value.to, 'from must be less than to'),
    });

    const [applied] = applyLangChainToolDescriptions([range], {
      range: { parameters: { from: 'First number' } },
    });

    expect([
      modelTool(applied).function.parameters.properties.from?.description,
      await applied?.invoke({ from: 1, to: 2 }),
      await applied?.invoke({ from: 2, to: 1 }).catch((error: Error) => error.constructor.name),
    ]).toEqual(['First number', '1-2', 'ToolInputParsingException']);
  });

  test('applies stored descriptions to a JSON schema tool', async () => {
    const [applied] = applyLangChainToolDescriptions([lookup], {
      lookup: { description: 'Searches docs.', parameters: { query: 'Words to find' } },
    });
    const sent = modelTool(applied).function;

    expect([
      sent.description,
      sent.parameters.properties.query?.description,
      sent.parameters.properties.limit?.description,
      await applied?.invoke({ query: 'cats' }),
    ]).toEqual(['Searches docs.', 'Words to find', 'Most results', 'Found cats']);
  });

  test('keeps the descriptions in code when the stored tool has none', () => {
    const [applied] = applyLangChainToolDescriptions([detectBlocked], {
      detect_blocked: { parameters: {} },
    });

    expect([applied?.description, applied?.schema]).toEqual([
      'Finds blocked issues.',
      detectBlocked.schema,
    ]);
  });

  test('returns tools without stored descriptions unchanged', () => {
    const applied = applyLangChainToolDescriptions([detectBlocked, lookup], {});

    expect(applied[0]).toBe(detectBlocked);
    expect(applied[1]).toBe(lookup);
  });

  test('handles tools and parameters named like Object.prototype members', () => {
    const constructorTool = tool(async () => 'ok', {
      name: 'constructor',
      description: 'Builds things.',
      schema: z.object({ toString: z.string().describe('Code text') }),
    });

    const [unchanged] = applyLangChainToolDescriptions([constructorTool], {});
    const [applied] = applyLangChainToolDescriptions([constructorTool], {
      constructor: { description: 'Stored.', parameters: {} },
    });

    expect([
      unchanged,
      applied?.description,
      modelTool(applied).function.parameters.properties.toString?.description,
    ]).toEqual([constructorTool, 'Stored.', 'Code text']);
  });

  test('throws when a stored parameter description cannot be applied to the schema', () => {
    const textTool = tool(async () => 'ok', {
      name: 'text_tool',
      description: 'Takes free text.',
      schema: z.string().describe('Free text'),
    });

    expect(() =>
      applyLangChainToolDescriptions([textTool], {
        text_tool: { parameters: { input: 'Stored text' } },
      })
    ).toThrow('Cannot apply stored parameter descriptions to tool "text_tool"');
  });
});
