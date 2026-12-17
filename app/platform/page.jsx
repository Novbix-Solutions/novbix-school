'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'

const money = value => 'PKR ' + (value / 100).toLocaleString('en-PK')

async function request(path, method = 'GET', body) {
  const response = await fetch('/api/v1/platform/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: JSON.stringify(body) })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.error || 'The platform service is unavailable. Refresh when the API is ready.'), { status: response.status })
  }
  return data
}

export default function Platform() {
  const [model, setModel] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    request('schools').then(data => {
      if (active) setModel(data)
    }).catch(error => {
      if (active && error.status !== 401) setError(error.message)
    })
    return () => { active = false }
  }, [])
  async function perform(event, action) {
    event?.preventDefault()
    const form = event?.currentTarget
    setError('')
    setNotice('')
    setBusy(true)
    try { await action(form ? Object.fromEntries(new FormData(form)) : undefined) }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }
  if (!model) return <main className="content"><section className="panel">
    <div className="panel-head"><div><h1>Novbix IT Solutions</h1><p>Platform administrator sign-in</p></div><Link href="/">Novbix School</Link></div>
    {error && <p className="ops-body error" role="alert">{error}</p>}
    <form className="ops-form" onSubmit={event => perform(event, async body => {
      await request('login', 'POST', body)
      setModel(await request('schools'))
    })}>
      <label>Administrator email<input name="email" type="email" autoComplete="username" required maxLength={160}/></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={160}/></label>
      <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
      <button className="primary" disabled={busy}>Sign in</button>
    </form>
  </section></main>

  return <main className="content"><div className="page-heading"><div><h1>Novbix IT Solutions</h1><p>Platform administration</p></div>
    <button className="secondary" disabled={busy} onClick={() => perform(null, async () => { await request('logout', 'POST'); setModel(null) })}>Sign out</button></div>
    {error && <p className="message error" role="alert">{error}</p>}
    {notice && <p className="message success" role="status">{notice}</p>}
    <div className="metrics"><div className="metric"><div><span>Registered schools</span><strong>{model.schools.length}</strong></div></div>
      <div className="metric"><div><span>Trialing schools</span><strong>{model.schools.filter(s => s.status === 'Trialing').length}</strong></div></div>
      <div className="metric"><div><span>Verified collections</span><strong>{money(model.verifiedMinor)}</strong></div></div></div>
    <div className="operations"><section className="panel"><div className="panel-head"><h2>Schools and payment verification</h2></div>
      <div className="notice-list">{model.schools.map(school => <article key={school.schoolId}>
        <h3>{school.schoolName}</h3><p>{school.status} / {school.students} students / {school.teachers} teachers</p>
        {school.subscriptionPayments.map(payment => {
          const path = 'schools/' + school.schoolId + '/payments/' + payment.id
          return <div key={payment.id}><p>{payment.planName} / {money(payment.amountMinor)} / {payment.status} / {payment.method} / Reference {payment.reference}</p>
            <a className="secondary" href={'/api/v1/platform/' + path + '/proof'}>Download proof</a>
            {payment.status === 'Pending' && <form className="ops-form" onSubmit={event => perform(event, async body => {
              await request(path, 'PATCH', body)
              setModel(await request('schools'))
              setNotice('Payment review saved.')
            })}>
              <label>Decision<select name="status"><option value="Verified">Verify payment</option><option value="Rejected">Reject payment</option></select></label>
              <label>Verification note<input name="note" required maxLength={400}/></label>
              <button className="primary" disabled={busy}>Save decision</button>
            </form>}
          </div>
        })}
      </article>)}{!model.schools.length && <p>No schools registered yet.</p>}</div>
    </section>
    <section className="panel"><div className="panel-head"><h2>Subscription plans</h2></div>
      {model.plans.map(plan => <form key={plan.id} className="ops-form" onSubmit={event => perform(event, async fields => {
        await request('plans/' + plan.id, 'PUT', { name: fields.name, monthlyMinor: Math.round(Number(fields.monthly) * 100),
          studentLimit: Number(fields.studentLimit), enabled: fields.enabled === 'true' })
        setModel(await request('schools'))
        setNotice('Plan updated.')
      })}>
        <label>Plan name<input name="name" defaultValue={plan.name} maxLength={80} required/></label>
        <label>Monthly price (PKR)<input name="monthly" type="number" min="1" step="0.01" defaultValue={plan.monthlyMinor / 100} required/></label>
        <label>Student limit<input name="studentLimit" type="number" min="1" defaultValue={plan.studentLimit} required/></label>
        <label>Status<select name="enabled" defaultValue={String(plan.enabled)}><option value="true">Available</option><option value="false">Hidden</option></select></label>
        <button className="secondary" disabled={busy}>Save plan</button>
      </form>)}
    </section></div>
  </main>
}
