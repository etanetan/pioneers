'use client';
import type { ClientState } from '@/engine';
import type { RoomView } from '@/lib/api';

/** Game-over overlay. Seated humans can tap Rematch (room resets to its lobby, everyone's page flips to it); spectators just see the result. */
export default function Winner({ s, room, send }: { s: ClientState; room: RoomView; send: (m: object) => void }) {
  const ranked = [...s.players].sort((a, b) => b.vp - a.vp);
  const seated = room.mySeat !== null;
  return (
    <div className="modal win" data-testid="winner"><div className="panel">
      <h2>🏆 {s.players[s.winner!].name} wins!</h2>
      {ranked.map(p => <div key={p.id} className="seat"><span className="dot" style={{ background: p.color }} /><b>{p.name}</b><span style={{ marginLeft: 'auto' }}>{p.vp} VP</span></div>)}
      <p className="hint">{s.turn} turns · game {room.code}</p>
      {seated && <button className="cta" data-testid="rematch-btn" onClick={() => send({ t: 'rematch' })}>Rematch</button>}
      <a className="link" data-testid="watch-replay" href={`/replay/${room.code}`}>▶ Watch replay</a>
      <a className={seated ? 'link' : 'cta'} href="/">Home</a>
    </div></div>
  );
}
