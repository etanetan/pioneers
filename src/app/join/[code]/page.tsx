'use client';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api, useMe, type RoomView } from '@/lib/api';
import AuthForm from '@/components/Auth';

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const { me, loaded, refresh } = useMe();
  const router = useRouter();
  const [room, setRoom] = useState<RoomView | null>(null); const [infoErr, setInfoErr] = useState(''); const [err, setErr] = useState('');
  useEffect(() => {
    api<{ room?: RoomView | null; error?: string }>(`/api/room/${code}`).then(r => {
      if (r.room) setRoom(r.room); else setInfoErr(r.error ?? 'No such game');
    });
  }, [code]);
  const join = async () => {
    const r = await api(`/api/room/${code}`, { t: 'join' });
    if (r.error) setErr(r.error); else router.push(`/room/${code}`);
  };
  const info = room ? {
    code: room.code, status: room.status, host: room.seats[room.hostSeat]?.name ?? 'Someone',
    players: room.seats.map(s => s.name), maxPlayers: room.settings.maxPlayers,
  } : null;
  return (
    <div className="home">
      <div className="hero"><div className="logo">PIONEERS</div></div>
      {infoErr ? <div className="panel"><h2>{infoErr}</h2><a href="/">Home</a></div> : !info ? null : (
        <div className="panel">
          <h2>{info.host} invited you</h2>
          <p className="hint">Game {info.code} · {info.players.length}/{info.maxPlayers} players · {info.status}</p>
          <p>{info.players.join(', ')}</p>
          {info.status !== 'lobby' && room?.mySeat === null && <><p className="hint">This game has already {info.status === 'over' ? 'finished' : 'started'}.</p><a className="cta" data-testid="watch-btn" href={`/room/${info.code}`}>Watch</a></>}
          {info.status === 'lobby' || room?.mySeat !== null ? <>
            {loaded && !me && <AuthForm onDone={refresh} title="Pick a name to join" />}
            {me && <><p>Joining as <b>{me.name}</b></p><button className="cta" data-testid="join-btn" onClick={join}>{room?.mySeat !== null ? 'Back to game' : 'Join game'}</button></>}
          </> : null}
          {err && <div className="err">{err}</div>}
        </div>
      )}
    </div>
  );
}
