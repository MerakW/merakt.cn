import sharp from 'sharp'

export const dynamic = 'force-static'

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2349ed"/>
      <stop offset="100%" stop-color="#111b38"/>
    </linearGradient>
  </defs>
  <rect width="180" height="180" rx="38" fill="url(#bg)"/>
  <g fill="none" stroke="#c8e8fa" stroke-width="11" stroke-linecap="round">
    <path d="M40 126L62 54"/>
    <path d="M64 126L86 54"/>
  </g>
  <text x="118" y="114" text-anchor="middle" fill="#f6f8fc" font-family="system-ui, -apple-system, sans-serif" font-size="60" font-weight="800" font-style="italic" letter-spacing="-2">51</text>
  <circle cx="144" cy="44" r="7" fill="#f66b3a"/>
</svg>`

export async function GET() {
  const png = await sharp(Buffer.from(ICON_SVG)).png({ compressionLevel: 9 }).toBuffer()
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
