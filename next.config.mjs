export default {
  async rewrites() {
    const api = process.env.API_UPSTREAM || `http://127.0.0.1:${process.env.API_PORT || 4000}`
    return [{ source: '/api/:path*', destination: `${api.replace(/\/$/, '')}/api/:path*` }]
  },
}
