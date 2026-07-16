export type ClinicalUnit = 'L/min' | 'mg' | 'mmHg' | 'percent' | 'score';

export interface ClinicalQuantity<U extends ClinicalUnit = ClinicalUnit> {
  readonly value: number;
  readonly unit: U;
}

const ranges: Record<ClinicalUnit, readonly [number, number]> = {
  'L/min': [0, 15],
  mg: [0.001, 100_000],
  mmHg: [20, 350],
  percent: [0, 100],
  score: [0, 100],
};

export function clinicalQuantity<U extends ClinicalUnit>(
  value: number,
  unit: U,
): ClinicalQuantity<U> {
  const [minimum, maximum] = ranges[unit];
  if (!Number.isFinite(value) || value < minimum || value > maximum) {
    throw new RangeError(`${value} ${unit} is outside the controlled range ${minimum}-${maximum}.`);
  }
  return Object.freeze({ value, unit });
}
