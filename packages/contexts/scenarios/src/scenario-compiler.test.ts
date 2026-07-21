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
    expect(first.variants).toEqual(['base']);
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

  it('expands a controlled occurrence schedule without changing unscheduled defaults', async () => {
    const fixture = parseYaml(
      await readFile(
        path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure-longitudinal.yaml'),
        'utf8',
      ),
    );
    const compiler = new ScenarioCompiler(await SchemaRegistry.load(repositoryRoot));
    const plan = compiler.compile(fixture);

    expect(plan.documentObligations).toHaveLength(37);
    expect(
      plan.documentObligations.filter(
        (obligation) => obligation.documentType === 'oasis-e2-assessment',
      ),
    ).toMatchObject([
      { occurrenceId: 'oasis-start-01', occurrenceSequence: 1, eventType: 'initial' },
      {
        occurrenceId: 'oasis-roc-01',
        occurrenceSequence: 2,
        eventType: 'resumption-of-care',
      },
      {
        occurrenceId: 'oasis-update-01',
        occurrenceSequence: 3,
        eventType: 'assessment-update',
      },
    ]);
    expect(
      plan.documentObligations.filter((obligation) => obligation.documentType === 'rn-visit-note'),
    ).toHaveLength(4);
    expect(
      plan.documentObligations.find((obligation) => obligation.documentType === 'referral-intake'),
    ).toMatchObject({ occurrenceId: 'default', occurrenceSequence: 1, eventType: 'initial' });
    expect(new Set(plan.documentObligations.map((item) => item.obligationId)).size).toBe(37);
  });

  it('rejects duplicate occurrence identities and incompatible event types', async () => {
    const fixture = parseYaml(
      await readFile(
        path.join(repositoryRoot, 'fixtures/cases/hh-heart-failure-longitudinal.yaml'),
        'utf8',
      ),
    );
    const compiler = new ScenarioCompiler(await SchemaRegistry.load(repositoryRoot));
    const [first, second, ...rest] = fixture.documents.occurrences;
    expect(() =>
      compiler.compile({
        ...fixture,
        documents: {
          ...fixture.documents,
          occurrences: [first, { ...second, occurrenceId: first.occurrenceId }, ...rest],
        },
      }),
    ).toThrow('occurrenceId must be unique');
    expect(() =>
      compiler.compile({
        ...fixture,
        documents: {
          ...fixture.documents,
          occurrences: [{ ...first, eventType: 'closure' }, second, ...rest],
        },
      }),
    ).toThrow('does not support event type closure');
  });
});
