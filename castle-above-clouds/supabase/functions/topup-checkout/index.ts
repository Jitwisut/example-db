// Supabase Edge Function: Create Stripe Checkout Session (PromptPay QR + Card in THB)
// Secrets required:
//   STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   ALLOWED_ORIGINS (comma-separated)

const DEFAULT_DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim()
  if (!raw) return DEFAULT_DEV_ORIGINS
  return raw.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin')
  if (origin && !getAllowedOrigins().includes(origin.replace(/\/+$/, ''))) {
    return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', Vary: 'Origin' },
    })
  }
  const cors = buildCors(origin)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...cors, 'Content-Type': 'application/json' },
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

    const body = (await req.json()) as { packageId?: string; returnUrl?: string }
    const packageId = String(body?.packageId ?? '').trim()
    if (!packageId) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing packageId' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    // 2. Read authoritative THB price & gem count from public.topup_packages
    const pkgRes = await fetch(
      `${supaUrl}/rest/v1/topup_packages?id=eq.${encodeURIComponent(packageId)}&is_active=eq.true&select=*`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } },
    )
    const pkgs = (await pkgRes.json()) as Array<{
      id: string
      label: string
      thai_label: string
      price_thb_satang: number
      gems_amount: number
      first_topup_bonus_gems: number
      bonus_gems: number
    }>
    const pkg = pkgs[0]
    if (!pkg) {
      return new Response(JSON.stringify({ ok: false, error: 'Unknown or inactive package' }), {
        status: 404,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    // 3. Create pending order row via service_role
    const idempotencyKey = `ord_${user.id}_${crypto.randomUUID()}`
    const orderRes = await fetch(`${supaUrl}/rest/v1/topup_orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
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
    })
    const createdRows = (await orderRes.json()) as Array<{ id: string }>
    const order = createdRows[0]
    if (!orderRes.ok || !order?.id) {
      return new Response(JSON.stringify({ ok: false, error: 'Failed to create pending order' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    const safeOrigin = origin && getAllowedOrigins().includes(origin.replace(/\/+$/, ''))
      ? origin.replace(/\/+$/, '')
      : getAllowedOrigins()[0]
    const successUrl = `${safeOrigin}/shop?topup=success&order=${order.id}`
    const cancelUrl = `${safeOrigin}/shop?topup=cancel&order=${order.id}`

    // 4. Create Stripe Checkout Session supporting PromptPay QR + Card in THB
    const form = new URLSearchParams()
    form.set('mode', 'payment')
    form.set('payment_method_types[0]', 'promptpay')
    form.set('payment_method_types[1]', 'card')
    form.set('line_items[0][price_data][currency]', 'thb')
    form.set('line_items[0][price_data][unit_amount]', String(pkg.price_thb_satang))
    form.set('line_items[0][price_data][product_data][name]', `${pkg.label} (${pkg.gems_amount + pkg.bonus_gems} Astral Gems)`)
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
      const response = await fetch(supaUrl + '/rest/v1/topup_orders?id=eq.' + order.id + '&status=eq.pending', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', apikey: serviceKey!, Authorization: 'Bearer ' + serviceKey },
        body: JSON.stringify(values),
      })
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
      })
      stripeJson = await response.json()
      if (!response.ok || !stripeJson.id || !stripeJson.url) throw new Error(stripeJson.error?.message ?? 'Stripe checkout creation failed')
    } catch (err) {
      await patchPending({ status: 'failed' })
      return Response.json({ ok: false, error: err instanceof Error ? err.message : 'Checkout unavailable' }, { status: 502, headers: cors })
    }
    await patchPending({ provider_session_id: stripeJson.id })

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
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Unexpected error' }),
      { status: 500, headers: { ...cors, 'Content-Type': 'application/json' } },
    )
  }
})
