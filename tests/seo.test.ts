import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blogPages, renderPage, sitemap, SITE } from '../scripts/seo'
import { posts } from '../src/blog/posts'

// The source index.html, which has the same tags and root element as the built one.
const template = readFileSync('index.html', 'utf8')

it('Root restores the same title and description index.html has', () => {
  const root = readFileSync('src/Root.tsx', 'utf8')
  for (const [name, value] of [
    ['DEFAULT_TITLE', /<title>([^<]*)<\/title>/.exec(template)![1]],
    ['DEFAULT_DESCRIPTION', /<meta name="description" content="([^"]*)"/.exec(template)![1]],
  ]) expect(root).toContain(`const ${name} = '${value}'`)
})

describe('blog pages', () => {
  const pages = blogPages(posts)

  it('cover the index and every post', () => {
    expect(pages.map(p => p.path)).toEqual(['/blog', ...posts.map(p => `/blog/${p.slug}`)])
  })

  it('each carry their own title, description, address and text', () => {
    for (const page of pages) {
      const html = renderPage(template, page)
      expect(html).toContain(`<title>${page.title.replace(/&/g, '&amp;')}</title>`)
      expect(html).toContain(`<link rel="canonical" href="${SITE}${page.path}" />`)
      expect(html).toContain(`<meta property="og:url" content="${SITE}${page.path}" />`)
      expect(html).not.toContain('<div id="root"></div>')
      expect(html.match(/application\/ld\+json/g)).toHaveLength(1)
    }
  })

  it('escape what a post puts in the head', () => {
    const [, page] = blogPages([{ slug: 'x', date: '2026-01-01', title: 'A "$&" </script>', excerpt: '<b>', html: '' }])
    const html = renderPage(template, page)
    expect(html).toContain('<title>A &quot;$&amp;&quot; &lt;/script&gt; — SatGueser</title>')
    expect(html).toContain('<meta name="description" content="&lt;b&gt;" />')
    expect(html).toContain('A \\"$&\\" \\u003c/script>')
  })

  it('fail loudly if index.html loses a tag they replace', () => {
    expect(() => renderPage(template.replace('rel="canonical"', 'rel="other"'), pages[0])).toThrow(/canonical/)
  })
})

describe('sitemap', () => {
  it('lists the game, the blog and every post', () => {
    const urls = [...sitemap(posts).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
    expect(urls).toEqual([`${SITE}/`, `${SITE}/blog`, ...posts.map(p => `${SITE}/blog/${p.slug}`)])
  })
})
