import { createHmac, timingSafeEqual } from 'node:crypto'

export function betaVersionHealthToken(secret?: string | null): string | null {
  if (!secret) return null
  return createHmac('sha256', secret).update('beta-version-health').digest('hex')
}

export function isValidBetaVersionToken(provided: string | null | undefined, secret?: string | null): boolean {
  const expected = betaVersionHealthToken(secret)
  if (!expected || !provided) return false
  const left = Buffer.from(provided.trim(), 'utf8')
  const right = Buffer.from(expected, 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}
