# Content model

Terms are defined in `GLOSSARY.md`. Field lists below match `keystatic.config.ts` and `src/content.config.ts`; keep all three in sync.

Common to Posts, Works, Photos, Links, Albums, Tags and Series: `draft`, the **Hidden** checkbox in the Studio (off the live site while ticked). Hiding an Album, Tag or Series removes its page and every mention of it; the items in it stay. A `{% ref %}` to a hidden item fails the build.

Common to Posts, Works, Photos and Links: `publishedAt` (date; future dates stay hidden until that day's scheduled rebuild). In `pnpm dev` everything is visible, and hidden Posts are marked.

## Post: `src/content/posts/{en,id}/<slug>.mdoc`

| Field               | Notes                                                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| title, slug         | Slug is the URL. A Translation must reuse the English slug.                                                                                               |
| description         | SEO description, ≤ 200 chars                                                                                                                              |
| updatedAt           | Optional, for meaningful revisions                                                                                                                        |
| cover, coverAlt     | Optional; also used as the share image                                                                                                                    |
| tags                | Shared Tags                                                                                                                                               |
| series, seriesOrder | Optional Series membership and position                                                                                                                   |
| audio, audioTitle   | Optional audio file (`/audio/posts/…`) and track label                                                                                                    |
| body                | Markdoc. Images go to `src/assets/posts/`; Video and Audio blocks (`{% video %}`, `{% audio %}`) to `public/media/<slug>/`, served as-is, ≤ 25 MiB a file |

## Work: `src/content/works/{en,id}/<slug>.mdoc`

Overview fields: `title`, `summary`, `role`, `period`, `status` (active/shipped/archived), `stack[]`, `links[{label,url}]`, `cover`, `coverAlt`, `featured` (home page), `order`, `tags`. The Markdoc body is the detailed section.

## Photo: `src/content/archive/photos/<slug>.yaml`, image in `src/assets/archive/photos/<slug>/`

| Field                      | Notes                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| title, slug                | Alt text falls back to title, then the slug as words                           |
| image                      | Required                                                                       |
| alt                        | Optional explicit alt                                                          |
| caption, takenAt, location | `location` drives filtering later                                              |
| albums, tags               | Zero or more of each                                                           |
| exif                       | camera, lens, focalLength, aperture, shutter, iso. **Filled by the pipeline.** |

## Link: `src/content/archive/links/<slug>.yaml`

`title`, `url`, `note`, `albums`, `tags`, plus `meta` (siteName, description, preview image, fetchedAt), **filled by the pipeline** when `fetchedAt` is empty. Clear `fetchedAt` to refetch.

## Album: `src/content/albums/<slug>.yaml`

`title`, `description`, `cover` (a Photo; defaults to the first Photo), `order`. An Album holds any Archive items that list it; Albums with no visible items are not built.

## Tag: `src/content/tags/<slug>.yaml`

`name`, `description`. One shared list across all content. Every Tag with at least one visible item gets `/tags/<slug>`. Referencing an unknown Tag fails the build.

## Series: `src/content/series/<slug>.yaml`

`title`, `description`. Posts join a Series via their own `series` + `seriesOrder`.

## Readme page: `src/content/pages/readme-{en,id}.mdoc`

Singletons: `title`, `description`, body.

## Internal links

Inside any Markdoc body: `{% ref kind="post" slug="hello-world" /%}` (optionally `label="…"`). Kinds: post, work, photo, link, album, tag, series. In the Studio, insert it with the **Internal link** component. Broken references fail the build. These links are also edges on the Graph.

Media, also inside any body: `{% video src="/media/<slug>/clip.mp4" caption="…" /%}` and `{% audio src="/media/<slug>/track.mp3" title="…" /%}`. In the Studio, insert the **Video** or **Audio** block and upload the file; it lands in `public/media/<slug>/` (the tag reads `src="/media/<slug>/clip.mp4"`) and is served as-is (no transcoding, so compress first; Workers caps a file at 25 MiB). Video plays in the native player at the text's width; audio uses the site's audio player and, unlike the post's own track, never autoplays.
