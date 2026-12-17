import Link from 'next/link';
import type { Metadata } from 'next';
import { DISCLAIMER_TEXT } from '@/components/Disclaimer';

export const metadata: Metadata = { title: 'Legal – Pioneers' };

export default function LegalPage() {
  return (
    <main className="legal-page">
      <h1>Legal</h1>
      <h2>Disclaimer</h2>
      <p>{DISCLAIMER_TEXT}</p>
      <p>All trademarks belong to their respective owners.</p>
      <h2>Copyright</h2>
      <blockquote>
        Copyright does not protect the idea for a game, its name or title, or the method or methods for playing it. Nor does copyright protect any idea, system, method, device, or trademark material involved in developing, merchandising, or playing a game. Once a game has been made public, nothing in the copyright law prevents others from developing another game based on similar principles. Copyright protects only the particular manner of an author&apos;s expression in literary, artistic, or musical form.
      </blockquote>
      <p>Source: U.S. Copyright Office.</p>
      <p><Link href="/">← Back to Pioneers</Link></p>
    </main>
  );
}
