const API = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';
export default {
  devIndicators: false,
  allowedDevOrigins: ['**.ts.net', '192.168.*.*', '10.*.*.*', '100.*.*.*'],
  async rewrites() { return [{ source: '/api/:path*', destination: `${API}/api/:path*` }]; },
};
