'use client';
import { useState } from 'react';
import { api } from '@/lib/api';

export default function AuthForm({ onDone, title }: { onDone: () => void; title?: string }) {
  const [tab, setTab] = useState<'guest' | 'login' | 'register'>('guest');
  const [name, setName] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  const go = async () => {
    setErr('');
    const r = tab === 'guest' ? await api('/api/guest', { name }) : await api(tab === 'login' ? '/api/login' : '/api/register', { username: name, password: pw });
    if (r.error) setErr(r.error); else onDone();
  };
  return (
    <div className="panel auth">
      {title && <h2>{title}</h2>}
      <div className="tabs">
        {(['guest', 'login', 'register'] as const).map(t => <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setErr(''); }}>{t === 'guest' ? 'Play as guest' : t === 'login' ? 'Log in' : 'Sign up'}</button>)}
      </div>
      <input data-testid="auth-name" placeholder={tab === 'guest' ? 'Your name' : 'Username'} value={name} maxLength={20} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />
      {tab !== 'guest' && <input data-testid="auth-pw" type="password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} />}
      {err && <div className="err">{err}</div>}
      <button className="cta" data-testid="auth-go" onClick={go}>{tab === 'guest' ? 'Continue' : tab === 'login' ? 'Log in' : 'Create account'}</button>
      {tab === 'guest' && <p className="hint">No signup needed. Accounts keep your win stats.</p>}
    </div>
  );
}
