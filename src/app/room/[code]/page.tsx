'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useRoom, useMe } from '@/lib/api';
import AuthForm from '@/components/Auth';
import Lobby from '@/components/Lobby';
import GameView from '@/components/GameView';

export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const { me, loaded, refresh } = useMe();
  // Polling works without a session: anyone with the link can watch a started game (read-only; the server redacts hidden info).
  const { room, gone, connected, error, send, act } = useRoom(code.toUpperCase(), loaded);
  const [spectate, setSpectate] = useState(false);
  const [signIn, setSignIn] = useState(false);
  if (gone) return <div className="home"><div className="panel"><h2>This game no longer exists.</h2><a href="/">Home</a></div></div>;
  if (!room) return <div className="home"><div className="panel">Connecting…</div></div>;
  if (signIn && !me) return <div className="home"><AuthForm onDone={() => { setSignIn(false); refresh(); }} title="Sign in to rejoin this game" /></div>;
  if (room.mySeat === null && room.canRejoin && !spectate) return (
    <div className="home"><div className="panel">
      <h2>Game {room.code}</h2>
      <p>A seat named <b>{me?.name}</b> is offline. If that&apos;s you and your browser lost its session, you can take it back.</p>
      <button className="cta" data-testid="rejoin-btn" onClick={() => send({ t: 'rejoin' })}>Rejoin as {me?.name}</button>
      <button className="link" data-testid="spectate-btn" onClick={() => setSpectate(true)}>Just watch</button>
      {error && <div className="err">{error}</div>}
      <p className="hint">A seat that is still connected can&apos;t be taken over.</p>
    </div></div>
  );
  if (room.mySeat === null && room.status === 'lobby') return <div className="home"><div className="panel"><h2>Game {room.code}</h2><a className="cta" href={`/join/${room.code}`}>Join this game</a></div></div>;

  if (room.status === 'lobby') return <Lobby room={room} send={send} error={error} />;
  return (
    <>
      <GameView room={room} send={send} act={act} error={error} connected={connected} />
      {room.mySeat === null && !me && <button className="chip specsignin" data-testid="spectator-signin" onClick={() => setSignIn(true)}>Sign in to rejoin</button>}
    </>
  );
}
