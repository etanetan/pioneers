'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api, useMe } from '@/lib/api';
import AuthForm from '@/components/Auth';

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const { me, loaded, refresh } = useMe();
  const router = useRouter();
  const [info, setInfo] = useState<any>(null); const [err, setErr] = useState('');
  useEffect(() => { api(`/api/rooms/${code}`).then(setInfo); }, [code]);
  const join = async () => {
    const r = await api(`/api/rooms/${code}/join`, {});
    if (r.error) setErr(r.error); else router.push(`/room/${code}`);
  };
  return (
    <div className="home">
      <div className="hero"><div className="logo">PIONEERS</div></div>
      {!info ? null : info.error ? <div className="panel"><h2>{info.error}</h2><a href="/">Home</a></div> : (
        <div className="panel">
          <h2>{info.host} invited you</h2>
          <p className="hint">Game {info.code} · {info.players.length}/{info.maxPlayers} players · {info.status}</p>
          <p>{info.players.join(', ')}</p>
          {loaded && !me && <AuthForm onDone={refresh} title="Pick a name to join" />}
          {me && <><p>Joining as <b>{me.name}</b></p><button className="cta" data-testid="join-btn" onClick={join}>Join game</button></>}
          {err && <div className="err">{err}</div>}
        </div>
      )}
    </div>
  );
}
