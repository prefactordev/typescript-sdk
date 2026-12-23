import { describe, expect, spyOn, test } from 'bun:test';
import { DynamicTool } from '@langchain/core/tools';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { tool } from 'langchain';
import { z } from 'zod';
import * as z3 from 'zod/v3';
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
    parameters: {
      description?: string;
      properties: Record<string, { description?: string; default?: unknown }>;
    };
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

  test('applies a stored input description to a DynamicTool', async () => {
    const echo = new DynamicTool({
      name: 'echo',
      description: 'Echoes text.',
      func: async (input) => `Got ${input}`,
    });

    const [applied] = applyLangChainToolDescriptions([echo], {
      echo: { parameters: { input: 'Text to echo' } },
    });

    expect([
      applied instanceof DynamicTool,
      modelTool(applied).function.parameters.properties.input?.description,
      await applied?.invoke('hello'),
      await applied?.invoke({ input: 'there' }),
      modelTool(echo).function.parameters.properties.input?.description,
    ]).toEqual([true, 'Text to echo', 'Got hello', 'Got there', undefined]);
  });

  test('applies stored descriptions to a refined Zod 3 object', async () => {
    const range = tool(async ({ from, to }: { from: number; to: number }) => `${from}-${to}`, {
      name: 'range',
      description: 'Makes a range.',
      schema: z3
        .object({ from: z3.number().describe('Start'), to: z3.number().describe('End') })
        .refine((value) => value.from < value.to, 'from must be less than to'),
    });

    const [applied] = applyLangChainToolDescriptions([range], {
      range: { parameters: { from: 'First number' } },
    });

    expect([
      modelTool(applied).function.parameters.properties.from?.description,
      modelTool(applied).function.parameters.properties.to?.description,
      await applied?.invoke({ from: 1, to: 2 }),
      await applied?.invoke({ from: 2, to: 1 }).catch((error: Error) => error.constructor.name),
    ]).toEqual(['First number', 'End', '1-2', 'ToolInputParsingException']);
  });

  test('applies stored descriptions to a Zod object with a transform', async () => {
    const shout = tool(async ({ text }: { text: string }) => text, {
      name: 'shout',
      description: 'Shouts.',
      schema: z
        .object({ text: z.string().min(1).describe('Words') })
        .transform((value) => ({ text: value.text.toUpperCase() })),
    });

    const [applied] = applyLangChainToolDescriptions([shout], {
      shout: { parameters: { text: 'Words to shout' } },
    });

    expect([
      modelTool(applied).function.parameters.properties.text?.description,
      await applied?.invoke({ text: 'hi' }),
      await applied?.invoke({ text: '' }).catch((error: Error) => error.constructor.name),
    ]).toEqual(['Words to shout', 'HI', 'ToolInputParsingException']);
  });

  test('applies stored descriptions to an optional or default Zod object', async () => {
    const optional = tool(async (input: { q?: string } | undefined) => `q=${input?.q}`, {
      name: 'optional',
      description: 'Optional input.',
      schema: z.object({ q: z.string().describe('Query') }).optional(),
    });
    const withDefault = tool(async ({ q }: { q: string }) => `q=${q}`, {
      name: 'with_default',
      description: 'Default input.',
      schema: z.object({ q: z.string().describe('Query') }).default({ q: 'all' }),
    });

    const [appliedOptional, appliedDefault] = applyLangChainToolDescriptions(
      [optional, withDefault],
      {
        optional: { parameters: { q: 'Stored query' } },
        with_default: { parameters: { q: 'Stored query' } },
      }
    );

    expect([
      modelTool(appliedOptional).function.parameters.properties.q?.description,
      modelTool(appliedDefault).function.parameters.properties.q?.description,
      await appliedOptional?.invoke({ q: 'a' }),
      await appliedDefault?.invoke({ q: 'b' }),
      await appliedOptional?.invoke({ q: 1 }).catch((error: Error) => error.constructor.name),
    ]).toEqual(['Stored query', 'Stored query', 'q=a', 'q=b', 'ToolInputParsingException']);
  });

  test('keeps the description of a Zod object itself', () => {
    const search = tool(async () => 'ok', {
      name: 'search',
      description: 'Searches.',
      schema: z.strictObject({ q: z.string() }).describe('Search input'),
    });

    const [applied] = applyLangChainToolDescriptions([search], {
      search: { parameters: { q: 'Query' } },
    });

    expect(modelTool(applied).function.parameters.description).toBe('Search input');
  });

  test('keeps the schema in code and warns when a Zod 4 object has no safeExtend and has refinements', async () => {
    const schema = z
      .object({ from: z.number(), to: z.number() })
      .refine((value) => value.from < value.to, 'from must be less than to');
    // Zod 4.0 has no safeExtend, and its extend drops refinements.
    Object.assign(schema, { safeExtend: undefined });
    const range = tool(async ({ from, to }) => `${from}-${to}`, {
      name: 'range',
      description: 'Makes a range.',
      schema,
    });
    const warnings: string[] = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });

    try {
      const [applied] = applyLangChainToolDescriptions([range], {
        range: { description: 'Stored range.', parameters: { from: 'First number' } },
      });

      expect([
        applied?.description,
        applied?.schema,
        await applied?.invoke({ from: 2, to: 1 }).catch((error: Error) => error.constructor.name),
        warnings,
      ]).toEqual([
        'Stored range.',
        schema,
        'ToolInputParsingException',
        [
          '[prefactor:tool-descriptions] Did not apply stored descriptions for parameters from of tool "range": its Zod object has refinements, and only Zod 4.1 or later can extend it without dropping them. Upgrade zod to 4.1 or later.',
        ],
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('keeps the schema in code and warns when it cannot apply stored parameter descriptions', async () => {
    const schema = z.union([
      z.object({ id: z.string().describe('Issue ID') }),
      z.object({ key: z.string().describe('Issue key') }),
    ]);
    const find = tool(async (input: { id?: string; key?: string }) => input.id ?? input.key, {
      name: 'find',
      description: 'Finds an issue.',
      schema,
    });
    const warnings: string[] = [];
    const warnSpy = spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });

    try {
      const [applied] = applyLangChainToolDescriptions([find], {
        find: { description: 'Stored find.', parameters: { id: 'Stored ID', key: 'Stored key' } },
      });

      expect([
        applied?.description,
        applied?.schema,
        await applied?.invoke({ key: 'PRE-1' }),
        await applied?.invoke({}).catch((error: Error) => error.constructor.name),
        warnings,
      ]).toEqual([
        'Stored find.',
        schema,
        'PRE-1',
        'ToolInputParsingException',
        [
          '[prefactor:tool-descriptions] Did not apply stored descriptions for parameters id, key of tool "find": its schema is not a Zod object or a JSON object schema.',
        ],
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('returns entries that are not LangChain tools unchanged', () => {
    const webSearch = { type: 'web_search_20250305', name: 'web_search' };

    const [applied] = applyLangChainToolDescriptions([webSearch], {
      web_search: { description: 'Searches the web.', parameters: { query: 'Words' } },
    });

    expect(applied).toBe(webSearch);
  });

  test('keeps a JSON schema property named __proto__', () => {
    const properties = JSON.parse(
      '{"__proto__": {"type": "string", "description": "Old"}, "q": {"type": "string"}}'
    );
    const protoTool = tool(async () => 'ok', {
      name: 'proto_tool',
      description: 'Has an odd parameter.',
      schema: { type: 'object', properties },
    });

    const [applied] = applyLangChainToolDescriptions([protoTool], {
      proto_tool: { parameters: JSON.parse('{"__proto__": "New", "q": "Query"}') },
    });
    const sent = (applied?.schema as { properties: Record<string, unknown> } | undefined)
      ?.properties;

    expect([Object.keys(sent), Object.getOwnPropertyDescriptor(sent, '__proto__')?.value]).toEqual([
      ['__proto__', 'q'],
      { type: 'string', description: 'New' },
    ]);
  });
});
