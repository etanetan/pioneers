'use client';
import { SCENARIOS } from '@/engine';
import type { ScenarioId } from '@/engine';

export const scenarioName = (id: ScenarioId) => id === 'base' ? 'Base game' : SCENARIOS[id].name;
export const scenarioVp = (id: ScenarioId, base = 10) => id === 'base' ? base : SCENARIOS[id].vp;

const ICON: Record<ScenarioId, string> = { base: '🏝️', newShores: '⛵', fourIslands: '🗺️', fogIslands: '🌫️', desert: '🏜️', tribe: '🗿', cloth: '🧵', pirates: '🏴‍☠️', wonders: '🏛️', newWorld: '🌍' };

/** Card list: base game + the 8 Seafarers scenarios. The selected card expands to show its rules. */
export default function ScenarioPicker({ value, onChange, disabled }: { value: ScenarioId; onChange: (s: ScenarioId) => void; disabled?: boolean }) {
  const ids: ScenarioId[] = ['base', ...(Object.keys(SCENARIOS) as Exclude<ScenarioId, 'base'>[])];
  return (
    <div className="scenarios" data-testid="scenario-picker" role="radiogroup" aria-label="Game / scenario">
      {ids.map(id => {
        const on = id === value;
        const def = id === 'base' ? null : SCENARIOS[id];
        return (
          <button key={id} type="button" role="radio" aria-checked={on} disabled={disabled} data-testid={`scenario-${id}`}
            className={'scard' + (on ? ' on' : '')} onClick={() => onChange(id)}>
            <span className="sh"><span className="si">{ICON[id]}</span><b>{id === 'base' ? 'Base game' : def!.name}</b><span className="svp">{id === 'base' ? 'VP 8–12' : `${def!.vp} VP`}</span></span>
            <span className="sb">{id === 'base' ? 'Classic Catan: one island, 19 hexes (30 with 5–6 players), roads and settlements.' : def!.blurb}</span>
            {on && def && <ul className="sr">{def.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          </button>
        );
      })}
    </div>
  );
}

/** Cities & Knights switch (3-4 players, base board, 13 VP). Disabled for 2 players and for Seafarers scenarios. */
export function CkOption({ value, onChange, disabled, why, host = true }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; why?: string; host?: boolean }) {
  return (
    <div className={'scard ckopt' + (value ? ' on' : '')} data-testid="ck-option" data-on={value ? '1' : '0'}>
      <label className="chk ckrow">
        <input type="checkbox" data-testid="ck-toggle" checked={value} disabled={disabled || !host} onChange={e => onChange(e.target.checked)} />
        <span className="sh"><span className="si">🏰</span><b>Cities &amp; Knights</b><span className="svp">13 VP</span></span>
      </label>
      <span className="sb" data-testid="ck-note">{disabled && why ? why : 'Commodities, knights, city improvements, barbarians and progress cards on the base board. 3–6 players, 13 VP.'}</span>
      {value && <ul className="sr" data-testid="ck-rules">
        <li>Cities pay a resource + a commodity (paper / cloth / coin) from forest, pasture and mountains.</li>
        <li>The event die moves the barbarian ship; when it lands, knights defend or cities fall.</li>
        <li>Build knights, city walls and improvements (3 tracks, 5 levels) to win progress cards and metropolises.</li>
      </ul>}
    </div>
  );
}
