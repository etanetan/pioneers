// Browser-console autopilot used for manual QA: plays setup, rolls, builds what it can, ends turn.
window.__auto = { on: true, endTurn: true, skip: new Set(), last: '' };
const click = el => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
const q = s => document.querySelector(s);
const spots = pre => [...document.querySelectorAll(`[data-testid^=${pre}-]`)].filter(e => e.style.cursor === 'pointer');
setInterval(() => {
  const A = window.__auto; if (!A.on) return;
  const prompt = (q('[data-testid=prompt]') || {}).textContent || '';
  if (prompt !== A.last && !/^Your turn$/.test(prompt)) A.skip.clear();
  A.last = prompt;
  const dm = q('[data-testid=discard-modal]');
  if (dm) { for (let i = 0; i < 20; i++) { const b = [...dm.querySelectorAll('button[data-testid^=discard-][data-testid$=plus]')].find(b => !b.disabled); if (!b) break; b.click(); }
    const go = q('[data-testid=discard-go]'); if (go && !go.disabled) go.click(); return; }
  const steal = [...document.querySelectorAll('.modal .panel button.cta')].find(b => /\(\d+\)/.test(b.textContent)); if (steal) { steal.click(); return; }
  const inc = q('[data-testid=trade-decline]'); if (inc) { inc.click(); return; }
  if (/^Place your/.test(prompt)) { const s = [...spots('vertex'), ...spots('edge')][0]; if (s) click(s); }
  else if (/Move the robber/.test(prompt)) { const h = spots('hex')[0]; if (h) click(h); }
  else if (/roll the dice/.test(prompt)) { const r = q('[data-testid=roll]'); if (r && !r.disabled) r.click(); }
  else if (/free road/.test(prompt)) { const s = spots('edge')[0]; if (s) click(s); }
  else if (/^Your turn$/.test(prompt)) {
    const ob = q('[data-testid=open-build]'), menu = q('[data-testid=build-menu]');
    if (ob && ob.classList.contains('on') && !menu) { const s = [...spots('vertex'), ...spots('edge')][0]; if (s) click(s); else ob.click(); return; }
    if (ob && !ob.disabled && !menu) { ob.click(); return; }
    for (const k of ['city', 'settlement', 'road']) { const b = q(`[data-testid=build-${k}]`); if (b && b.getAttribute('aria-disabled') !== 'true') { b.click(); return; } }
    const d = q('[data-testid=buy-dev]'); if (d && d.getAttribute('aria-disabled') !== 'true') { d.click(); return; }
    if (menu) ob.click();
    if (A.endTurn) { const e = q('[data-testid=end-turn]'); if (e && !e.disabled) e.click(); }
  }
}, 300);
