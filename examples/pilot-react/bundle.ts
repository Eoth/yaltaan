import path from 'node:path';
import { bundleScenario, type Bundle } from '../../scripts/lib/bundle.ts';
import { PackageIndex } from '../../scripts/lib/packages.ts';

export const nativePage = 'examples/pilot-react/tanstack-page.ts';
export const libraryPage = 'examples/pilot-react/library-page.ts';

export async function reactBundles(root: string, entry: string): Promise<Bundle[]> {
  // Rollup cannot read the CommonJS shim of useSelector. Neither page calls that hook. Refuse a surviving import.
  const shim = 'use-sync-external-store/shim/with-selector';
  const bundles = await bundleScenario({
    root,
    entry: path.resolve(root, entry),
    external: ['react', 'react-dom'],
    externalExact: [shim],
    define: { 'process.env.NODE_ENV': '"production"' },
    packages: new PackageIndex(),
  });
  for (const bundle of bundles) {
    if (bundle.code.includes(shim)) throw new Error(`${entry} needs the selector shim bundled`);
  }
  return bundles;
}
