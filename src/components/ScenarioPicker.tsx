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
            <span className="sb">{id === 'base' ? 'Classic Catan: one island, 19 hexes, roads and settlements.' : def!.blurb}</span>
            {on && def && <ul className="sr">{def.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>}
          </button>
        );
      })}
    </div>
  );
}
