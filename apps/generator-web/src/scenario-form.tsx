import type { JsonObject, JsonSchema, JsonValue } from './model.js';
import { label } from './model.js';

type JsonPath = readonly (number | string)[];

function isTechnicalField(path: JsonPath): boolean {
  const key = path.join('.');
  return (
    key === 'scenarioId' ||
    key === 'seed' ||
    key === 'patient.archetype' ||
    key === 'patient.clinicalDefinition' ||
    key === 'sourceProfile'
  );
}

function schemaLabel(value: string): string {
  return label(value).replace(/ Id$/, ' ID').replace(/ Pdf$/, ' PDF');
}

function resolveScenarioSchema(schema: JsonSchema, root: JsonSchema): JsonSchema {
  if (!schema.$ref?.startsWith('#/')) return schema;
  let current: unknown = root;
  for (const key of schema.$ref.slice(2).split('/')) {
    if (typeof current !== 'object' || current === null || !(key in current)) return schema;
    current = (current as Record<string, unknown>)[key];
  }
  return (current as JsonSchema | undefined) ?? schema;
}

function effectiveScenarioSchema(
  schema: JsonSchema,
  value: JsonValue | undefined,
  root: JsonSchema,
): JsonSchema {
  const resolved = resolveScenarioSchema(schema, root);
  if (!resolved.oneOf) return resolved;
  const matching = resolved.oneOf.find((option) => {
    const item = resolveScenarioSchema(option, root);
    if (item.const !== undefined) return value === item.const;
    if (item.type === 'array' && item.items?.const !== undefined) {
      return Array.isArray(value) && value.every((entry) => entry === item.items?.const);
    }
    if (item.type === 'array') return Array.isArray(value);
    if (item.type === 'object') return typeof value === 'object' && value !== null;
    return item.type === typeof value;
  });
  return resolveScenarioSchema(matching ?? resolved.oneOf[0] ?? resolved, root);
}

function schemaDefault(schema: JsonSchema, root: JsonSchema): JsonValue {
  const node = effectiveScenarioSchema(schema, undefined, root);
  if (node.default !== undefined) return structuredClone(node.default);
  if (node.const !== undefined) return node.const;
  if (node.enum?.[0] !== undefined) return node.enum[0];
  if (node.type === 'object') {
    const value: Record<string, JsonValue> = {};
    for (const key of node.required ?? []) {
      const property = node.properties?.[key];
      if (property) value[key] = schemaDefault(property, root);
    }
    return value;
  }
  if (node.type === 'array') return [];
  if (node.type === 'integer' || node.type === 'number') return node.minimum ?? 0;
  if (node.type === 'boolean') return false;
  return '';
}

function updateAtPath(
  value: JsonValue,
  path: JsonPath,
  nextValue: JsonValue,
  remove = false,
): JsonValue {
  if (path.length === 0) return nextValue;
  const [head, ...tail] = path;
  if (Array.isArray(value)) {
    const copy = [...value];
    const index = Number(head);
    if (remove && tail.length === 0) copy.splice(index, 1);
    else copy[index] = updateAtPath(copy[index] ?? null, tail, nextValue, remove);
    return copy;
  }
  const copy: Record<string, JsonValue> = {};
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value as JsonObject)) {
      if (entry !== undefined) copy[key] = entry;
    }
  }
  const key = String(head);
  if (remove && tail.length === 0) delete copy[key];
  else copy[key] = updateAtPath(copy[key] ?? null, tail, nextValue, remove);
  return copy;
}

interface ScenarioFieldProps {
  readonly fieldKey: string;
  readonly onUpdate: (path: JsonPath, value: JsonValue, remove?: boolean) => void;
  readonly path: JsonPath;
  readonly required: boolean;
  readonly root: JsonSchema;
  readonly schema: JsonSchema;
  readonly value: JsonValue | undefined;
}

function ScenarioField({
  fieldKey,
  onUpdate,
  path,
  required,
  root,
  schema,
  value,
}: ScenarioFieldProps): React.JSX.Element {
  if (isTechnicalField(path)) return <></>;
  const node = effectiveScenarioSchema(schema, value, root);
  const wide = node.type === 'object' || node.type === 'array';
  if (!required && value === undefined) {
    return (
      <div className={`field${wide ? ' wide' : ''}`}>
        <div className="schema-optional">
          <span>{schemaLabel(fieldKey)} is optional.</span>
          <button
            className="schema-add"
            type="button"
            onClick={() => onUpdate(path, schemaDefault(node, root))}
          >
            Add
          </button>
        </div>
      </div>
    );
  }
  if (node.type === 'object') {
    const objectValue =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? (value as JsonObject)
        : {};
    return (
      <div className="field wide">
        <fieldset className="schema-group">
          <legend>{schemaLabel(fieldKey)}</legend>
          <div className="schema-fields">
            {Object.entries(node.properties ?? {}).map(([childKey, childSchema]) => (
              <ScenarioField
                key={childKey}
                fieldKey={childKey}
                onUpdate={onUpdate}
                path={[...path, childKey]}
                required={(node.required ?? []).includes(childKey)}
                root={root}
                schema={childSchema}
                value={objectValue[childKey]}
              />
            ))}
          </div>
        </fieldset>
      </div>
    );
  }
  if (node.type === 'array') {
    const arrayValue = Array.isArray(value) ? value : [];
    const itemSchema = effectiveScenarioSchema(node.items ?? {}, undefined, root);
    if (itemSchema.enum) {
      return (
        <div className="field wide">
          <label>{schemaLabel(fieldKey)}</label>
          <select
            multiple
            size={Math.min(12, Math.max(4, itemSchema.enum.length))}
            value={arrayValue.map(String)}
            onChange={(event) =>
              onUpdate(
                path,
                [...event.currentTarget.selectedOptions].map((option) => {
                  return (
                    itemSchema.enum?.find((choice) => String(choice) === option.value) ??
                    option.value
                  );
                }),
              )
            }
          >
            {itemSchema.enum.map((choice) => (
              <option key={String(choice)} value={String(choice)}>
                {schemaLabel(String(choice))}
              </option>
            ))}
          </select>
        </div>
      );
    }
    return (
      <div className="field wide">
        <label>{schemaLabel(fieldKey)}</label>
        <div>
          {arrayValue.map((itemValue, index) => (
            <div className="schema-array-item" key={`${fieldKey}-${index}`}>
              <div className="schema-array-head">
                <h4>
                  {schemaLabel(fieldKey)} {index + 1}
                </h4>
                <button
                  className="schema-remove"
                  type="button"
                  onClick={() => onUpdate([...path, index], null, true)}
                >
                  Remove
                </button>
              </div>
              <ScenarioField
                fieldKey="Value"
                onUpdate={onUpdate}
                path={[...path, index]}
                required
                root={root}
                schema={itemSchema}
                value={itemValue}
              />
            </div>
          ))}
        </div>
        <button
          className="schema-add"
          type="button"
          onClick={() => onUpdate(path, [...arrayValue, schemaDefault(itemSchema, root)])}
        >
          Add {schemaLabel(fieldKey).replace(/s$/, '')}
        </button>
      </div>
    );
  }

  const caption = `${schemaLabel(fieldKey)}${required ? '' : ' (optional)'}`;
  if (node.const !== undefined) {
    return (
      <div className="field">
        <label>{caption}</label>
        <div className="schema-constant">{String(node.const)}</div>
      </div>
    );
  }
  if (node.enum) {
    return (
      <div className="field">
        <label>{caption}</label>
        {node.description ? <div className="schema-help">{node.description}</div> : null}
        <select
          value={String(value ?? '')}
          onChange={(event) => {
            const next =
              node.enum?.find((choice) => String(choice) === event.currentTarget.value) ??
              event.currentTarget.value;
            onUpdate(path, next);
          }}
        >
          {node.enum.map((choice) => (
            <option key={String(choice)} value={String(choice)}>
              {schemaLabel(String(choice))}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (node.type === 'boolean') {
    return (
      <div className="field">
        <label>{caption}</label>
        {node.description ? <div className="schema-help">{node.description}</div> : null}
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(event) => onUpdate(path, event.currentTarget.checked)}
        />
      </div>
    );
  }
  const textValue = value === null || value === undefined ? '' : String(value);
  const setTextValue = (raw: string): void => {
    if (node.type === 'integer') onUpdate(path, Number.parseInt(raw, 10));
    else if (node.type === 'number') onUpdate(path, Number(raw));
    else onUpdate(path, raw);
  };
  const textarea = node.type === 'string' && (node.maxLength ?? 0) > 300;
  return (
    <div className="field">
      <label>{caption}</label>
      {node.description ? <div className="schema-help">{node.description}</div> : null}
      {textarea ? (
        <textarea value={textValue} onChange={(event) => setTextValue(event.currentTarget.value)} />
      ) : (
        <input
          type={
            node.type === 'integer' || node.type === 'number'
              ? 'number'
              : node.format === 'date'
                ? 'date'
                : 'text'
          }
          min={node.minimum}
          max={node.maximum}
          value={textValue}
          onChange={(event) => setTextValue(event.currentTarget.value)}
        />
      )}
    </div>
  );
}

export interface ScenarioFormProps {
  readonly onChange: (value: JsonValue) => void;
  readonly schema: JsonSchema;
  readonly value: JsonValue;
}

export function ScenarioForm({ onChange, schema, value }: ScenarioFormProps): React.JSX.Element {
  const onUpdate = (path: JsonPath, next: JsonValue, remove = false): void => {
    onChange(updateAtPath(value, path, next, remove));
  };
  return (
    <div className="scenario-form" aria-label="Schema-driven scenario form">
      <ScenarioField
        fieldKey="Scenario"
        onUpdate={onUpdate}
        path={[]}
        required
        root={schema}
        schema={schema}
        value={value}
      />
    </div>
  );
}
