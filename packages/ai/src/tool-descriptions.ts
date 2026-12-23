import type { ToolDescription } from '@prefactor/core';
import { asSchema, type JSONSchema7, jsonSchema } from 'ai';

type JsonObject = Record<string, unknown>;

/**
 * Returns copies of AI SDK tools with stored descriptions applied.
 *
 * The tool's own input schema stays the source of the schema's shape; only
 * the tool's `description` and the `description` of each top-level parameter
 * are taken from the stored descriptions. The original schema's validator is
 * kept, so runtime checks, defaults and refinements still apply to tool
 * input. Anything without a stored description keeps the description in code.
 *
 * @param tools - AI SDK tools keyed by name.
 * @param descriptions - Stored tool descriptions keyed by tool name.
 * @returns A new tools object.
 */
export function applyAiToolDescriptions<TTools>(
  tools: TTools,
  descriptions: Record<string, ToolDescription>
): TTools {
  if (!isRecord(tools)) {
    return tools;
  }

  // `Object.fromEntries` keeps a tool named `__proto__` as an own property.
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const description = ownValue(descriptions, name);
      return [name, isRecord(tool) && description ? applyDescription(tool, description) : tool];
    })
  ) as TTools;
}

function applyDescription(tool: JsonObject, stored: ToolDescription): JsonObject {
  const patched: JsonObject = { ...tool };
  if (stored.description !== undefined) {
    patched.description = stored.description;
  }

  const schemaKey =
    'inputSchema' in tool ? 'inputSchema' : 'parameters' in tool ? 'parameters' : null;
  if (schemaKey && Object.keys(stored.parameters).length > 0) {
    const original = asSchema(tool[schemaKey] as Parameters<typeof asSchema>[0]);
    patched[schemaKey] = jsonSchema(
      async () =>
        mergeParameterDescriptions(
          (await original.jsonSchema) as JsonObject,
          stored.parameters
        ) as JSONSchema7,
      original.validate ? { validate: original.validate } : undefined
    );
  }

  return patched;
}

/**
 * Copies stored descriptions onto the matching top-level `properties` of
 * `schema`. Parameters not in the schema are ignored.
 */
export function mergeParameterDescriptions(
  schema: JsonObject,
  parameters: Record<string, string>
): JsonObject {
  if (!isRecord(schema.properties)) {
    return schema;
  }

  // `Object.fromEntries` keeps a property named `__proto__` as an own property.
  const properties = Object.fromEntries(
    Object.entries(schema.properties).map(([name, property]) => {
      const description = ownValue(parameters, name);
      return [
        name,
        isRecord(property) && description !== undefined ? { ...property, description } : property,
      ];
    })
  );

  return { ...schema, properties };
}

/** Reads an own property only, so names such as `constructor` don't match Object.prototype. */
function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
