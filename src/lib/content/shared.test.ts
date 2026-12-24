import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const tags = [
  { id: 'shown', data: { name: 'Shown', draft: false } },
  { id: 'hidden', data: { name: 'Hidden', draft: true } },
];
vi.mock('astro:content', () => ({
  getCollection: async (_: string, filter: (e: (typeof tags)[number]) => boolean) => tags.filter(filter),
  getEntry: async (_: string, id: string) => tags.find((t) => t.id === id),
}));

import { isVisible, resolveTags } from './shared';

beforeEach(() => void vi.stubEnv('DEV', false));
afterEach(() => void vi.unstubAllEnvs());

it('hides ticked and future-dated items from the live site', () => {
  expect(isVisible({ draft: false })).toBe(true);
  expect(isVisible({ draft: true })).toBe(false);
  expect(isVisible({ draft: false, publishedAt: new Date(0) })).toBe(true);
  expect(isVisible({ draft: false, publishedAt: new Date(Date.now() + 1e6) })).toBe(false);
});

it('leaves hidden Tags out but fails on unknown ones', async () => {
  expect(await resolveTags([{ id: 'shown' }, { id: 'hidden' }])).toEqual([{ slug: 'shown', name: 'Shown' }]);
  await expect(resolveTags([{ id: 'nope' }])).rejects.toThrow('Unknown tag "nope"');
});
