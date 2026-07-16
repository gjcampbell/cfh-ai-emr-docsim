import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

const root = process.cwd();
const scanRoots = ['apps', 'packages', 'catalogs', 'fixtures', 'prompts', 'config', 'agent'];

async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return filesBelow(full);
      return entry.isFile() && /\.(?:json|md|ts|yaml|yml)$/.test(entry.name) ? [full] : [];
    }),
  );
  return groups.flat();
}

const files = (
  await Promise.all(scanRoots.map((directory) => filesBelow(path.join(root, directory))))
).flat();
const findings = [];
for (const file of files) {
  const content = await readFile(file, 'utf8');
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(content)) findings.push(`${file}: SSN-shaped value`);
  if (/\b\d{10}\b/.test(content) && !file.endsWith('hh-heart-failure.yaml')) {
    findings.push(`${file}: production-shaped 10-digit identifier`);
  }
  const emails = content.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  for (const email of emails) {
    if (!email.toLowerCase().endsWith('.example'))
      findings.push(`${file}: non-example email ${email}`);
  }
  if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content)) {
    findings.push(`${file}: private key material`);
  }
}

const fixtureFiles = files.filter(
  (file) =>
    file.includes(`${path.sep}fixtures${path.sep}cases${path.sep}`) && /\.ya?ml$/.test(file),
);
for (const fixtureFile of fixtureFiles) {
  const fixtureValue = parseYaml(await readFile(fixtureFile, 'utf8'));
  if (fixtureValue?.dataClassification !== 'synthetic')
    findings.push(`${fixtureFile}: scenario lacks synthetic marker`);
  if (fixtureValue?.outputs?.pdf?.watermark !== 'SYNTHETIC - NOT FOR CLINICAL USE')
    findings.push(`${fixtureFile}: scenario lacks required watermark`);
}
if (findings.length) throw new Error(`Synthetic-data guardrail failures:\n${findings.join('\n')}`);

process.stdout.write(
  `Synthetic-data guardrails passed across ${files.length} maintained text artifacts.\n`,
);
