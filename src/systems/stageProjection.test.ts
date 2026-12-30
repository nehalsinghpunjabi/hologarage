import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { clampToView, projectImageToScene, type Stage } from './stageProjection';

function stage(viewAspect: number, feedAspect = 16 / 9): Stage {
  const camera = new PerspectiveCamera(38, viewAspect, 0.05, 40);
  camera.position.set(0, 1, 1.7);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return { camera, feedAspect };
}

/** Where a scene point lands on screen, as a fraction from the top left. */
function onScreen({ camera }: Stage, point: Vector3): [number, number] {
  const ndc = point.clone().project(camera!);
  return [(ndc.x + 1) / 2, (1 - ndc.y) / 2];
}

/** Where CSS `object-fit: cover` plus the mirror puts an image point, independently derived. */
function coverPosition(imageX: number, imageY: number, view: number, feed: number) {
  const scale = Math.max(view / feed, 1);
  const [width, height] = [feed * scale, scale];
  return [0.5 + ((0.5 - imageX) * width) / view, 0.5 + (imageY - 0.5) * height] as const;
}

describe('projectImageToScene', () => {
  for (const [name, view] of [
    ['widescreen', 16 / 9],
    ['ultrawide', 21 / 9],
    ['portrait phone', 9 / 19.5],
  ] as const) {
    it(`lands on the same pixel as the feed — ${name}`, () => {
      const s = stage(view);
      for (const [x, y] of [
        [0.5, 0.5],
        [0.42, 0.7],
        [0.55, 0.2],
      ] as const) {
        const [sx, sy] = onScreen(s, projectImageToScene(s, x, y, new Vector3()));
        const [ex, ey] = coverPosition(x, y, view, 16 / 9);
        expect(sx).toBeCloseTo(ex, 5);
        expect(sy).toBeCloseTo(ey, 5);
      }
    });
  }

  it('keeps the whole object in frame at any window shape', () => {
    for (const view of [16 / 9, 9 / 16]) {
      const s = stage(view);
      const point = new Vector3(-9, 9, 0.2);
      clampToView(s, point, 0.19, 0.1);
      expect(onScreen(s, point.clone().add(new Vector3(-0.19, 0, 0)))[0]).toBeCloseTo(0, 5);
      expect(onScreen(s, point.clone().add(new Vector3(0, 0.1, 0)))[1]).toBeCloseTo(0, 5);
      expect(point.z).toBe(0.2);
    }
  });

  it('centres an object too wide for the window', () => {
    const s = stage(0.2);
    const point = new Vector3(-9, 1, 0.2);
    clampToView(s, point, 0.19, 0.1);
    expect(point.x).toBe(0);
  });
});
