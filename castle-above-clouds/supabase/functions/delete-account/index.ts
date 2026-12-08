// Supabase Edge Function: Full PDPA / GDPR Account Erasure
// 1. Verifies the signed-in user JWT
// 2. Calls public.delete_my_account_data() under the user's JWT (tombstones deleted_accounts,
//    erases profile, worlds, and authored guest lanterns while preserving legal/anti-abuse ledgers)
// 3. Removes uploaded thumbnails in Storage bucket `world-thumbnails/<userId>/`
// 4. Permanently deletes the auth.users identity via Supabase Auth Admin API
//
// Secrets required:
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   ALLOWED_ORIGINS (comma-separated) or PUBLIC_APP_URL

const DEFAULT_DEV_ORIGINS = ['http://localhost:5180', 'http://127.0.0.1:5180']

function getAllowedOrigins(): string[] {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim()
  if (raw) {
    return raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter((o) => /^https?:\/\//i.test(o))
  }
  const pubUrl = Deno.env.get('PUBLIC_APP_URL')?.trim().replace(/\/+$/, '')
  if (pubUrl && /^https?:\/\//i.test(pubUrl)) return [pubUrl]
  if (Deno.env.get('ALLOW_DEV_ORIGINS') === 'true') return DEFAULT_DEV_ORIGINS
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

  const supaUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supaUrl || !anonKey || !serviceKey) {
    return new Response(JSON.stringify({ ok: false, error: 'Account erasure service is not configured' }), {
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
    // 1. Verify user JWT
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
    const user = (await userRes.json()) as { id?: string }
    if (!user?.id) {
      return new Response(JSON.stringify({ ok: false, error: 'User not found' }), {
        status: 401,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    // 2. Erase application profile, worlds, and lanterns + write deleted_accounts tombstone
    const rpcRes = await fetch(`${supaUrl}/rest/v1/rpc/delete_my_account_data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${jwt}`,
      },
      body: '{}',
      signal: AbortSignal.timeout(8000),
    })
    if (!rpcRes.ok) {
      console.error('[delete-account] delete_my_account_data failed:', rpcRes.status)
      return new Response(JSON.stringify({ ok: false, error: 'Failed to erase account data' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }
    const rpcData = (await rpcRes.json()) as { worldsRemoved?: number }

    const serviceHeaders = {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    }

    // 3. Best-effort delete user's uploaded Storage thumbnails under world-thumbnails/<userId>
    try {
      const limit = 200
      let offset = 0
      for (let page = 0; page < 25; page++) {
        const listRes = await fetch(`${supaUrl}/storage/v1/object/list/world-thumbnails`, {
          method: 'POST',
          headers: serviceHeaders,
          body: JSON.stringify({ prefix: user.id, limit, offset }),
          signal: AbortSignal.timeout(6000),
        })
        if (!listRes.ok) {
          console.error('[delete-account] thumbnail list failed:', listRes.status)
          break
        }
        const files = (await listRes.json()) as Array<{ id?: string | null; name?: string }>
        if (!Array.isArray(files) || files.length === 0) break
        const prefixes = files
          .filter((f) => f && f.id !== null && typeof f.name === 'string' && f.name.length > 0)
          .map((f) => `${user.id}/${f.name}`)
        if (prefixes.length > 0) {
          const delRes = await fetch(`${supaUrl}/storage/v1/object/world-thumbnails`, {
            method: 'DELETE',
            headers: serviceHeaders,
            body: JSON.stringify({ prefixes }),
            signal: AbortSignal.timeout(6000),
          })
          if (!delRes.ok) {
            console.error('[delete-account] thumbnail batch delete failed:', delRes.status)
            break
          }
        }
        if (files.length < limit) break
        // Only advance offset for skipped folder placeholders; deleted objects shift remaining entries left
        const skipped = files.length - prefixes.length
        if (skipped === files.length) offset += limit
        else offset += skipped
      }
    } catch (storageErr) {
      console.error('[delete-account] thumbnail cleanup failed (continuing):', storageErr)
    }

    // 4. Permanently remove auth.users identity (hard delete)
    const adminRes = await fetch(`${supaUrl}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, {
      method: 'DELETE',
      headers: serviceHeaders,
      body: JSON.stringify({ should_soft_delete: false }),
      signal: AbortSignal.timeout(8000),
    })
    if (!adminRes.ok && adminRes.status !== 404) {
      console.error('[delete-account] auth admin delete failed:', adminRes.status)
      return new Response(
        JSON.stringify({
          ok: false,
          deleted: false,
          authDeleted: false,
          worldsRemoved: Number(rpcData?.worldsRemoved ?? 0),
          error: 'Failed to delete authentication identity',
        }),
        { status: 502, headers: { ...cors, 'Content-Type': 'application/json' } },
      )
    }

    return new Response(
      JSON.stringify({
        ok: true,
        deleted: true,
        authDeleted: true,
        worldsRemoved: Number(rpcData?.worldsRemoved ?? 0),
      }),
      { headers: { ...cors, 'Content-Type': 'application/json' } },
    )
  } catch (err) {
    console.error('[delete-account] unexpected error:', err)
    return new Response(JSON.stringify({ ok: false, error: 'Account erasure failed' }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }
})
