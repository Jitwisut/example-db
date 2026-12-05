// Supabase Edge Function: Signed Stripe Webhook Receiver for Top-Up Fulfillment
// Verifies Stripe-Signature HMAC-SHA256 and calls service_role-only Postgres RPCs:
//   - checkout.session.completed -> public.credit_topup_order(p_order_id, p_provider_event_id)
//   - charge.refunded -> public.refund_topup_order(p_order_id, p_provider_event_id)
// Secrets required: STRIPE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

async function verifyStripeSignature(payload: string, sigHeader: string, secret: string): Promise<boolean> {
  const parts = Object.fromEntries(
    sigHeader.split(',').map((kv) => {
      const idx = kv.indexOf('=')
      return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ['', '']
    }),
  )
  const timestamp = Number(parts.t)
  const expectedSig = parts.v1
  if (!timestamp || !expectedSig) return false

  // Reject replay timestamps older than 5 minutes
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - timestamp)
  if (ageSec > 300) return false

  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signed = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${payload}`))
  const computedHex = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  if (computedHex.length !== expectedSig.length) return false
  let diff = 0
  for (let i = 0; i < computedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ expectedSig.charCodeAt(i)
  }
  return diff === 0
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!webhookSecret || !supaUrl || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Webhook not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const sig = req.headers.get('stripe-signature') ?? ''
  const rawBody = await req.text()
  const valid = await verifyStripeSignature(rawBody, sig, webhookSecret)
  if (!valid) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid webhook signature' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    const event = JSON.parse(rawBody) as {
      id: string; type: string
      data: { object: {
        id: string; charge?: string; amount?: number; amount_refunded?: number; status?: string
        payment_intent?: string; payment_status?: string; client_reference_id?: string
        metadata?: { order_id?: string }
      } }
    }
    const obj = event.data.object
    const ignored = () => Response.json({ ok: true, ignored: event.type })
    const headers = { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: 'Bearer ' + serviceKey }
    async function rpc(name: string, args: Record<string, unknown>) {
      const result = await fetch(supaUrl + '/rest/v1/rpc/' + name, { method: 'POST', headers, body: JSON.stringify(args) })
      if (!result.ok) throw new Error('Payment reconciliation failed')
      return Response.json({ ok: true, result: await result.json() })
    }
    async function stripeGet(path: string) {
      const key = Deno.env.get('STRIPE_SECRET_KEY')
      if (!key) throw new Error('Stripe lookup not configured')
      const result = await fetch('https://api.stripe.com/v1/' + path, { headers: { Authorization: 'Bearer ' + key } })
      if (!result.ok) throw new Error('Stripe lookup failed')
      return result.json()
    }

    if (event.type.startsWith('checkout.session.')) {
      const orderId = obj.metadata?.order_id || obj.client_reference_id
      if (!orderId) return ignored()
      if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && obj.payment_status === 'paid') {
        return await rpc('credit_topup_order', { p_order_id: orderId, p_provider_event_id: event.id })
      }
      const status = event.type === 'checkout.session.expired' ? 'expired'
        : event.type === 'checkout.session.async_payment_failed' ? 'failed' : null
      if (!status) return ignored()
      const result = await fetch(supaUrl + '/rest/v1/topup_orders?id=eq.' + encodeURIComponent(orderId) + '&status=eq.pending', {
        method: 'PATCH', headers, body: JSON.stringify({ status }),
      })
      if (!result.ok) throw new Error('Could not close checkout order')
      return Response.json({ ok: true })
    }

    const dispute = event.type === 'charge.dispute.closed' && obj.status === 'lost'
    if (!dispute && event.type !== 'charge.refunded') return ignored()
    const charge = dispute ? await stripeGet('charges/' + encodeURIComponent(obj.charge!)) : obj
    let orderId = charge.metadata?.order_id
    if (!orderId && charge.payment_intent) {
      // Sessions created before the metadata fix still carry the order reference.
      const sessions = await stripeGet('checkout/sessions?payment_intent=' + encodeURIComponent(charge.payment_intent))
      const session = sessions.data?.[0]
      orderId = session?.metadata?.order_id || session?.client_reference_id
    }
    if (!orderId) return ignored()
    return await rpc('reconcile_topup_reversal', {
      p_order_id: orderId, p_event_id: event.id, p_dispute_id: dispute ? obj.id : null,
      p_amount_satang: dispute ? obj.amount : obj.amount_refunded,
    })
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }
})
