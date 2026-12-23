import { describe, expect, test } from 'bun:test';
import { asSchema, tool, zodSchema } from 'ai';
import { z } from 'zod';
import { applyAiToolDescriptions, mergeParameterDescriptions } from '../src/tool-descriptions.js';

const detectBlocked = tool({
  description: 'Finds blocked issues.',
  inputSchema: zodSchema(
    z.object({
      staleDays: z.number().optional().default(3).describe('Days without updates'),
      team: z.string().optional().describe('Team key'),
    })
  ),
  execute: async ({ staleDays }) => ({ staleDays }),
});

const tools = { detectBlocked };

describe('applyAiToolDescriptions', () => {
  test('applies stored descriptions and keeps the original validator', async () => {
    const applied = applyAiToolDescriptions(tools, {
      detectBlocked: { description: 'Lists stuck work.', parameters: { staleDays: 'Days idle' } },
    });
    const schema = asSchema(applied.detectBlocked.inputSchema);
    const json = (await schema.jsonSchema) as {
      properties: Record<string, { description?: string; default?: number }>;
    };
    const validation = await schema.validate?.({});

    expect([
      applied.detectBlocked.description,
      json.properties.staleDays?.description,
      json.properties.staleDays?.default,
      json.properties.team?.description,
      validation,
      applied.detectBlocked.execute === detectBlocked.execute,
    ]).toEqual([
      'Lists stuck work.',
      'Days idle',
      3,
      'Team key',
      { success: true, value: { staleDays: 3 } },
      true,
    ]);
  });

  test('keeps the description in code when the stored tool has none', () => {
    const applied = applyAiToolDescriptions(tools, { detectBlocked: { parameters: {} } });

    expect([applied.detectBlocked.description, applied.detectBlocked.inputSchema]).toEqual([
      'Finds blocked issues.',
      detectBlocked.inputSchema,
    ]);
  });

  test('returns tools without stored descriptions unchanged', () => {
    const applied = applyAiToolDescriptions(tools, {});

    expect(applied.detectBlocked).toBe(detectBlocked);
  });

  test('handles tools and parameters named like Object.prototype members', async () => {
    const constructorTool = tool({
      description: 'Builds things.',
      inputSchema: zodSchema(z.object({ toString: z.string().describe('Code text') })),
      execute: async () => 'ok',
    });
    const codeTools = { constructor: constructorTool, toString: detectBlocked };

    const unchanged = applyAiToolDescriptions(codeTools, {});
    const applied = applyAiToolDescriptions(codeTools, {
      constructor: { description: 'Stored.', parameters: { unrelated: 'Unused' } },
    });
    const json = (await asSchema(applied.constructor.inputSchema).jsonSchema) as {
      properties: Record<string, { description?: unknown }>;
    };

    expect([
      unchanged.constructor,
      unchanged.toString,
      applied.constructor.description,
      json.properties.toString?.description,
    ]).toEqual([constructorTool, detectBlocked, 'Stored.', 'Code text']);
  });

  test('keeps a tool and a property named __proto__', () => {
    const codeTools = JSON.parse('{"__proto__": {"description": "Odd tool."}}');
    const schema = {
      type: 'object',
      properties: JSON.parse('{"__proto__": {"type": "string"}, "q": {"type": "string"}}'),
    };

    const applied = applyAiToolDescriptions(
      codeTools,
      JSON.parse('{"__proto__": {"description": "Stored.", "parameters": {}}}')
    );
    const merged = mergeParameterDescriptions(schema, JSON.parse('{"__proto__": "New"}'))
      .properties as Record<string, unknown>;

    expect([
      Object.keys(applied),
      Object.getOwnPropertyDescriptor(applied, '__proto__')?.value.description,
      Object.keys(merged),
      Object.getOwnPropertyDescriptor(merged, '__proto__')?.value,
    ]).toEqual([
      ['__proto__'],
      'Stored.',
      ['__proto__', 'q'],
      { type: 'string', description: 'New' },
    ]);
  });
});
