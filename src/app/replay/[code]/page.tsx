'use client';
import { useParams } from 'next/navigation';
import ReplayViewer from '@/components/ReplayViewer';

export default function ReplayPage() {
  const { code } = useParams<{ code: string }>();
  return <ReplayViewer code={code.toUpperCase()} />;
}
