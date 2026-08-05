import { Box3, type Object3D } from 'three';
import { PART_PATTERNS } from '../config/vehicle.config';
import type { PartId } from '../types/vehicle';

/**
 * Resolves asset nodes to parts by configured name pattern (FR-AST-5, G-4).
 *
 * ## One traversal, each node claimed once
 *
 * Patterns are ordered most-specific-first and a node that matches is removed from
 * consideration, so a broad pattern later in the list cannot steal a node an earlier one already
 * took — `body` matching `/body/` must not swallow `bodyPaint` if a narrower rule wanted it.
 *
 * ## Why matching is by name and not by geometry
 *
 * Geometric heuristics look attractive until they are wrong, and a mis-assigned part fails
 * silently: the door gesture rotates a fender, or a wheel spins the chassis. Names are explicit,
 * inspectable, and configurable per model. Where a source asset lacks semantic names, the
 * offline adapter creates them (`build/adaptVehicle.mjs`) — a step a human can review — rather
 * than guessing at load time.
 */

export interface ResolvedPart {
  readonly id: PartId;
  readonly node: Object3D;
}

export interface ResolutionResult {
  readonly resolved: readonly ResolvedPart[];
  readonly missing: readonly PartId[];
  /** Nodes that matched a pattern already claimed by another node, for diagnostics. */
  readonly duplicates: readonly { readonly id: PartId; readonly name: string }[];
}

export function resolveParts(root: Object3D): ResolutionResult {
  const candidates: Object3D[] = [];
  root.traverse((node) => {
    if (node.name.length > 0) candidates.push(node);
  });

  const claimedNodes = new Set<Object3D>();
  const resolved: ResolvedPart[] = [];
  const takenIds = new Set<PartId>();
  const duplicates: { id: PartId; name: string }[] = [];

  for (const [id, pattern] of PART_PATTERNS) {
    if (takenIds.has(id)) continue;

    for (const node of candidates) {
      if (claimedNodes.has(node)) continue;
      if (!pattern.test(node.name)) continue;

      /* A part claimed by an ancestor should not also be claimed by its child — otherwise a
         wheel group and one of its 136 fragments would both register. */
      if (hasClaimedAncestor(node, claimedNodes)) continue;

      resolved.push({ id, node });
      takenIds.add(id);
      claimNode(node, claimedNodes);
      break;
    }
  }

  /* Second pass purely for reporting: nodes that would have matched a taken id. */
  for (const [id, pattern] of PART_PATTERNS) {
    if (!takenIds.has(id)) continue;
    for (const node of candidates) {
      if (claimedNodes.has(node)) continue;
      if (pattern.test(node.name) && !hasClaimedAncestor(node, claimedNodes)) {
        duplicates.push({ id, name: node.name });
      }
    }
  }

  const allIds = new Set(PART_PATTERNS.map(([id]) => id));
  const missing = [...allIds].filter((id) => !takenIds.has(id));

  return { resolved, missing, duplicates };
}

function claimNode(node: Object3D, claimed: Set<Object3D>): void {
  claimed.add(node);
  node.traverse((child) => claimed.add(child));
}

function hasClaimedAncestor(node: Object3D, claimed: Set<Object3D>): boolean {
  let parent = node.parent;
  while (parent !== null) {
    if (claimed.has(parent)) return true;
    parent = parent.parent;
  }
  return false;
}

/** Local-space bounds of a node's subtree. Reused for pivots, proxies and hinge derivation. */
export function boundsOf(node: Object3D, target = new Box3()): Box3 {
  target.setFromObject(node, true);
  return target;
}
