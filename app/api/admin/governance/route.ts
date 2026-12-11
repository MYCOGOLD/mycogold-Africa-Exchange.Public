import { NextRequest, NextResponse } from 'next/server'
import { getStaffContext, type StaffRole } from '../../../../lib/admin-auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const json = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, {
  status,
  headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' },
})

const has = (roles: StaffRole[], allowed: StaffRole[]) => roles.some(role => allowed.includes(role))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PRIVILEGED_ROLES = ['admin', 'moderator', 'listing_reviewer', 'seller_verifier', 'support'] as const

export async function GET(request: NextRequest) {
  const auth = await getStaffContext(request)
  if (!auth.ok) return json({ error: auth.error }, auth.status)

  try {
    const [listingsResult, tradesResult, verificationsResult, auditResult] = await Promise.all([
      auth.service.from('listings').select('*').order('created_at', { ascending: false }).limit(100),
      auth.service.from('trades').select('*').order('created_at', { ascending: false }).limit(100),
      auth.service.from('seller_verifications').select('seller_id,status,reviewed_by,reviewed_at,notes,created_at,updated_at').order('updated_at', { ascending: false }).limit(200),
      auth.service.from('admin_audit_logs').select('id,actor_id,action,target_type,target_id,metadata,created_at').order('created_at', { ascending: false }).limit(100),
    ])
    const failure = listingsResult.error || tradesResult.error || verificationsResult.error || auditResult.error
    if (failure) {
      console.error('Admin governance read failed:', failure)
      return json({ error: 'Could not load governance workspace.' }, 500)
    }

    const listingRows = listingsResult.data || []
    const verificationRows = verificationsResult.data || []
    const sellerIds = [...new Set([
      ...listingRows.map(row => row.seller_id),
      ...verificationRows.map(row => row.seller_id),
    ].filter((value): value is string => typeof value === 'string'))]

    const profilesResult = sellerIds.length
      ? await auth.service.from('profiles').select('id,name,phone').in('id', sellerIds)
      : { data: [], error: null }
    if (profilesResult.error) return json({ error: 'Could not load seller profile details.' }, 500)
    const profiles = new Map((profilesResult.data || []).map(profile => [profile.id, profile]))
    const verificationMap = new Map(verificationRows.map(row => [row.seller_id, row]))

    const sellers = sellerIds.map(sellerId => ({
      seller_id: sellerId,
      name: profiles.get(sellerId)?.name || 'Unnamed seller',
      phone: profiles.get(sellerId)?.phone || null,
      verification: verificationMap.get(sellerId) || { status: 'pending', reviewed_at: null, notes: null },
    }))

    let roleAssignments: Record<string, unknown>[] = []
    if (auth.roles.includes('admin')) {
      const roleResult = await auth.service.from('user_roles')
        .select('user_id,role,granted_by,created_at,revoked_at')
        .is('revoked_at', null)
        .order('created_at', { ascending: false })
        .limit(200)
      if (roleResult.error) return json({ error: 'Could not load staff role assignments.' }, 500)
      roleAssignments = roleResult.data || []
    }

    return json({
      listings: listingRows.map(listing => {
        const seller = profiles.get(listing.seller_id)
        return { ...listing, seller_phone: seller?.phone || null, seller_profile_name: seller?.name || null }
      }),
      trades: tradesResult.data || [],
      sellers,
      auditLogs: auditResult.data || [],
      roleAssignments,
      permissions: {
        canModerateListings: has(auth.roles, ['admin', 'moderator', 'listing_reviewer']),
        canVerifySellers: has(auth.roles, ['admin', 'moderator', 'seller_verifier']),
        canManageRoles: auth.roles.includes('admin'),
      },
    })
  } catch (error) {
    console.error('Admin governance request failed:', error)
    return json({ error: 'Unable to load governance workspace.' }, 500)
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await getStaffContext(request)
  if (!auth.ok) return json({ error: auth.error }, auth.status)

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return json({ error: 'A valid JSON request is required.' }, 400)
  const action = body.action

  try {
    if (action === 'moderate_listing') {
      if (!has(auth.roles, ['admin', 'moderator', 'listing_reviewer'])) return json({ error: 'Listing reviewer permission required.' }, 403)
      const id = typeof body.id === 'string' ? body.id : ''
      const status = body.status
      if (!UUID.test(id)) return json({ error: 'A valid listing ID is required.' }, 400)
      if (status !== 'active' && status !== 'inactive') return json({ error: 'Status must be active or inactive.' }, 400)
      if (status === 'active' && body.sellerContactConfirmed !== true) {
        return json({ error: 'Confirm that you manually contacted and checked the seller before approval.' }, 400)
      }
      const { data, error } = await auth.service.rpc('moderate_listing', {
        p_listing_id: id,
        p_status: status,
        p_actor_id: auth.user.id,
        p_seller_contact_confirmed: status === 'active' && body.sellerContactConfirmed === true,
      })
      if (error) {
        console.error('Listing moderation failed:', error)
        return json({ error: error.message.includes('Seller') ? error.message : 'Could not update listing.' }, 400)
      }
      return json({ listing: data })
    }

    if (action === 'verify_seller' || action === 'reject_seller') {
      if (!has(auth.roles, ['admin', 'moderator', 'seller_verifier'])) return json({ error: 'Seller verifier permission required.' }, 403)
      const sellerId = typeof body.sellerId === 'string' ? body.sellerId : ''
      if (!UUID.test(sellerId)) return json({ error: 'A valid seller account ID is required.' }, 400)
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : null
      const { data, error } = await auth.service.rpc('review_seller_verification', {
        p_seller_id: sellerId,
        p_status: action === 'verify_seller' ? 'verified' : 'rejected',
        p_actor_id: auth.user.id,
        p_notes: notes,
      })
      if (error) {
        console.error('Seller verification failed:', error)
        return json({ error: 'Could not update seller verification.' }, 400)
      }
      return json({ verification: data })
    }

    if (action === 'grant_role' || action === 'revoke_role') {
      if (!auth.roles.includes('admin')) return json({ error: 'Only an administrator can manage staff roles.' }, 403)
      const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId : ''
      const role = typeof body.role === 'string' ? body.role : ''
      if (!UUID.test(targetUserId)) return json({ error: 'A valid target account ID is required.' }, 400)
      if (!(PRIVILEGED_ROLES as readonly string[]).includes(role)) return json({ error: 'Unsupported staff role.' }, 400)
      const { data, error } = await auth.service.rpc(action === 'grant_role' ? 'grant_user_role' : 'revoke_user_role', {
        p_target_user_id: targetUserId,
        p_role: role,
        p_actor_id: auth.user.id,
      })
      if (error) {
        console.error('Staff role change failed:', error)
        return json({ error: error.message.includes('final active admin') ? error.message : 'Could not change staff role.' }, 400)
      }
      return json({ roleAssignment: data })
    }

    return json({ error: 'Unsupported governance action.' }, 400)
  } catch (error) {
    console.error('Admin governance mutation failed:', error)
    return json({ error: 'Unable to process governance action.' }, 500)
  }
}
