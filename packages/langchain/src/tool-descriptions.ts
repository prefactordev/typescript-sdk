import { getLogger, type ToolDescription } from '@prefactor/core';

const logger = getLogger('tool-descriptions');

type JsonObject = Record<string, unknown>;

/**
 * Returns copies of LangChain tools with stored descriptions applied.
 *
 * Tools are matched by `name`. Only the tool's `description` and the
 * `description` of each top-level parameter are taken from the stored
 * descriptions. A Zod object schema is extended with described copies of
 * its fields, so validation, defaults and refinements still apply. This also
 * works through wrappers around the object, such as `.refine()` in Zod 3,
 * `.transform()`, `.optional()` and `.default()`, so `DynamicTool` gets the
 * description of its `input` parameter. A JSON schema gets the descriptions
 * on its `properties`. Anything without a stored description keeps the
 * description in code.
 *
 * When a tool's schema has no object that stored parameter descriptions can
 * be applied to without changing its validation, the tool keeps its schema
 * in code, still gets its stored tool description, and a warning is logged.
 * Entries that aren't LangChain tools, such as provider tool objects, are
 * returned unchanged.
 *
 * @param tools - LangChain tools, such as those made with `tool()`.
 * @param descriptions - Stored tool descriptions keyed by tool name.
 * @returns A new array of tools.
 */
export function applyLangChainToolDescriptions<TTools>(
  tools: TTools,
  descriptions: Record<string, ToolDescription>
): TTools {
  if (!Array.isArray(tools)) {
    if (Object.keys(descriptions).length > 0) {
      logger.warn(
        'Did not apply stored tool descriptions: tools(tools) takes an array of LangChain tools.'
      );
    }
    return tools;
  }

  return tools.map((tool: unknown) => {
    if (!isLangChainTool(tool)) {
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
    const described = describeParameters(tool.schema, stored.parameters);
    if (typeof described === 'string') {
      logger.warn(
        `Did not apply stored descriptions for parameters ${Object.keys(stored.parameters).join(', ')} of tool "${name}": ${described}`
      );
    } else {
      patched.schema = described.schema;
    }
  }

  return patched;
}

const NOT_AN_OBJECT = 'its schema is not a Zod object or a JSON object schema.';
const REFINEMENTS_NEED_SAFE_EXTEND =
  'its Zod object has refinements, and only Zod 4.1 or later can extend it without dropping them. Upgrade zod to 4.1 or later.';

/**
 * Returns the schema with stored parameter descriptions applied, or the
 * reason they can't be applied. Parameters not in the schema are ignored.
 */
function describeParameters(
  schema: unknown,
  parameters: Record<string, string>
): { schema: unknown } | string {
  if (isZodObject(schema)) {
    return describeZodObject(schema, parameters);
  }

  const inner = zodWrapped(schema);
  if (inner) {
    const described = describeParameters(inner.schema, parameters);
    return typeof described === 'string' ? described : { schema: inner.rebuild(described.schema) };
  }

  if (isRecord(schema) && !isZodSchema(schema) && isRecord(schema.properties)) {
    return { schema: mergeParameterDescriptions(schema, schema.properties, parameters) };
  }

  return NOT_AN_OBJECT;
}

function describeZodObject(
  schema: ZodObjectLike,
  parameters: Record<string, string>
): { schema: unknown } | string {
  const extension = Object.fromEntries(
    Object.entries(schema.shape).flatMap(([name, field]) => {
      const description = ownValue(parameters, name);
      return description !== undefined && isDescribable(field)
        ? [[name, field.describe(description)]]
        : [];
    })
  );
  // Zod 4 `extend` refuses to replace fields of a refined object, and Zod 4.0
  // has no `safeExtend` and drops the refinements instead.
  if (!schema.safeExtend && zodChecks(schema) > 0) {
    return REFINEMENTS_NEED_SAFE_EXTEND;
  }
  const extend = schema.safeExtend ?? schema.extend;
  return { schema: keepZodMeta(schema, extend.call(schema, extension)) };
}

/**
 * Finds the schema inside a Zod wrapper, such as an effect, pipe, optional
 * or default, with a function that rebuilds the same wrapper around a
 * replacement for it.
 */
function zodWrapped(
  schema: unknown
): { schema: unknown; rebuild: (inner: unknown) => unknown } | null {
  if (!isRecord(schema)) {
    return null;
  }

  // Zod 4 keeps its definition in `_zod.def` and copies it with `clone(def)`.
  if (isRecord(schema._zod)) {
    const def = schema._zod.def;
    const clone = schema.clone;
    if (!isRecord(def) || typeof clone !== 'function') {
      return null;
    }
    const key = def.type === 'pipe' ? 'in' : 'innerType';
    if (!isZodSchema(def[key])) {
      return null;
    }
    return {
      schema: def[key],
      rebuild: (inner) => keepZodMeta(schema, clone.call(schema, { ...def, [key]: inner })),
    };
  }

  // Zod 3 keeps its definition in `_def` and builds a copy with its constructor.
  const def = schema._def;
  if (!isRecord(def)) {
    return null;
  }
  const key =
    def.typeName === 'ZodEffects' ? 'schema' : def.typeName === 'ZodPipeline' ? 'in' : 'innerType';
  if (!isZodSchema(def[key])) {
    return null;
  }
  const ZodType = schema.constructor as new (def: JsonObject) => unknown;
  return { schema: def[key], rebuild: (inner) => new ZodType({ ...def, [key]: inner }) };
}

/** Zod 4 keeps `.describe()` and `.meta()` outside the schema, so copies lose them. */
function keepZodMeta(original: JsonObject | ZodObjectLike, copy: unknown): unknown {
  const meta = (original as { meta?: unknown }).meta;
  if (!('_zod' in original) || typeof meta !== 'function') {
    return copy;
  }
  const values = meta.call(original);
  const copyMeta = (copy as { meta?: unknown }).meta;
  return values && typeof copyMeta === 'function' ? copyMeta.call(copy, values) : copy;
}

function zodChecks(schema: unknown): number {
  const zod = (schema as { _zod?: { def?: { checks?: unknown } } })._zod;
  return Array.isArray(zod?.def?.checks) ? zod.def.checks.length : 0;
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
  // `Object.fromEntries` keeps a property named `__proto__` as an own property.
  const properties = Object.fromEntries(
    Object.entries(schemaProperties).map(([name, property]) => {
      const description = ownValue(parameters, name);
      return [
        name,
        isRecord(property) && description !== undefined ? { ...property, description } : property,
      ];
    })
  );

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

/** LangChain tools have a `name`, a `schema` and an `invoke` method; provider tool objects don't. */
function isLangChainTool(value: unknown): value is JsonObject & { name: string } {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    'schema' in value &&
    typeof value.invoke === 'function'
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
