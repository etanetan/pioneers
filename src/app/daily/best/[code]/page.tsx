'use client';
import { useParams } from 'next/navigation';
import ReplayViewer from '@/components/ReplayViewer';

export default function DailyBestPage() {
  const { code } = useParams<{ code: string }>();
  const c = code.toUpperCase();
  return <ReplayViewer code={c} src={`/api/daily/best?code=${encodeURIComponent(c)}`} />;
}
