// The manifests, the lock and the exact archive pins, before npm installs anything (ADR 0104).
// Usage: node scripts/check-install.ts
import { checkRepositoryLockfile, REGISTRY } from './check-lockfile.ts';
import { checkRepositoryManifests } from './check-manifests.ts';
import { isJsonObject, readJson, report, repositoryRoot, type JsonObject } from './lib/workspace.ts';

function canonicalIntegrity(value: unknown): boolean {
  if (typeof value !== 'string' || value.length !== 95 || !value.startsWith('sha512-')) {
    return false;
  }
  const encoded = value.slice(7);
  const bytes = Buffer.from(encoded, 'base64');
  return bytes.length === 64 && bytes.toString('base64') === encoded;
}

/** Additional checks on the entries of a v3 lock whose root dependencies match the manifest. */
export function checkPins(packages: JsonObject, workspaces: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const root = packages[''];
  const tools = isJsonObject(root) ? root['devDependencies'] : undefined;
  if (!isJsonObject(tools)) {
    return ['missing locked development tools'];
  }
  for (const [name, version] of Object.entries(tools)) {
    const entry = packages[`node_modules/${name}`];
    if (!isJsonObject(entry) || (entry['name'] ?? name) !== name || entry['version'] !== version || entry['link']) {
      problems.push(`expected the declared version of ${name} at the top of node_modules`);
    }
  }

  for (const [location, entry] of Object.entries(packages)) {
    if (!location || workspaces.has(location) || !isJsonObject(entry)) {
      continue;
    }
    const marker = 'node_modules/';
    const index = location.lastIndexOf(marker);
    if (index < 0 || (index !== 0 && location[index - 1] !== '/')) {
      problems.push(`${location} is neither a workspace nor an installed package`);
      continue;
    }
    const installed = location.slice(index + marker.length);
    if (entry['link'] === true) {
      const target = entry['resolved'];
      const workspace = typeof target === 'string' && workspaces.has(target) ? packages[target] : undefined;
      if (!isJsonObject(workspace) || workspace['name'] !== installed) {
        problems.push(`${location} must link to the workspace of that name`);
      }
      continue;
    }
    // The TypeScript 6 wrapper installs the compiler under an alias. npm records the original name separately.
    const name = entry['name'] ?? installed;
    const version = entry['version'];
    if (typeof name !== 'string' || typeof version !== 'string') {
      problems.push(`${location} must name a package and version`);
      continue;
    }
    const file = `${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
    if (entry['resolved'] !== `${REGISTRY}${name}/-/${file}`) {
      problems.push(`${location} must resolve to the registry archive of ${name}@${version}`);
    }
    if (!canonicalIntegrity(entry['integrity'])) {
      problems.push(`${location} needs exactly one canonical SHA-512 digest`);
    }
    if (entry['hasInstallScript'] === true) {
      const os = entry['os'];
      if (entry['optional'] !== true || !Array.isArray(os) || os.length !== 1 || os[0] !== 'darwin') {
        problems.push(`${location} must be optional and restricted to Darwin`);
      }
    }
  }
  return problems;
}

export function checkInstall(root: string): string[] {
  const manifests = checkRepositoryManifests(root);
  const problems = [...manifests.problems, ...checkRepositoryLockfile(root).problems];
  const lock = readJson(root, 'package-lock.json');
  const packages = lock.ok && isJsonObject(lock.value) ? lock.value['packages'] : undefined;
  if (isJsonObject(packages)) {
    problems.push(...checkPins(packages, new Set(manifests.packages)));
  }
  return problems;
}

if (import.meta.main) {
  report(checkInstall(repositoryRoot), 'the manifests, lock and archive pins agree');
}
