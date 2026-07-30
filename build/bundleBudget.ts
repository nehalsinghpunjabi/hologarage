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

/**
 * Attributes a module to its owning npm package, or to the application.
 *
 * PERFORMANCE_BUDGET §15 lists "audit every dependency" as the first optimization step for
 * B-18. Doing that requires knowing which package is actually costing what, and a treemap is
 * awkward to read from a terminal — so the breakdown is printed alongside the budget it informs.
 */
function packageOf(moduleId: string): string {
  const marker = moduleId.lastIndexOf('node_modules/');
  if (marker === -1) return '(application)';

  const segments = moduleId.slice(marker + 'node_modules/'.length).split('/');
  const [first, second] = segments;
  if (first === undefined) return '(unknown)';
  return first.startsWith('@') && second !== undefined ? `${first}/${second}` : first;
}

function reportPackages(
  chunk: { modules: Record<string, { renderedLength: number }> },
  log: (message: string) => void,
): void {
  const totals = new Map<string, number>();
  for (const [moduleId, module] of Object.entries(chunk.modules)) {
    const name = packageOf(moduleId);
    totals.set(name, (totals.get(name) ?? 0) + module.renderedLength);
  }

  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const lines = ranked.map(([name, bytes]) => `  ${formatKiB(bytes).padStart(11)}  ${name}`);
  log(`Largest contributors, minified pre-gzip\n${lines.join('\n')}`);
}

export function bundleBudget({ verbose = false }: { verbose?: boolean } = {}): Plugin {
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
      if (verbose) {
        for (const item of Object.values(bundle)) {
          if (item.type === 'chunk' && item.isEntry) {
            reportPackages(item, (line) => {
              this.info(line);
            });
          }
        }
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
