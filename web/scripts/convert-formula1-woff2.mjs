/**
 * Helper script to convert local Formula1 TTF fonts under public/fonts/ into WOFF2.
 * Requires `woff2_compress` (from woff2) or `fonttools` (`pip install fonttools brotli`).
 * After generating `.woff2` files and uploading them to COS (`cos.merakt.cn/fonts/`),
 * set `NEXT_PUBLIC_FORMULA1_WOFF2=1` in the deployment environment.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const FONT_DIR = resolve('public/fonts')
const VARIANTS = ['Regular', 'Bold', 'Black']

function hasBinary(cmd: string): boolean {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const useWoff2Compress = hasBinary('woff2_compress')
const useFontTools = hasBinary('fonttools')

if (!useWoff2Compress && !useFontTools) {
  console.error('Missing woff2_compress or fonttools. Install via `brew install woff2` or `pip install fonttools brotli`.')
  process.exit(1)
}

for (const variant of VARIANTS) {
  const src = resolve(FONT_DIR, `Formula1-${variant}.ttf`)
  const dst = resolve(FONT_DIR, `Formula1-${variant}.woff2`)
  if (!existsSync(src)) {
    console.warn(`Skipped missing ${src}`)
    continue
  }
  if (useWoff2Compress) {
    execFileSync('woff2_compress', [src], { stdio: 'inherit' })
  } else {
    execFileSync('fonttools', ['ttLib.woff2', 'compress', '-o', dst, src], { stdio: 'inherit' })
  }
  console.log(`Generated ${dst}`)
}
