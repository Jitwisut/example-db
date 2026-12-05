import { sharePreview } from '../hosting/share.mjs'

export default { fetch(request) { return sharePreview(request, process.env.VITE_SUPABASE_URL) } }
