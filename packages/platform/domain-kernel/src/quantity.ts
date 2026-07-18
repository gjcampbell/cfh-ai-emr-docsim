export type ClinicalUnit =
  'L/min' | 'bpm' | 'breaths/min' | 'degF' | 'lb' | 'mg' | 'mmHg' | 'percent' | 'score';

export interface ClinicalQuantity<U extends ClinicalUnit = ClinicalUnit> {
  readonly value: number;
  readonly unit: U;
}

const ranges: Record<ClinicalUnit, readonly [number, number]> = {
  'L/min': [0, 15],
  bpm: [20, 250],
  'breaths/min': [4, 80],
  degF: [85, 115],
  lb: [1, 1_500],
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
