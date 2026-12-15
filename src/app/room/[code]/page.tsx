'use client';
import { useParams } from 'next/navigation';
import { useRoom, useMe } from '@/lib/api';
import AuthForm from '@/components/Auth';
import Lobby from '@/components/Lobby';
import GameView from '@/components/GameView';

export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const { me, loaded, refresh } = useMe();
  const { room, gone, connected, error, send, act } = useRoom(code.toUpperCase(), !!me);
  if (loaded && !me) return <div className="home"><AuthForm onDone={refresh} title="Sign in to rejoin this game" /></div>;
  if (gone) return <div className="home"><div className="panel"><h2>This game no longer exists.</h2><a href="/">Home</a></div></div>;
  if (!room) return <div className="home"><div className="panel">Connecting…</div></div>;
  if (room.mySeat === null && room.status === 'lobby') return <div className="home"><div className="panel"><h2>Game {room.code}</h2><a className="cta" href={`/join/${room.code}`}>Join this game</a></div></div>;
  if (room.status === 'lobby') return <Lobby room={room} send={send} error={error} />;
  return <GameView room={room} send={send} act={act} error={error} connected={connected} />;
}
