import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { SchemaRegistry } from '@synthetic-emr/schema-registry';

import { ScenarioCompiler } from './scenario-compiler.js';

const repositoryRoot = path.resolve(import.meta.dirname, '../../../..');

describe('ScenarioCompiler', () => {
  it('compiles the controlled fixture with deterministic obligations and sub-seeds', async () => {
    const fixture = parseYaml(
      await readFile(path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure.yaml'), 'utf8'),
    );
    const compiler = new ScenarioCompiler(await SchemaRegistry.load(repositoryRoot));
    const first = compiler.compile(fixture);
    const second = compiler.compile(fixture);
    expect(first).toEqual(second);
    expect(first.documentObligations).toHaveLength(4);
    expect(first.variants).toHaveLength(6);
    expect(Object.keys(first.stageSubseeds)).toContain('record-mutate');

    const invalidMapping = {
      ...fixture,
      mistakes: fixture.mistakes.map((mistake: { targetRule: string }) =>
        mistake.targetRule === 'MED-001'
          ? { ...mistake, mutation: 'document-treatment-without-active-order' }
          : mistake,
      ),
    };
    expect(() => compiler.compile(invalidMapping)).toThrow('MED-001 requires mutation');
  });
});
