import { sharePreview } from '../../hosting/share.mjs'

export const onRequest = ({ request, env }) => sharePreview(request, env.VITE_SUPABASE_URL)
