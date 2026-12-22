import type { MetadataRoute } from 'next'
import { imageURL } from '@/lib/assets'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Merak · 数字围场',
    short_name: 'Merak',
    description: '住在杭州，喜欢航空、F1 和 Furry。个人航程日志、Fursuit Friday 与日常记录。',
    start_url: '/',
    display: 'standalone',
    background_color: '#f6f8fc',
    theme_color: '#2349ed',
    icons: [
      {
        src: imageURL('/images/card/merak-mark.svg'),
        sizes: 'any',
        type: 'image/svg+xml',
      },
      {
        src: '/api/apple-touch-icon',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  }
}
