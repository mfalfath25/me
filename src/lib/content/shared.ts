import { getCollection, getEntry } from 'astro:content';

import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/i18n/config';

import type { SeriesSummary, TagSummary } from './types';

interface Hideable {
  draft: boolean;
  publishedAt?: Date;
}

/** Hidden and future-dated items are visible in dev only. */
export function isVisible(item: Hideable): boolean {
  return import.meta.env.DEV || !isHidden(item);
}

export function isHidden({ draft, publishedAt }: Hideable): boolean {
  return draft || (publishedAt != null && publishedAt.getTime() > Date.now());
}

export const byNewest = (a: { publishedAt: Date }, b: { publishedAt: Date }) =>
  b.publishedAt.getTime() - a.publishedAt.getTime();

/** `en/hello-world` → `{ locale: 'en', slug: 'hello-world' }` */
export function splitLocalizedId(id: string): { locale: Locale; slug: string } {
  const [locale, ...rest] = id.split('/');
  return {
    locale: (LOCALES as readonly string[]).includes(locale!) ? (locale as Locale) : DEFAULT_LOCALE,
    slug: rest.join('/'),
  };
}

/**
 * Group locale-split entries by slug and pick the version for `locale`,
 * falling back to the default locale, then to any locale that exists.
 */
export function pickLocalized<T extends { id: string }>(
  entries: T[],
  locale: Locale,
): { entry: T; slug: string; locale: Locale; isFallback: boolean; availableLocales: Locale[] }[] {
  const bySlug = new Map<string, Map<Locale, T>>();
  for (const entry of entries) {
    const { locale: l, slug } = splitLocalizedId(entry.id);
    if (!bySlug.has(slug)) bySlug.set(slug, new Map());
    bySlug.get(slug)!.set(l, entry);
  }
  return [...bySlug.entries()].map(([slug, versions]) => {
    const order = [locale, DEFAULT_LOCALE, ...LOCALES];
    const shown = order.find((l) => versions.has(l))!;
    return {
      entry: versions.get(shown)!,
      slug,
      locale: shown,
      isFallback: shown !== locale,
      availableLocales: LOCALES.filter((l) => versions.has(l)),
    };
  });
}

/** Visible Tags only. */
let tagMap: Promise<Map<string, TagSummary & { description: string | null }>> | undefined;
export function getTagMap() {
  tagMap ??= getCollection('tags', ({ data }) => isVisible(data)).then(
    (tags) =>
      new Map(tags.map((t) => [t.id, { slug: t.id, name: t.data.name, description: t.data.description ?? null }])),
  );
  return tagMap;
}

/** Visible Series only. */
let seriesMap: Promise<Map<string, SeriesSummary & { description: string | null }>> | undefined;
export function getSeriesMap() {
  seriesMap ??= getCollection('series', ({ data }) => isVisible(data)).then(
    (all) =>
      new Map(all.map((s) => [s.id, { slug: s.id, title: s.data.title, description: s.data.description ?? null }])),
  );
  return seriesMap;
}

/** Hidden Tags are left out; a Tag that does not exist fails the build. */
export async function resolveTags(refs: { id: string }[] | null | undefined): Promise<TagSummary[]> {
  if (!refs?.length) return [];
  const map = await getTagMap();
  const tags: TagSummary[] = [];
  for (const { id } of refs) {
    const tag = map.get(id);
    if (tag) tags.push({ slug: tag.slug, name: tag.name });
    else if (!(await getEntry('tags', id))) throw new Error(`Unknown tag "${id}". Create it in the Studio under Tags.`);
  }
  return tags;
}
