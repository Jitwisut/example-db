import { sharePreview } from '../../hosting/share.mjs'

export default (request) => sharePreview(request, Netlify.env.get('VITE_SUPABASE_URL'))
export const config = { path: '/api/share' }
