'use client'

import Localized from '@/components/Localized'
import TyreCompound, { CompoundLegend } from '@/components/TyreCompound'
import { compounds, type Compound } from '@/lib/paddock'
import Link from 'next/link'
import { useMemo, useState } from 'react'

export type JournalIndexItem = {
  id: number
  slug: string
  title: string
  excerpt?: string | null
  date: string
  readingLabel: string
  compound: Compound
  category?: string | null
}

const CATEGORY_ORDER = ['技术', '赛车', '航空', '生活'] as const
const CATEGORY_LABELS: Record<string, string> = {
  '技术': '@i18n:blog.category.tech@',
  '赛车': '@i18n:blog.category.racing@',
  '航空': '@i18n:blog.category.aviation@',
  '生活': '@i18n:blog.category.life@',
}

export default function JournalIndex({
  posts,
  initialCategory = 'all',
  initialCompound = 'all',
}: {
  posts: JournalIndexItem[]
  initialCategory?: string
  initialCompound?: string
}) {
  const validInitialCategory = CATEGORY_ORDER.includes(initialCategory as (typeof CATEGORY_ORDER)[number])
    ? initialCategory
    : 'all'
  const validInitialCompound = Object.hasOwn(compounds, initialCompound) ? initialCompound : 'all'

  const [category, setCategory] = useState<string>(validInitialCategory)
  const [compound, setCompound] = useState<string>(validInitialCompound)

  const categories = useMemo(() => {
    const counts = new Map<string, number>()
    for (const post of posts) {
      if (post.category) counts.set(post.category, (counts.get(post.category) || 0) + 1)
    }
    return CATEGORY_ORDER.filter(item => counts.has(item)).map(item => ({
      value: item,
      label: CATEGORY_LABELS[item] || item,
      count: counts.get(item) || 0,
    }))
  }, [posts])

  const compoundCounts = useMemo(() => {
    const counts = new Map<Compound, number>()
    for (const post of posts) {
      counts.set(post.compound, (counts.get(post.compound) || 0) + 1)
    }
    return counts
  }, [posts])

  const filtered = useMemo(() => {
    return posts.filter(post => {
      if (category !== 'all' && post.category !== category) return false
      if (compound !== 'all' && post.compound !== compound) return false
      return true
    })
  }, [posts, category, compound])

  const hasFilter = category !== 'all' || compound !== 'all'

  return (
    <Localized>
      <div className="journal-filters" aria-label="@i18n:blog.filterLabel@">
        {categories.length > 0 && (
          <div className="journal-category-tabs" role="group" aria-label="@i18n:ui.category@">
            <button
              type="button"
              className="journal-tab"
              aria-pressed={category === 'all'}
              onClick={() => setCategory('all')}
            >
              {'@i18n:common.all@'} <small>{posts.length}</small>
            </button>
            {categories.map(item => (
              <button
                key={item.value}
                type="button"
                className="journal-tab"
                aria-pressed={category === item.value}
                onClick={() => setCategory(current => (current === item.value ? 'all' : item.value))}
              >
                {item.label} <small>{item.count}</small>
              </button>
            ))}
          </div>
        )}

        <div className="journal-compound-bar" role="group" aria-label="@i18n:ui.tyreCompound@">
          <button
            type="button"
            className="journal-filter-chip"
            aria-pressed={compound === 'all'}
            onClick={() => setCompound('all')}
          >
            {'@i18n:blog.allCompounds@'}
          </button>
          {(Object.keys(compounds) as Compound[]).map(code => {
            const count = compoundCounts.get(code) || 0
            if (!count && compound !== code) return null
            return (
              <button
                key={code}
                type="button"
                className="journal-filter-chip journal-filter-tyre"
                data-compound={code}
                aria-pressed={compound === code}
                onClick={() => setCompound(current => (current === code ? 'all' : code))}
              >
                <span className="journal-chip-ring" aria-hidden="true">{code}</span>
                <span>{compounds[code].name}</span>
                <small>{count}</small>
              </button>
            )
          })}
        </div>

        <CompoundLegend />
      </div>

      {hasFilter && (
        <div className="journal-filter-status" role="status">
          <span>
            {String(filtered.length).padStart(2, '0')} {'@i18n:ui.entries@'}
          </span>
          <button
            type="button"
            className="quiet-link"
            onClick={() => {
              setCategory('all')
              setCompound('all')
            }}
          >
            {'@i18n:ui.clearFilters@'}
          </button>
        </div>
      )}

      <div className="journal-index">
        {filtered.map(post => (
          <Link href={`/blog/${post.slug}`} className="journal-entry" key={post.id}>
            <TyreCompound compound={post.compound} compact />
            <div>
              <span className="journal-date">
                {post.date.slice(0, 10).replaceAll('-', '.')} · {post.readingLabel}
                {post.category && (
                  <span className="journal-category-tag">
                    {' · '}
                    {CATEGORY_LABELS[post.category] || post.category}
                  </span>
                )}
              </span>
              <h2 data-i18n="off">{post.title}</h2>
              {post.excerpt && <p data-i18n="off">{post.excerpt}</p>}
            </div>
            <span className="journal-open">{'@i18n:ui.read@'}</span>
          </Link>
        ))}
      </div>

      {!posts.length ? (
        <p>{'@i18n:blog.empty@'}</p>
      ) : !filtered.length ? (
        <p className="journal-filter-empty">{'@i18n:blog.emptyFiltered@'}</p>
      ) : null}
    </Localized>
  )
}
