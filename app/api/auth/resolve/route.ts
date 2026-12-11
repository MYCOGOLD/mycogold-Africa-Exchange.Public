import { NextResponse } from 'next/server'

export async function POST() {
  return NextResponse.json(
    { error: 'PHONE_LOGIN_UNAVAILABLE' },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  )
}
