import type { ProprietaryExportAuthorization } from '@synthetic-emr/contracts';

const allowed = new Set<ProprietaryExportAuthorization['authorityType']>([
  'customer-authorized-export-and-dictionary',
  'licensed-sdk-or-specification',
  'public-api-specification',
  'public-ehi-export-specification',
]);

export function assertProprietaryExportAuthorized(
  authorization: ProprietaryExportAuthorization,
  adapterId: string,
  at: string,
): void {
  if (!allowed.has(authorization.authorityType)) {
    throw new Error(`Unsupported proprietary export authority: ${authorization.authorityType}.`);
  }
  if (authorization.adapterId !== adapterId) {
    throw new Error(
      `Proprietary export authorization is for ${authorization.adapterId}, not ${adapterId}.`,
    );
  }
  if (authorization.sourceArtifactIds.length === 0) {
    throw new Error('Proprietary export authorization requires a versioned authority artifact.');
  }
  if (Date.parse(authorization.authorizedAt) > Date.parse(at)) {
    throw new Error('Proprietary export authorization is not yet effective.');
  }
  if (authorization.expiresAt && Date.parse(authorization.expiresAt) < Date.parse(at)) {
    throw new Error('Proprietary export authorization has expired.');
  }
}
