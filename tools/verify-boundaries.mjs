import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();

async function filesBelow(directory, predicate) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(directory, entry.name);
      if (
        entry.isDirectory() &&
        !['.nx', 'dist', 'node_modules', 'output', 'tmp'].includes(entry.name)
      )
        return filesBelow(full, predicate);
      return entry.isFile() && predicate(full) ? [full] : [];
    }),
  );
  return groups.flat();
}

const packageFiles = (await filesBelow(root, (file) => file.endsWith('package.json'))).filter(
  (file) => !file.includes(`${path.sep}node_modules${path.sep}`),
);
const packages = new Map();
for (const packageFile of packageFiles) {
  const directory = path.dirname(packageFile);
  if (directory === root) continue;
  const manifestPath = path.join(directory, 'agent.package.json');
  const descriptor = JSON.parse(await readFile(packageFile, 'utf8'));
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!manifest.purpose || !manifest.boundedContext || !Array.isArray(manifest.publicEntryPoints)) {
    throw new Error(`Invalid agent package manifest: ${manifestPath}`);
  }
  packages.set(descriptor.name, {
    directory,
    dependencies: Object.keys({ ...descriptor.dependencies, ...descriptor.devDependencies }).filter(
      (name) => name.startsWith('@synthetic-emr/'),
    ),
  });
}

for (const [name, descriptor] of packages) {
  const normalized = descriptor.directory.replaceAll('\\', '/');
  for (const dependency of descriptor.dependencies) {
    const target = packages.get(dependency);
    if (!target) throw new Error(`${name} references missing workspace dependency ${dependency}.`);
    const targetPath = target.directory.replaceAll('\\', '/');
    if (
      (normalized.includes('/packages/platform/') || normalized.includes('/packages/contexts/')) &&
      targetPath.includes('/packages/providers/')
    ) {
      throw new Error(`Forbidden provider dependency: ${name} -> ${dependency}.`);
    }
    if (
      normalized.includes('/packages/provider-sdk/') &&
      targetPath.includes('/packages/providers/')
    ) {
      throw new Error(`Provider SDK may not depend on implementation ${dependency}.`);
    }
  }
}

const visiting = new Set();
const visited = new Set();
function visit(name, trail = []) {
  if (visiting.has(name))
    throw new Error(`Workspace dependency cycle: ${[...trail, name].join(' -> ')}`);
  if (visited.has(name)) return;
  visiting.add(name);
  for (const dependency of packages.get(name)?.dependencies ?? [])
    visit(dependency, [...trail, name]);
  visiting.delete(name);
  visited.add(name);
}
for (const name of packages.keys()) visit(name);

const contextSources = await filesBelow(path.join(root, 'packages', 'contexts'), (file) =>
  file.endsWith('.ts'),
);
for (const source of contextSources) {
  const content = await readFile(source, 'utf8');
  if (/from\s+['"]@synthetic-emr\/(?:ai-|render-|artifact-store)/.test(content)) {
    throw new Error(`Context imports provider implementation: ${source}`);
  }
  if (/from\s+['"](?:playwright|node:child_process)/.test(content)) {
    throw new Error(`Context imports infrastructure library: ${source}`);
  }
}

for (const descriptor of packages.values()) {
  for (const forbidden of ['utils', 'helpers']) {
    try {
      const entries = await readdir(path.join(descriptor.directory, 'src', forbidden));
      if (entries.length >= 0) throw new Error(`Forbidden dumping-ground directory: ${forbidden}`);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Forbidden')) throw error;
    }
  }
}

process.stdout.write(
  `Verified ${packages.size} package manifests, dependency directions, and an acyclic workspace graph.\n`,
);
