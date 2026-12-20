import { getCollection } from 'astro:content';

import type { Locale } from '@/i18n/config';
import { localizePath } from '@/i18n/paths';
import { routes } from '@/lib/routes';

import { listAlbums, listArchiveItems } from './archive';
import { listPosts } from './posts';
import { listWorks } from './works';
import { getSeriesMap, getTagMap } from './shared';
import type { RefKind } from './types';

/** `place`: where Photos were taken (their location); it has no page of its own. */
export type GraphKind = 'section' | 'place' | RefKind;

export interface GraphNode {
  id: string;
  kind: GraphKind;
  title: string;
  href: string;
}

export interface Graph {
  nodes: GraphNode[];
  /** Pairs of node ids. */
  edges: [string, string][];
}

/** `{% ref kind="post" slug="x" /%}` in a body, attributes in any order. */
function refsIn(body: string | undefined): string[] {
  const out: string[] = [];
  for (const m of (body ?? '').matchAll(/\{%\s*ref\b([^%]*)%\}/g)) {
    const kind = /kind="([^"]+)"/.exec(m[1]!)?.[1];
    const slug = /slug="([^"]+)"/.exec(m[1]!)?.[1];
    if (kind && slug) out.push(`${kind}:${slug}`);
  }
  return out;
}

/**
 * Everything on the site as one graph, for the Graph page: each Post, Work, Photo and Link, the
 * groups that gather them (Tags, Series, Albums, and Places, where Photos were taken), and the
 * three sections as hubs. `sections` gives the hub titles (interface text).
 *
 * An item hangs off its groups, so it clusters round them; only an item in no group hangs off its
 * section. Series, Albums and Places belong to one section and hang off its hub; Tags cross
 * sections, so they float free and pull together whatever shares them. Works sharing a stack item
 * also join in a chain, and every `{% ref %}` in a body is an edge.
 */
export async function getGraph(
  locale: Locale,
  sections: Record<'writing' | 'archive' | 'works', string>,
): Promise<Graph> {
  const [posts, works, archive, albums, tagMap, seriesMap, postEntries, workEntries] = await Promise.all([
    listPosts(locale),
    listWorks(locale),
    listArchiveItems(),
    listAlbums(),
    getTagMap(),
    getSeriesMap(),
    getCollection('posts'),
    getCollection('works'),
  ]);

  const nodes = new Map<string, GraphNode>();
  const edges: [string, string][] = [];
  const add = (id: string, kind: GraphKind, title: string, path: string) =>
    nodes.set(id, { id, kind, title, href: localizePath(path, locale) });
  const link = (a: string, b: string) => edges.push([a, b]);
  /** Join an item to its Tags; true when it has any. */
  const tagged = (id: string, tags: { slug: string }[]) => {
    let any = false;
    for (const t of tags) {
      const tag = tagMap.get(t.slug);
      if (!tag) continue;
      if (!nodes.has(`tag:${t.slug}`)) add(`tag:${t.slug}`, 'tag', `#${tag.name}`, routes.tag(t.slug));
      link(id, `tag:${t.slug}`);
      any = true;
    }
    return any;
  };
  /** Join an item to a group in `section`, adding the group (hung off the section's hub) the first time. */
  const grouped = (id: string, group: string, kind: GraphKind, title: string, path: string, section: string) => {
    if (!nodes.has(group)) {
      add(group, kind, title, path);
      link(group, section);
    }
    link(id, group);
  };

  add('section:writing', 'section', sections.writing, routes.writing());
  add('section:archive', 'section', sections.archive, routes.archive());
  add('section:works', 'section', sections.works, routes.works());

  const bodies = new Map<string, string | undefined>();
  for (const e of [...postEntries, ...workEntries]) bodies.set(e.id, e.body);
  const refs: [string, string][] = [];

  for (const p of posts) {
    const id = `post:${p.slug}`;
    add(id, 'post', p.title, routes.post(p.slug));
    const s = p.series && seriesMap.get(p.series.slug)!;
    if (s) grouped(id, `series:${s.slug}`, 'series', s.title, routes.series(s.slug), 'section:writing');
    if (!tagged(id, p.tags) && !s) link(id, 'section:writing');
    for (const r of refsIn(bodies.get(`${p.locale}/${p.slug}`))) refs.push([id, r]);
  }

  for (const w of works) {
    const id = `work:${w.slug}`;
    add(id, 'work', w.title, routes.work(w.slug));
    if (!tagged(id, w.tags)) link(id, 'section:works');
    for (const r of refsIn(bodies.get(`${w.locale}/${w.slug}`))) refs.push([id, r]);
  }

  const albumTitles = new Map(albums.map((a) => [a.slug, a.title]));
  for (const item of archive) {
    const id = `${item.kind}:${item.slug}`;
    add(id, item.kind, item.title, item.kind === 'photo' ? routes.photo(item.slug) : routes.link(item.slug));
    let inGroup = false;
    for (const a of item.albums) {
      const title = albumTitles.get(a);
      if (!title) continue;
      grouped(id, `album:${a}`, 'album', title, routes.album(a), 'section:archive');
      inGroup = true;
    }
    // Places match whatever the spelling's case: "Malang" and "malang" are one place.
    const place = item.kind === 'photo' ? item.location?.trim() : undefined;
    if (place) {
      grouped(id, `place:${place.toLowerCase()}`, 'place', place, routes.archive(), 'section:archive');
      inGroup = true;
    }
    if (!tagged(id, item.tags) && !inGroup) link(id, 'section:archive');
  }

  // Works sharing a stack item join in a chain.
  const chain = (groups: Map<string, string[]>) => {
    for (const ids of groups.values()) for (let i = 1; i < ids.length; i++) link(ids[i - 1]!, ids[i]!);
  };
  const group = (pairs: [string, string][]) => {
    const m = new Map<string, string[]>();
    for (const [key, id] of pairs) m.set(key, [...(m.get(key) ?? []), id]);
    return m;
  };
  chain(
    group(works.flatMap((w) => w.stack.map((s) => [s.trim().toLowerCase(), `work:${w.slug}`] as [string, string]))),
  );

  // A ref may point at a Tag or Series not yet in the graph; skip those, and any self-reference.
  for (const [from, to] of refs) if (nodes.has(to) && from !== to) link(from, to);

  // One edge per pair.
  const seen = new Set<string>();
  const unique = edges.filter(([a, b]) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { nodes: [...nodes.values()], edges: unique };
}
