// Supabase Edge Function: Signed Stripe Webhook Receiver for Top-Up Fulfillment
// Verifies Stripe-Signature HMAC-SHA256 (supports multiple v1 keys during rotation)
// and calls service_role-only Postgres RPCs:
//   - checkout.session.completed / async_payment_succeeded -> public.credit_topup_order(...)
//   - charge.refunded / charge.dispute.closed (lost) -> public.reconcile_topup_reversal(...)
// Secrets required:
//   STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

const MAX_BODY_BYTES = 262_144 // 256 KB
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HEX64_RE = /^[0-9a-f]{64}$/

async function readBoundedText(req: Request, maxBytes: number): Promise<string | null> {
  const cl = Number(req.headers.get('content-length') ?? '0')
  if (Number.isFinite(cl) && cl > maxBytes) return null
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function verifyStripeSignature(payload: string, sigHeader: string, secret: string): Promise<boolean> {
  if (!sigHeader || sigHeader.length > 4096) return false
  let timestampStr = ''
  const v1Sigs: string[] = []
  for (const kv of sigHeader.split(',')) {
    const idx = kv.indexOf('=')
    if (idx <= 0) continue
    const k = kv.slice(0, idx).trim()
    const v = kv.slice(idx + 1).trim()
    if (k === 't' && !timestampStr) {
      timestampStr = v
    } else if (k === 'v1' && v) {
      v1Sigs.push(v.toLowerCase())
    }
  }
  if (!/^\d{9,12}$/.test(timestampStr) || v1Sigs.length === 0) return false
  const timestamp = Number(timestampStr)

  // Reject replay timestamps older than 5 minutes
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - timestamp)
  if (!Number.isFinite(ageSec) || ageSec > 300) return false

  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signed = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestampStr}.${payload}`))
  const computedHex = Array.from(new Uint8Array(signed))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  let matched = false
  for (const candidate of v1Sigs) {
    if (HEX64_RE.test(candidate) && timingSafeEqualHex(computedHex, candidate)) {
      matched = true
    }
  }
  return matched
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'POST' },
    })
  }

  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')
  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!webhookSecret || !stripeKey || !supaUrl || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Webhook not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // Reject missing/malformed signature header before reading the payload
  const sig = req.headers.get('stripe-signature') ?? ''
  if (!sig || !sig.includes('t=') || !sig.includes('v1=')) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid webhook signature' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const rawBody = await readBoundedText(req, MAX_BODY_BYTES)
  if (rawBody === null) {
    return new Response(JSON.stringify({ ok: false, error: 'Payload too large' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const valid = await verifyStripeSignature(rawBody, sig, webhookSecret)
  if (!valid) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid webhook signature' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  let event: {
    id?: string
    type?: string
    data?: {
      object?: {
        id?: string
        mode?: string
        charge?: unknown
        amount?: number
        amount_total?: number
        amount_refunded?: number
        currency?: string
        status?: string
        payment_intent?: unknown
        payment_status?: string
        client_reference_id?: string
        metadata?: { order_id?: string }
      }
    }
  }
  try {
    event = JSON.parse(rawBody)
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Malformed JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  if (!event?.id || typeof event.type !== 'string' || !event.data?.object) {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid event payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    const obj = event.data.object
    const ignored = () => Response.json({ ok: true, ignored: event.type })
    const headers = {
      'Content-Type': 'application/json',
      apikey: serviceKey,
      Authorization: 'Bearer ' + serviceKey,
    }

    async function rpc(name: string, args: Record<string, unknown>) {
      const result = await fetch(supaUrl + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(8000),
      })
      if (!result.ok) {
        const body = await result.text().catch(() => '')
        console.error(`[topup-webhook] RPC ${name} failed (${result.status}):`, body.slice(0, 300))
        throw new Error('Payment reconciliation failed')
      }
      return Response.json({ ok: true, result: await result.json() })
    }

    async function stripeGet(path: string) {
      const result = await fetch('https://api.stripe.com/v1/' + path, {
        headers: { Authorization: 'Bearer ' + stripeKey },
        signal: AbortSignal.timeout(8000),
      })
      if (!result.ok) {
        console.error(`[topup-webhook] Stripe GET ${path} failed (${result.status})`)
        throw new Error('Stripe lookup failed')
      }
      return result.json()
    }

    if (event.type.startsWith('checkout.session.')) {
      const orderId = (obj.metadata?.order_id || obj.client_reference_id || '').trim()
      if (!orderId || !UUID_RE.test(orderId)) return ignored()

      if (
        (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') &&
        obj.payment_status === 'paid'
      ) {
        if (obj.mode && obj.mode !== 'payment') return ignored()
        return await rpc('credit_topup_order', {
          p_order_id: orderId,
          p_provider_event_id: event.id,
          p_provider_session_id: typeof obj.id === 'string' ? obj.id : null,
          p_amount_total_satang:
            typeof obj.amount_total === 'number' && Number.isInteger(obj.amount_total) ? obj.amount_total : null,
          p_currency: typeof obj.currency === 'string' ? obj.currency : null,
        })
      }

      const status =
        event.type === 'checkout.session.expired'
          ? 'expired'
          : event.type === 'checkout.session.async_payment_failed'
            ? 'failed'
            : null
      if (!status) return ignored()

      const result = await fetch(
        supaUrl + '/rest/v1/topup_orders?id=eq.' + encodeURIComponent(orderId) + '&status=eq.pending',
        {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ status }),
          signal: AbortSignal.timeout(8000),
        },
      )
      if (!result.ok) throw new Error('Could not close checkout order')
      return Response.json({ ok: true })
    }

    const dispute = event.type === 'charge.dispute.closed' && obj.status === 'lost'
    if (!dispute && event.type !== 'charge.refunded') return ignored()

    let charge: {
      metadata?: { order_id?: string }
      payment_intent?: unknown
      amount?: number
      currency?: string
    } = obj
    if (dispute) {
      if (typeof obj.charge !== 'string' || !obj.charge.trim()) return ignored()
      charge = await stripeGet('charges/' + encodeURIComponent(obj.charge))
    }

    let orderId = typeof charge.metadata?.order_id === 'string' ? charge.metadata.order_id.trim() : ''
    if (!orderId && typeof charge.payment_intent === 'string' && charge.payment_intent.trim()) {
      const sessions = await stripeGet(
        'checkout/sessions?payment_intent=' + encodeURIComponent(charge.payment_intent),
      )
      const session = sessions?.data?.[0]
      orderId = String(session?.metadata?.order_id || session?.client_reference_id || '').trim()
    }
    if (!orderId || !UUID_RE.test(orderId)) return ignored()

    let amountSatang: number | undefined
    if (dispute) {
      const disputeCurrency = typeof obj.currency === 'string' ? obj.currency.trim().toLowerCase() : ''
      if (!disputeCurrency || disputeCurrency === 'thb') {
        amountSatang = obj.amount
      } else {
        // Dispute settled in non-THB currency: do not treat foreign minor units as THB satang.
        // Fall back to the original THB charge amount (or a ceiling clamped by reconcile_topup_reversal).
        const chargeCurrency = typeof charge.currency === 'string' ? charge.currency.trim().toLowerCase() : ''
        amountSatang =
          chargeCurrency === 'thb' && typeof charge.amount === 'number' && Number.isFinite(charge.amount) && charge.amount > 0
            ? Math.round(charge.amount)
            : 999_999_999
      }
    } else {
      const refundCurrency = typeof obj.currency === 'string' ? obj.currency.trim().toLowerCase() : ''
      if (refundCurrency && refundCurrency !== 'thb') {
        return ignored()
      }
      amountSatang = obj.amount_refunded
    }
    if (typeof amountSatang !== 'number' || !Number.isFinite(amountSatang) || amountSatang < 0) {
      return ignored()
    }

    return await rpc('reconcile_topup_reversal', {
      p_order_id: orderId,
      p_event_id: event.id,
      p_dispute_id: dispute && typeof obj.id === 'string' ? obj.id : null,
      p_amount_satang: Math.round(amountSatang),
    })
  } catch (err) {
    console.error('[topup-webhook] error:', err)
    return new Response(JSON.stringify({ ok: false, error: 'Webhook processing failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
