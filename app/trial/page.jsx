'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BookOpen, CalendarDays, Check } from 'lucide-react'

export default function Trial() {
  const [mode, setMode] = useState('register')
  const signIn = mode !== 'register'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('mode')
    if (requested === 'signin' || requested === 'member') setMode(requested)
  }, [])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = Object.fromEntries(new FormData(event.currentTarget))
      const response = await fetch('/api/v1/' + (signIn ? 'login' : 'register'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      window.location.assign('/demo')
    } catch (err) {
      setError(err.message || 'The school service is unavailable. Try again.')
      setBusy(false)
    }
  }

  return <main className="entry trial-entry">
    <section className="welcome">
      <Link href="/" className="site-brand"><span><BookOpen size={22}/></span>Novbix School</Link>
      <div className="welcome-copy"><span className="eyebrow"><CalendarDays size={16} /> 30-DAY FREE TRIAL</span>
        <h1>Get your school workspace ready.</h1>
        <p>Register your school and complete setup to start your trial.</p>
      </div>
      <div className="welcome-footer"><Check size={18}/> No payment details required</div>
    </section>
    <section className="entry-options"><div>
      <h2>{mode === 'member' ? 'Teacher and student sign-in' : signIn ? 'Principal sign-in' : 'Start your free trial'}</h2>
      <form className="trial-form" onSubmit={submit} key={mode}>
        {!signIn && <><label>School name<input name="schoolName" autoComplete="organization" required maxLength={120}/></label>
          <label>Your name<input name="name" autoComplete="name" required maxLength={80}/></label></>}
        {mode === 'member' ? <>
          <label>School code<input name="schoolCode" required maxLength={16}/></label>
          <label>Username or admission number<input name="identifier" autoComplete="username" required maxLength={64}/></label>
        </> : <label>School email<input name="email" type="email" autoComplete="username" required maxLength={160}/></label>}
        <label>Password<input name="password" type="password" autoComplete={signIn ? 'current-password' : 'new-password'} required minLength={signIn ? undefined : 10} maxLength={128} /></label>
        {!signIn && <small>Use at least 10 characters.</small>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="site-btn" disabled={busy}>{busy ? 'Opening workspace...' : signIn ? 'Sign in' : 'Create school workspace'}</button>
      </form>
      {mode !== 'register' && <button className="text-btn" disabled={busy} onClick={() => { setMode('register'); setError('') }}>Create a trial workspace</button>}
      {mode !== 'signin' && <button className="text-btn" disabled={busy} onClick={() => { setMode('signin'); setError('') }}>Principal sign-in</button>}
      {mode !== 'member' && <button className="text-btn" disabled={busy} onClick={() => { setMode('member'); setError('') }}>Teacher or student sign-in</button>}
      <Link className="text-btn" href="/demo">Explore the demo first</Link>
    </div></section>
  </main>
}

