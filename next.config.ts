import type { NextConfig } from 'next'

const config: NextConfig = {
  async redirects() {
    // telas que saíram junto com as importações e o chat
    return ['/companies/:path*', '/circles/:path*', '/contacts/:path*', '/import', '/matches', '/chat/:path*', '/me']
      .map((source) => ({ source, destination: '/map', permanent: false }))
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    }]
  },
}

export default config
