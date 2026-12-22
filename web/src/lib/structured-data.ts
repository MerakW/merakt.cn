import { imageURL } from './assets'

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function websiteJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Merak · 数字围场',
    alternateName: 'MERAK · DIGITAL PADDOCK',
    url: origin,
    inLanguage: ['zh-CN', 'en-US'],
    potentialAction: {
      '@type': 'SearchAction',
      target: `${origin}/api/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  }
}

export function personJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: 'Merak',
    alternateName: '米拉克',
    url: `${origin}/merak`,
    image: imageURL('/identity/merak-avatar.webp').startsWith('/')
      ? `${origin}${imageURL('/identity/merak-avatar.webp')}`
      : imageURL('/identity/merak-avatar.webp'),
    homeLocation: {
      '@type': 'Place',
      name: 'Hangzhou, China',
    },
    sameAs: [
      'https://x.com/real_merakw',
      'https://github.com/MerakW',
    ],
  }
}

export function blogPostingJsonLd(input: {
  origin: string
  slug: string
  title: string
  description?: string | null
  datePublished: string
  dateModified?: string
  image: string
  category?: string | null
  inLanguage?: string
}) {
  const url = `${input.origin}/blog/${encodeURIComponent(input.slug)}`
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: input.title,
    ...(input.description ? { description: input.description } : {}),
    datePublished: input.datePublished,
    dateModified: input.dateModified || input.datePublished,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': url,
    },
    url,
    image: [input.image],
    ...(input.category ? { articleSection: input.category } : {}),
    ...(input.inLanguage ? { inLanguage: input.inLanguage } : {}),
    author: {
      '@type': 'Person',
      name: 'Merak',
      url: `${input.origin}/merak`,
    },
    publisher: {
      '@type': 'Person',
      name: 'Merak',
      url: input.origin,
    },
  }
}
