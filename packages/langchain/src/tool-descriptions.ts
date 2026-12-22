import type { ToolDescription } from '@prefactor/core';

type JsonObject = Record<string, unknown>;

/**
 * Returns copies of LangChain tools with stored descriptions applied.
 *
 * Tools are matched by `name`. Only the tool's `description` and the
 * `description` of each top-level parameter are taken from the stored
 * descriptions. A Zod object schema is extended with described copies of
 * its fields, so validation, defaults and refinements still apply. A JSON
 * schema gets the descriptions on its `properties`. Anything without a stored
 * description keeps the description in code.
 *
 * @param tools - LangChain tools, such as those made with `tool()`.
 * @param descriptions - Stored tool descriptions keyed by tool name.
 * @returns A new array of tools.
 * @throws {Error} When a tool has stored parameter descriptions but its schema is neither a Zod object nor a JSON object schema.
 */
export function applyLangChainToolDescriptions<TTools>(
  tools: TTools,
  descriptions: Record<string, ToolDescription>
): TTools {
  if (!Array.isArray(tools)) {
    return tools;
  }

  return tools.map((tool: unknown) => {
    if (!isRecord(tool) || typeof tool.name !== 'string') {
      return tool;
    }
    const description = ownValue(descriptions, tool.name);
    return description ? applyDescription(tool, tool.name, description) : tool;
  }) as TTools;
}

function applyDescription(tool: JsonObject, name: string, stored: ToolDescription): JsonObject {
  // Keep the prototype so the copy is still a StructuredTool with the same behaviour.
  const patched = Object.create(
    Object.getPrototypeOf(tool),
    Object.getOwnPropertyDescriptors(tool)
  ) as JsonObject;
  if (stored.description !== undefined) {
    patched.description = stored.description;
  }
  if (Object.keys(stored.parameters).length > 0) {
    patched.schema = describeParameters(tool.schema, name, stored.parameters);
  }

  return patched;
}

function describeParameters(
  schema: unknown,
  toolName: string,
  parameters: Record<string, string>
): unknown {
  if (isZodObject(schema)) {
    const extension: JsonObject = {};
    for (const [name, field] of Object.entries(schema.shape)) {
      const description = ownValue(parameters, name);
      if (description !== undefined && isDescribable(field)) {
        extension[name] = field.describe(description);
      }
    }
    // Zod 4 `extend` refuses to replace fields of a refined object; `safeExtend` keeps the refinements.
    const extend = schema.safeExtend ?? schema.extend;
    return extend.call(schema, extension);
  }

  if (isRecord(schema) && !isZodSchema(schema) && isRecord(schema.properties)) {
    return mergeParameterDescriptions(schema, schema.properties, parameters);
  }

  throw new Error(
    `Cannot apply stored parameter descriptions to tool "${toolName}": its schema is not a Zod object or a JSON object schema.`
  );
}

/**
 * Copies stored descriptions onto the matching top-level `properties` of a
 * JSON schema. Parameters not in the schema are ignored.
 */
function mergeParameterDescriptions(
  schema: JsonObject,
  schemaProperties: JsonObject,
  parameters: Record<string, string>
): JsonObject {
  const properties: JsonObject = {};
  for (const [name, property] of Object.entries(schemaProperties)) {
    const description = ownValue(parameters, name);
    properties[name] =
      isRecord(property) && description !== undefined ? { ...property, description } : property;
  }

  return { ...schema, properties };
}

type ZodObjectLike = {
  shape: JsonObject;
  extend: (shape: JsonObject) => unknown;
  safeExtend?: (shape: JsonObject) => unknown;
};

/** Zod 3 and Zod 4 object schemas both have `shape` and `extend`. */
function isZodObject(value: unknown): value is ZodObjectLike {
  return (
    isZodSchema(value) &&
    isRecord((value as { shape?: unknown }).shape) &&
    typeof (value as { extend?: unknown }).extend === 'function'
  );
}

function isZodSchema(value: unknown): boolean {
  return isRecord(value) && ('_zod' in value || '_def' in value);
}

function isDescribable(value: unknown): value is { describe: (description: string) => unknown } {
  return isRecord(value) && typeof value.describe === 'function';
}

/** Reads an own property only, so names such as `constructor` don't match Object.prototype. */
function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
