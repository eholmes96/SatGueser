// What search engines get that the running app can't give them: a sitemap, and
// an HTML file for each blog page with its own title, description, canonical
// address and text. Without these, every address serves the game's index.html.
//
// The posts come from src/blog/posts.ts, loaded through Vite, so the Markdown is
// parsed and sanitised by the same code the browser runs.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { runnerImport, type Plugin } from 'vite'

export const SITE = 'https://satgueser.app'

export interface SeoPost {
  slug: string
  title: string
  date: string
  excerpt: string
  html: string
}

export interface Page {
  path: string // from the site root, e.g. '/blog'
  title: string
  description: string
  type: 'website' | 'article'
  structuredData: object
  body: string
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function blogPages(posts: SeoPost[]): Page[] {
  const index: Page = {
    path: '/blog',
    title: 'Tips & Tricks — SatGueser',
    description: 'How to spot places from satellite imagery, one clue at a time.',
    type: 'website',
    structuredData: { '@context': 'https://schema.org', '@type': 'Blog', name: 'SatGueser Tips & Tricks', url: `${SITE}/blog` },
    body: [
      '<p><a href="/">Play SatGueser</a></p>',
      '<h1>Tips &amp; Tricks</h1>',
      ...posts.map(p => `<h2><a href="/blog/${p.slug}">${escapeHtml(p.title)}</a></h2>\n<p>${escapeHtml(p.excerpt)}</p>`),
    ].join('\n'),
  }
  return [index, ...posts.map((p): Page => ({
    path: `/blog/${p.slug}`,
    title: `${p.title} — SatGueser`,
    description: p.excerpt,
    type: 'article',
    structuredData: {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: p.title,
      description: p.excerpt,
      datePublished: p.date,
      url: `${SITE}/blog/${p.slug}`,
      image: `${SITE}/og-image.png`,
    },
    body: `<p><a href="/blog">Tips &amp; Tricks</a> · <a href="/">Play SatGueser</a></p>\n<h1>${escapeHtml(p.title)}</h1>\n${p.html}`,
  }))]
}

// The built index.html with one page's details in place of the game's. Throws if
// anything it means to replace isn't there, so an edit to index.html can't
// quietly leave every page calling itself the home page.
// The pre-built text shows until React replaces it, so it's laid out like the
// real blog pages: without this a long title's lines land on top of each other.
const PAGE_STYLE = `<style>
.prebuilt{height:100%;overflow-y:auto;box-sizing:border-box;padding:3rem max(1.25rem,calc(50% - 340px));color:#e5e5e5;font-size:1rem;line-height:1.7}
.prebuilt h1{font-size:2rem;font-weight:800;line-height:1.2;letter-spacing:normal;margin:0 0 1.75rem}
.prebuilt h2{font-size:1.3rem;font-weight:700;margin:2rem 0 .75rem}
.prebuilt p,.prebuilt ul,.prebuilt ol{margin:0 0 1rem}
.prebuilt a{color:#4ade80}
.prebuilt img{max-width:100%}
</style>`

export function renderPage(template: string, page: Page): string {
  let html = template
  const replace = (pattern: RegExp, value: string) => {
    if (!pattern.test(html)) throw new Error(`index.html has nothing matching ${pattern}`)
    // A function, so a "$" in a post isn't read as a replacement pattern.
    html = html.replace(pattern, () => value)
  }
  const meta = (attr: 'name' | 'property', key: string, value: string) =>
    replace(new RegExp(`<meta ${attr}="${key}" content="[^"]*"\\s*/?>`), `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`)
  const url = `${SITE}${page.path}`

  replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`)
  meta('name', 'description', page.description)
  replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`)
  meta('property', 'og:type', page.type)
  meta('property', 'og:url', url)
  meta('property', 'og:title', page.title)
  meta('property', 'og:description', page.description)
  meta('name', 'twitter:title', page.title)
  meta('name', 'twitter:description', page.description)
  // "<" escaped, so no title can close the script element.
  replace(
    /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
    `<script type="application/ld+json">${JSON.stringify(page.structuredData).replace(/</g, '\\u003c')}</script>`,
  )
  // React replaces this when it starts. It scrolls itself: body doesn't.
  replace(
    /<div id="root"><\/div>/,
    `<div id="root">${PAGE_STYLE}<main class="prebuilt">\n${page.body}\n</main></div>`,
  )
  return html
}

export function sitemap(posts: SeoPost[]): string {
  const entry = (path: string, lastmod?: string) =>
    `  <url><loc>${SITE}${path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`
  const newest = posts.map(p => p.date).sort().at(-1)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    entry('/'),
    entry('/blog', newest),
    ...posts.map(p => entry(`/blog/${p.slug}`, p.date)),
    '</urlset>',
    '',
  ].join('\n')
}

export function seoPlugin(): Plugin {
  let root = ''
  let outDir = ''
  return {
    name: 'satgueser-seo',
    apply: 'build',
    configResolved(config) {
      root = config.root
      outDir = resolve(config.root, config.build.outDir)
    },
    // After the bundle is on disk, so index.html already names its assets. Not
    // closeBundle: that also runs after a failed build, and would hide its error.
    async writeBundle() {
      const { module } = await runnerImport<{ posts: SeoPost[] }>(join(root, 'src/blog/posts.ts'), { root, configFile: false, logLevel: 'error' })
      const { posts } = module
      const template = await readFile(join(outDir, 'index.html'), 'utf8')
      for (const page of blogPages(posts)) {
        // A slug becomes a folder name and part of an address.
        if (!/^\/blog(\/[a-z0-9-]+)?$/.test(page.path)) throw new Error(`Blog slug must be lowercase letters, digits and dashes: ${page.path}`)
        const dir = join(outDir, page.path)
        await mkdir(dir, { recursive: true })
        await writeFile(join(dir, 'index.html'), renderPage(template, page))
      }
      await writeFile(join(outDir, 'sitemap.xml'), sitemap(posts))
    },
  }
}
