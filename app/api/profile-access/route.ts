import { NextRequest, NextResponse } from 'next/server'
import { getStaffContext } from '../../../lib/admin-auth'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const result = await getStaffContext(request)
  if (!result.ok) {
    return NextResponse.json({ isStaff: false, error: result.error }, {
      status: result.status,
      headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' },
    })
  }
  return NextResponse.json({
    isStaff: true,
    roles: result.roles,
    isAdmin: result.roles.includes('admin'),
  }, {
    headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' },
  })
}
