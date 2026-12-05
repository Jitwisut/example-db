import { sharePreview } from '../../hosting/share.mjs'

export const onRequestGet = ({ request, env }) => sharePreview(request, env.VITE_SUPABASE_URL)
