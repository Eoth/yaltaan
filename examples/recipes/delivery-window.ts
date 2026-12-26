import { createRequire } from 'node:module';
import { ordered, type Rule } from '@yaltaan/rules';

// For a dispatcher running Signal Forms in Node, without the browser declarations.
const {
  validateRules,
}: {
  validateRules: (path: unknown, rules: readonly Rule[], options: { format: () => string }) => void;
} = createRequire(import.meta.url)('@yaltaan/angular');

/** Pass as the schema of a delivery window with two local times in HH:mm on the same day. */
export function deliveryWindow(path: unknown): void {
  validateRules(path, [ordered(['start'], ['end'], { strict: true })], { format: () => 'Choose a later end time.' });
}
