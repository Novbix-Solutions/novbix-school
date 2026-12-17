'use client'

import { useEffect, useState } from 'react'

export default function Subscription({ api, updated }) {
  const [model, setModel] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { api('v1/subscription').then(setModel).catch(error => setError(error.message)) }, [api])

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    const { planId, method, reference, file } = Object.fromEntries(new FormData(form))
    setError('')
    setNotice('')
    if (!file?.size || file.size > 300000) return setError('Choose a PNG or JPEG proof under 300 KB.')
    setBusy(true)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const chunks = []
      for (let start = 0; start < bytes.length; start += 8192) chunks.push(String.fromCharCode(...bytes.subarray(start, start + 8192)))
      await api('v1/subscription', { method: 'POST', body: JSON.stringify({ planId, method, reference, proof: btoa(chunks.join('')) }) })
      setModel(await api('v1/subscription'))
      await updated()
      setNotice('Payment proof submitted for manual verification.')
      form.reset()
    } catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }

  if (!model) return <p role="status">{error || 'Loading subscription...'}</p>
  return <div className="operations">
    {error && <p className="message error" role="alert">{error}</p>}
    {notice && <p className="message success" role="status">{notice}</p>}
    <section className="panel">
      <div className="panel-head"><div><h2>School subscription</h2><p>{model.status}{model.endsAt ? ' / Access ends ' + new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' }).format(new Date(model.endsAt)) : ''}</p></div></div>
      {model.available && model.methods.length && model.plans.length ? <>
        <ul className="ops-body">{model.methods.map(item => <li key={item.method}>{item.method} / {item.instructions}</li>)}</ul>
        <form className="ops-form" onSubmit={submit}>
          <label>Monthly plan<select name="planId">{model.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name} / PKR {plan.monthlyMinor / 100} / {plan.studentLimit} students</option>)}</select></label>
          <label>Payment method<select name="method">{model.methods.map(item => <option key={item.method}>{item.method}</option>)}</select></label>
          <label>Transaction reference<input name="reference" maxLength={120} required/></label>
          <label>Proof of payment<input name="file" type="file" accept=".png,.jpg,.jpeg" required/></label>
          <button className="primary" disabled={busy || model.payments.some(item => item.status === 'Pending')}>Submit payment proof</button>
        </form>
      </> : <p className="empty">Contact Novbix IT Solutions for subscription payment instructions.</p>}
    </section>
    <section className="panel"><div className="panel-head"><h2>Billing history</h2></div>
      <div className="notice-list">{model.payments.map(payment => <article key={payment.id}><h3>{payment.planName} / PKR {payment.amountMinor / 100}</h3>
        <p>{payment.status} / {payment.method} / {payment.reference}</p>{payment.note && <p>{payment.note}</p>}
        {payment.status === 'Verified' && <a className="secondary" href={'/api/v1/subscription/' + encodeURIComponent(payment.id) + '/receipt'}>Download receipt</a>}
      </article>)}
      {!model.payments.length && <p>No subscription payments yet.</p>}</div>
    </section>
  </div>
}
