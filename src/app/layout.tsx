import './globals.css';
import './extras.css';
import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
export const metadata: Metadata = {
  title: 'Pioneers', description: 'Settle the island with friends',
  appleWebApp: { capable: true, title: 'Pioneers', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover', themeColor: '#0f55a0' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
