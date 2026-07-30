import { describe, expect, it, vi } from 'vitest';
import { DisposalRegistry } from './disposal';

describe('DisposalRegistry', () => {
  it('disposes in reverse registration order', () => {
    const order: string[] = [];
    const registry = new DisposalRegistry('test');

    registry.addFn(() => order.push('first'), 'first');
    registry.addFn(() => order.push('second'), 'second');
    registry.addFn(() => order.push('third'), 'third');

    registry.dispose();

    /* Construction order is dependency order, so reversing it is the correct teardown order:
       a renderer must outlive the targets that reference it. */
    expect(order).toEqual(['third', 'second', 'first']);
  });

  it('continues after a failure and reports it', () => {
    const registry = new DisposalRegistry('test');
    const after = vi.fn();

    registry.addFn(after, 'survivor');
    registry.addFn(() => {
      throw new Error('boom');
    }, 'thrower');

    const failures = registry.dispose();

    expect(after).toHaveBeenCalledOnce();
    expect(failures).toHaveLength(1);
    expect(failures[0]?.label).toBe('thrower');
  });

  it('is idempotent', () => {
    const registry = new DisposalRegistry('test');
    const dispose = vi.fn();
    registry.addFn(dispose);

    registry.dispose();
    registry.dispose();

    expect(dispose).toHaveBeenCalledOnce();
    expect(registry.disposed).toBe(true);
  });

  it('rejects registration after disposal', () => {
    const registry = new DisposalRegistry('test');
    registry.dispose();

    expect(() => {
      registry.addFn(() => undefined, 'late');
    }).toThrow(/already disposed/);
  });

  it('disposes nested scopes with their parent', () => {
    const order: string[] = [];
    const parent = new DisposalRegistry('parent');

    parent.addFn(() => order.push('parent-resource'), 'parent-resource');
    const scope = parent.createScope('vehicle');
    scope.addFn(() => order.push('scope-resource'), 'scope-resource');

    parent.dispose();

    expect(order).toEqual(['scope-resource', 'parent-resource']);
    expect(scope.disposed).toBe(true);
  });

  it('disposes a scope independently without affecting the parent', () => {
    const parent = new DisposalRegistry('parent');
    const parentResource = vi.fn();
    parent.addFn(parentResource);

    const scope = parent.createScope('vehicle');
    const scoped = vi.fn();
    scope.addFn(scoped);

    scope.dispose();

    expect(scoped).toHaveBeenCalledOnce();
    expect(parentResource).not.toHaveBeenCalled();
    expect(parent.disposed).toBe(false);
  });

  it('registers and returns Disposable instances', () => {
    const registry = new DisposalRegistry('test');
    const resource = { dispose: vi.fn() };

    expect(registry.add(resource, 'resource')).toBe(resource);
    registry.dispose();

    expect(resource.dispose).toHaveBeenCalledOnce();
  });
});
