import { isBeta } from '@/lib/site-env'

/** Persistent marker so a copied production database is never mistaken for the live site. */
export default function BetaBanner() {
  if (!isBeta) return null
  return <div className="beta-banner" role="status">
    <strong>BETA</strong>
    <span>测试环境 · 数据刷新时重置</span>
    <span lang="en">TEST ENVIRONMENT · DATA RESETS ON REFRESH</span>
  </div>
}
