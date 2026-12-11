import { createClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'

const STAFF_ROLES = ['admin', 'moderator', 'listing_reviewer', 'seller_verifier', 'support'] as const
export type StaffRole = typeof STAFF_ROLES[number]

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value)
}

export async function getStaffContext(request: NextRequest) {
  const token = request.headers.get('authorization')?.match(/^Bearer\\s+(.+)$/i)?.[1]
  if (!token) return { ok: false as const, status: 401, error: 'Authentication required.' }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !anonKey || !serviceKey) {
    return { ok: false as const, status: 503, error: 'Server authorization is not configured.' }
  }

  const auth = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const { data, error } = await auth.auth.getUser(token)
  if (error || !data.user) return { ok: false as const, status: 401, error: 'Invalid or expired session.' }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const { data: assignments, error: rolesError } = await service
    .from('user_roles')
    .select('role')
    .eq('user_id', data.user.id)
    .is('revoked_at', null)

  if (rolesError) {
    console.error('Trusted role lookup failed:', rolesError)
    return { ok: false as const, status: 503, error: 'Could not verify staff permissions.' }
  }

  const roles = (assignments || []).map((item) => String(item.role)).filter(isStaffRole)
  if (roles.length === 0) return { ok: false as const, status: 403, error: 'Staff access required.' }

  return { ok: true as const, user: data.user, roles, service }
}
