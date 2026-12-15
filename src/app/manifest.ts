import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Pioneers', short_name: 'Pioneers', start_url: '/', display: 'standalone', orientation: 'any',
    background_color: '#0f55a0', theme_color: '#0f55a0',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
}
