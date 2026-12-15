import './globals.css';
import type { ReactNode } from 'react';
export const metadata = { title: 'Pioneers', description: 'Hot-seat island settling game' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
