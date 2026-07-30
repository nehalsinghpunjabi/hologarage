import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { BUNDLE_BUDGETS, classify, type Budget } from '../src/config/performance.config';

/**
 * Build-time enforcement of B-18.
 *
 * Sizes are measured on the emitted (minified) chunk code, gzipped — the figure that actually
 * reaches the browser. A `failure` breach fails the build rather than printing a warning nobody
 * reads, which is the whole point of making the budget a build artefact instead of a document.
 */

const KIB = 1024;

function formatKiB(bytes: number): string {
  return `${(bytes / KIB).toFixed(1)} KiB`;
}

/** Chunks are matched to budgets by name so lazily-split bundles are checked independently. */
function budgetFor(chunkName: string, isEntry: boolean): { label: string; budget: Budget } | null {
  if (isEntry) return { label: 'entry', budget: BUNDLE_BUDGETS.entry };
  if (chunkName.includes('tracking')) return { label: 'tracking', budget: BUNDLE_BUDGETS.tracking };
  if (chunkName.includes('vehicle')) return { label: 'vehicle', budget: BUNDLE_BUDGETS.vehicle };
  return null;
}

export function bundleBudget(): Plugin {
  return {
    name: 'hologarage:bundle-budget',
    apply: 'build',
    generateBundle(_options, bundle) {
      const failures: string[] = [];
      const warnings: string[] = [];
      const report: string[] = [];

      for (const item of Object.values(bundle)) {
        if (item.type !== 'chunk') continue;

        const match = budgetFor(item.name, item.isEntry);
        if (match === null) continue;

        const gzipped = gzipSync(Buffer.from(item.code)).length;
        const status = classify(gzipped, match.budget);
        const line =
          `  ${match.label.padEnd(9)} ${formatKiB(gzipped).padStart(11)}` +
          `  (target ${formatKiB(match.budget.target)}, failure ${formatKiB(match.budget.failure)})`;

        report.push(line);
        if (status === 'failure') {
          failures.push(
            `${match.label} chunk "${item.fileName}" is ${formatKiB(gzipped)} gzipped, ` +
              `over the B-18 failure threshold of ${formatKiB(match.budget.failure)}`,
          );
        } else if (status === 'warning') {
          warnings.push(
            `${match.label} chunk "${item.fileName}" is ${formatKiB(gzipped)} gzipped, ` +
              `over the B-18 warning threshold of ${formatKiB(match.budget.warning)}`,
          );
        }
      }

      if (report.length > 0) {
        this.info(`B-18 bundle budget (gzipped)\n${report.join('\n')}`);
      }
      for (const warning of warnings) {
        this.warn(warning);
      }
      if (failures.length > 0) {
        this.error(`B-18 bundle budget exceeded:\n  - ${failures.join('\n  - ')}`);
      }
    },
  };
}
