// Supabase Edge Function: Create Stripe Checkout Session (PromptPay QR + Card in THB)
// Secrets required:
//   STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   ALLOWED_ORIGINS (comma-separated) or PUBLIC_APP_URL
//   Optional for local dev only: ALLOW_DEV_ORIGINS=true

const DEFAULT_DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']
const MAX_BODY_BYTES = 8192
const PACKAGE_ID_RE = /^[a-z0-9_-]{2,48}$/i
const IDEM_KEY_RE = /^[a-z0-9_-]{8,64}$/i

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim()
  if (raw) {
    return raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => /^https?:\/\//i.test(o))
  }
  const pubUrl = Deno.env.get('PUBLIC_APP_URL')?.trim().replace(/\/+$/, '')
  if (pubUrl && /^https?:\/\//i.test(pubUrl)) {
    return [pubUrl]
  }
  if (Deno.env.get('ALLOW_DEV_ORIGINS') === 'true') {
    return DEFAULT_DEV_ORIGINS
  }
  return []
}

function buildCors(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
  if (origin) h['Access-Control-Allow-Origin'] = origin
  return h
}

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

Deno.serve(async (req: Request) => {
  const allowedOrigins = getAllowedOrigins()
  if (allowedOrigins.length === 0) {
    return new Response(JSON.stringify({ ok: false, error: 'Allowed origins not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const origin = req.headers.get('origin')
  const normalizedOrigin = origin ? origin.replace(/\/+$/, '') : null
  if (normalizedOrigin && !allowedOrigins.includes(normalizedOrigin)) {
    return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
    })
  }
  const cors = buildCors(normalizedOrigin)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json', Allow: 'POST, OPTIONS' },
    })
  }

  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')
  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!stripeKey || !supaUrl || !anonKey || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Payment checkout is not configured' }), {
      status: 503,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const authHeader = req.headers.get('authorization')?.trim() ?? ''
  const jwt = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : ''
  if (!jwt || jwt === anonKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Authentication required' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  try {
    // 1. Verify authenticated user via Supabase Auth
    const userRes = await fetch(`${supaUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` },
      signal: AbortSignal.timeout(6000),
    })
    if (!userRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid session' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const user = (await userRes.json()) as { id?: string; email?: string }
    if (!user?.id) {
      return new Response(JSON.stringify({ ok: false, error: 'User not found' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    const rawBody = await readBoundedText(req, MAX_BODY_BYTES)
    if (rawBody === null) {
      return new Response(JSON.stringify({ ok: false, error: 'Request body too large' }), {
        status: 413,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    let body: { packageId?: unknown; idempotencyKey?: unknown }
    try {
      body = JSON.parse(rawBody || '{}')
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Malformed JSON body' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    const packageId = typeof body?.packageId === 'string' ? body.packageId.trim() : ''
    if (!packageId || !PACKAGE_ID_RE.test(packageId)) {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid packageId' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    const serviceHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    }

    // 1a. Verify user profile exists (not deleted) and is not frozen from an unresolved chargeback
    const profRes = await fetch(
      `${supaUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,account_frozen`,
      { headers: serviceHeaders, signal: AbortSignal.timeout(6000) },
    )
    if (!profRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Checkout service temporarily unavailable' }), {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const profRows = (await profRes.json()) as Array<{ id?: string; account_frozen?: boolean }>
    const prof = Array.isArray(profRows) ? profRows[0] : undefined
    if (!prof?.id) {
      return new Response(JSON.stringify({ ok: false, error: 'Profile not found or deleted' }), {
        status: 403,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    if (prof.account_frozen) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Account is frozen due to an unresolved billing reversal' }),
        {
          status: 403,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      )
    }

    // 1b. Rate-limit pending checkout session creation per user (max 5 in 10 minutes)
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    const recentRes = await fetch(
      `${supaUrl}/rest/v1/topup_orders?user_id=eq.${encodeURIComponent(user.id)}&status=eq.pending&created_at=gte.${encodeURIComponent(tenMinAgo)}&select=id`,
      { headers: serviceHeaders, signal: AbortSignal.timeout(6000) },
    )
    if (!recentRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Checkout service temporarily unavailable' }), {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const recentPending = (await recentRes.json()) as Array<{ id: string }>
    if (Array.isArray(recentPending) && recentPending.length >= 5) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Too many pending checkout sessions — please wait a few minutes' }),
        {
          status: 429,
          headers: { ...cors, 'Content-Type': 'application/json' },
        },
      )
    }

    // 2. Read authoritative THB price & gem count from public.topup_packages
    const pkgRes = await fetch(
      `${supaUrl}/rest/v1/topup_packages?id=eq.${encodeURIComponent(packageId)}&is_active=eq.true&select=*`,
      { headers: serviceHeaders, signal: AbortSignal.timeout(6000) },
    )
    if (!pkgRes.ok) {
      return new Response(JSON.stringify({ ok: false, error: 'Could not load package catalog' }), {
        status: 503,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const pkgs = (await pkgRes.json()) as Array<{
      id: string
      label: string
      thai_label: string
      price_thb_satang: number
      gems_amount: number
      first_topup_bonus_gems: number
      bonus_gems: number
    }>
    const pkg = Array.isArray(pkgs) ? pkgs[0] : undefined
    if (!pkg) {
      return new Response(JSON.stringify({ ok: false, error: 'Unknown or inactive package' }), {
        status: 404,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    // 3. Create pending order row via service_role
    const clientKey =
      typeof body?.idempotencyKey === 'string' && IDEM_KEY_RE.test(body.idempotencyKey.trim())
        ? body.idempotencyKey.trim()
        : crypto.randomUUID()
    const idempotencyKey = `ord_${user.id}_${clientKey}`
    const orderRes = await fetch(`${supaUrl}/rest/v1/topup_orders`, {
      method: 'POST',
      headers: {
        ...serviceHeaders,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        user_id: user.id,
        package_id: pkg.id,
        provider: 'stripe',
        amount_thb_satang: pkg.price_thb_satang,
        first_bonus_expected: pkg.first_topup_bonus_gems,
        gems_expected: pkg.gems_amount + pkg.bonus_gems,
        status: 'pending',
        idempotency_key: idempotencyKey,
      }),
      signal: AbortSignal.timeout(6000),
    })
    if (!orderRes.ok) {
      console.error('[topup-checkout] order insert failed:', orderRes.status)
      return new Response(JSON.stringify({ ok: false, error: 'Failed to create pending order' }), {
        status: orderRes.status === 409 ? 409 : 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const createdRows = (await orderRes.json()) as Array<{ id: string }>
    const order = Array.isArray(createdRows) ? createdRows[0] : undefined
    if (!order?.id) {
      return new Response(JSON.stringify({ ok: false, error: 'Failed to create pending order' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    const safeOrigin = normalizedOrigin && allowedOrigins.includes(normalizedOrigin)
      ? normalizedOrigin
      : allowedOrigins[0]
    const successUrl = `${safeOrigin}/shop?topup=success&order=${encodeURIComponent(order.id)}`
    const cancelUrl = `${safeOrigin}/shop?topup=cancel&order=${encodeURIComponent(order.id)}`

    // 4. Create Stripe Checkout Session supporting PromptPay QR + Card in THB
    const form = new URLSearchParams()
    form.set('mode', 'payment')
    form.set('payment_method_types[0]', 'promptpay')
    form.set('payment_method_types[1]', 'card')
    form.set('line_items[0][price_data][currency]', 'thb')
    form.set('line_items[0][price_data][unit_amount]', String(pkg.price_thb_satang))
    form.set(
      'line_items[0][price_data][product_data][name]',
      `${pkg.label} (${pkg.gems_amount + pkg.bonus_gems} Astral Gems)`,
    )
    form.set('line_items[0][quantity]', '1')
    form.set('success_url', successUrl)
    form.set('cancel_url', cancelUrl)
    form.set('client_reference_id', order.id)
    form.set('metadata[order_id]', order.id)
    form.set('payment_intent_data[metadata][order_id]', order.id)
    form.set('metadata[user_id]', user.id)
    form.set('metadata[package_id]', pkg.id)
    if (user.email) form.set('customer_email', user.email)

    async function patchPending(values: Record<string, string>) {
      const response = await fetch(
        `${supaUrl}/rest/v1/topup_orders?id=eq.${encodeURIComponent(order!.id)}&status=eq.pending`,
        {
          method: 'PATCH',
          headers: { ...serviceHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
          signal: AbortSignal.timeout(6000),
        },
      )
      if (!response.ok) throw new Error('Failed to update checkout order')
    }

    let stripeJson: { id?: string; url?: string; error?: { message?: string } }
    try {
      const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + stripeKey,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey,
        },
        body: form,
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) {
        const errBody = await response.text().catch(() => '')
        console.error('[topup-checkout] Stripe error:', response.status, errBody.slice(0, 300))
        throw new Error('Stripe checkout creation failed')
      }
      stripeJson = (await response.json()) as { id?: string; url?: string }
      if (!stripeJson.id || !stripeJson.url || !stripeJson.url.startsWith('https://')) {
        throw new Error('Invalid Stripe checkout session response')
      }
    } catch (err) {
      console.error('[topup-checkout] session creation failed:', err)
      try {
        await patchPending({ status: 'failed' })
      } catch (patchErr) {
        console.error('[topup-checkout] failed to mark order failed:', patchErr)
      }
      return Response.json(
        { ok: false, error: 'Payment checkout is temporarily unavailable' },
        { status: 502, headers: cors },
      )
    }

    try {
      await patchPending({ provider_session_id: stripeJson.id })
    } catch (patchErr) {
      console.error('[topup-checkout] failed to store provider_session_id:', patchErr)
    }

    return new Response(
      JSON.stringify({
        ok: true,
        orderId: order.id,
        checkoutUrl: stripeJson.url,
        amountThbSatang: pkg.price_thb_satang,
        gemsExpected: pkg.gems_amount + pkg.bonus_gems,
      }),
      { headers: { ...cors, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    console.error('[topup-checkout] unexpected error:', err)
    return new Response(JSON.stringify({ ok: false, error: 'Unexpected checkout error' }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }
})
