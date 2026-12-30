import { useEffect } from 'react'

// Keeps the tab title, description and canonical address in step with the view.
// Each address is served with its own (see index.html and scripts/seo.ts), but
// changing view without a reload would otherwise leave the first page's behind.
export function usePageHead(title: string, description: string, path: string) {
  useEffect(() => {
    document.title = title
    document.querySelector('meta[name="description"]')?.setAttribute('content', description)
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', `https://satgueser.app${path}`)
  }, [title, description, path])
}
