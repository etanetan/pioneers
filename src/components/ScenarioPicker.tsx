'use client';
import { SCENARIOS, CK_LOBBY_SCENARIOS, ckVpTarget, hasScenario56, scenarioDef } from '@/engine';
import type { ScenarioId } from '@/engine';
import MapPreview from './MapPreview';

export const scenarioName = (id: ScenarioId) => id === 'base' ? 'Base game' : SCENARIOS[id].name;
export const scenarioVp = (id: ScenarioId, base = 10) => id === 'base' ? base : SCENARIOS[id].vp;

const ICON: Record<ScenarioId, string> = { base: '🏝️', newShores: '⛵', fourIslands: '🗺️', fogIslands: '🌫️', desert: '🏜️', tribe: '🗿', cloth: '🧵', pirates: '🏴‍☠️', wonders: '🏛️', newWorld: '🌍' };

/** Card list: base game + the 8 Seafarers scenarios. The selected card expands to show its rules. */
export default function ScenarioPicker({ value, onChange, disabled, players = 4 }: { value: ScenarioId; onChange: (s: ScenarioId) => void; disabled?: boolean; players?: number }) {
  const ids: ScenarioId[] = ['base', ...(Object.keys(SCENARIOS) as Exclude<ScenarioId, 'base'>[])];
  return (
    <div className="scenarios" data-testid="scenario-picker" role="radiogroup" aria-label="Game / scenario">
      {ids.map(id => {
        const on = id === value;
        const def = id === 'base' ? null : scenarioDef(id, players);
        const na = players >= 5 && id !== 'base' && !hasScenario56(id); // 5-6 players: only the reproduced official maps
        return (
          <button key={id} type="button" role="radio" aria-checked={on} disabled={disabled || na} data-testid={`scenario-${id}`} data-na={na ? '1' : undefined}
            className={'scard' + (on ? ' on' : '')} onClick={() => onChange(id)}>
            <span className="sh"><span className="si"><MapPreview scenario={id} players={players} className="thumb" /></span><b>{id === 'base' ? 'Base game' : def!.name}</b><span className="svp">{id === 'base' ? 'VP 8–12' : `${def!.vp} VP`}</span></span>
            <span className="sb">{id === 'base' ? 'Classic Catan: one island, 19 hexes (30 with 5–6 players), roads and settlements.' : na ? 'Not yet available with 5–6 players (the official 5–6 map is not reproduced yet).' : players >= 5 ? `${def!.blurb} Official 5–6 player map.` : def!.blurb}</span>
            {on && <MapPreview scenario={id} players={players} className="big" />}
            {on && def && <ul className="sr">{def.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          </button>
        );
      })}
    </div>
  );
}

/** Cities & Knights switch (2-4 players, 2p = house rule on the base board; base board, or the Seafarers scenarios Heading for New Shores / Through the Desert). Disabled otherwise. */
export const ckAllowed = (scenario: ScenarioId, maxPlayers: number) => (scenario === 'base' || (maxPlayers > 2 && maxPlayers < 5 && CK_LOBBY_SCENARIOS.includes(scenario)));
export function CkOption({ value, onChange, disabled, why, host = true, scenario = 'base' }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; why?: string; host?: boolean; scenario?: ScenarioId }) {
  return (
    <div className={'scard ckopt' + (value ? ' on' : '')} data-testid="ck-option" data-on={value ? '1' : '0'}>
      <label className="chk ckrow">
        <input type="checkbox" data-testid="ck-toggle" checked={value} disabled={disabled || !host} onChange={e => onChange(e.target.checked)} />
        <span className="sh"><span className="si">🏰</span><b>Cities &amp; Knights</b><span className="svp">{ckVpTarget(scenario)} VP</span></span>
      </label>
      <span className="sb" data-testid="ck-note">{disabled && why ? why : scenario === 'base' ? 'Commodities, knights, city improvements, barbarians and progress cards on the base board. 2–6 players (2 players: house rule), 13 VP.' : `Cities & Knights on ${SCENARIOS[scenario as Exclude<ScenarioId, 'base'>].name}: ships follow the road rules, knights may sail along your routes, the pirate arrives after the first barbarian attack. 3–4 players, ${ckVpTarget(scenario)} VP (scenario + 2).`}</span>
      {value && <ul className="sr" data-testid="ck-rules">
        <li>Cities pay a resource + a commodity (paper / cloth / coin) from forest, pasture and mountains.</li>
        <li>The event die moves the barbarian ship; when it lands, knights defend or cities fall.</li>
        <li>Build knights, city walls and improvements (3 tracks, 5 levels) to win progress cards and metropolises.</li>
      </ul>}
    </div>
  );
}
