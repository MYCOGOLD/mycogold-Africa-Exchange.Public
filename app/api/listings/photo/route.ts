import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_IMAGE_BYTES = 400 * 1024

function reply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      Vary: 'Authorization',
    },
  })
}

function detectImage(bytes: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  return null
}

export async function POST(request: NextRequest) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return reply({ error: 'Authentication required.' }, 401)

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES + 64 * 1024) {
    return reply({ error: 'Compressed image exceeds the 400 KB limit.' }, 413)
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !anonKey || !serviceKey) {
    return reply({ error: 'Secure image upload is not configured on the server.' }, 503)
  }

  try {
    const authClient = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const { data, error } = await authClient.auth.getUser(token)
    if (error || !data.user) return reply({ error: 'Invalid session.' }, 401)

    const admin = createClient(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const { data: uploadAllowed, error: rateLimitError } = await admin.rpc(
      'consume_listing_upload_limit',
      { p_user_id: data.user.id, p_limit: 10, p_window_seconds: 3600 },
    )
    if (rateLimitError) {
      console.error('Listing upload rate limit check failed:', rateLimitError)
      return reply({ error: 'Secure upload service is temporarily unavailable.' }, 503)
    }
    if (uploadAllowed !== true) {
      return reply({ error: 'Upload limit reached. Try again later.' }, 429)
    }

    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return reply({ error: 'An image file is required.' }, 400)
    if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
      return reply({ error: 'Image must be between 1 byte and 400 KB.' }, 400)
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    const detectedType = detectImage(bytes)
    if (!detectedType || detectedType !== file.type) {
      return reply({ error: 'Image content does not match an allowed JPEG, PNG, or WebP file.' }, 415)
    }

    let sanitizedImage: Buffer
    try {
      const image = sharp(bytes, {
        failOn: 'warning',
        limitInputPixels: 25_000_000,
        sequentialRead: true,
      })
      const metadata = await image.metadata()
      if (
        !metadata.width ||
        !metadata.height ||
        metadata.width > 8192 ||
        metadata.height > 8192 ||
        !['jpeg', 'png', 'webp'].includes(metadata.format || '')
      ) {
        return reply({ error: 'Image dimensions or format are not supported.' }, 415)
      }

      // Re-encode to strip metadata, normalize orientation and enforce the mobile payload budget.
      let quality = 82
      let width = Math.min(metadata.width, 1600)
      sanitizedImage = Buffer.alloc(0)
      for (let attempt = 0; attempt < 6; attempt++) {
        sanitizedImage = await sharp(bytes, { failOn: 'warning', limitInputPixels: 25_000_000, sequentialRead: true })
          .rotate()
          .flatten({ background: '#ffffff' })
          .resize({ width, height: 1600, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality, mozjpeg: true })
          .toBuffer()
        if (sanitizedImage.length <= MAX_IMAGE_BYTES) break
        quality = Math.max(42, quality - 8)
        if (quality === 42) width = Math.max(800, Math.round(width * 0.82))
      }
    } catch {
      return reply({ error: 'Image could not be decoded safely.' }, 415)
    }

    if (sanitizedImage.length > MAX_IMAGE_BYTES) {
      return reply({ error: 'Processed image exceeds the 400 KB limit.' }, 413)
    }

    const objectPath = `${data.user.id}/${randomUUID()}.jpg`
    const { error: uploadError } = await admin.storage
      .from('produce-listings')
      .upload(objectPath, sanitizedImage, {
        contentType: 'image/jpeg',
        cacheControl: '3600',
        upsert: false,
      })

    if (uploadError) {
      console.error('Produce image upload failed:', uploadError)
      return reply({ error: 'Image upload failed. Please try again.' }, 500)
    }

    return reply({ path: objectPath, sizeBytes: sanitizedImage.length, contentType: 'image/jpeg' })
  } catch (error) {
    console.error('Produce image upload request failed:', error)
    return reply({ error: 'Unable to process image upload.' }, 500)
  }
}

/** Authenticated compensation endpoint for failed multi-photo listing submissions. */
export async function DELETE(request: NextRequest) {
  const token = request.headers.get('authorization')?.split(/\s+/)[1]
  if (!token) return reply({ error: 'Authentication required.' }, 401)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY
  if (!url || !anonKey || !serviceKey) return reply({ error: 'Secure image upload is not configured.' }, 503)
  try {
    const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
    const { data, error } = await authClient.auth.getUser(token)
    if (error || !data.user) return reply({ error: 'Invalid session.' }, 401)
    const body = await request.json().catch(() => null)
    const paths = body && Array.isArray(body.paths) ? body.paths : []
    if (paths.length > 6 || paths.some((path: unknown) => typeof path !== 'string' || !path.startsWith(data.user.id + '/') || path.includes('..') || path.length > 300)) return reply({ error: 'Invalid cleanup request.' }, 400)
    if (!paths.length) return reply({ removed: 0 })
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    const { error: removeError } = await admin.storage.from('produce-listings').remove(paths)
    if (removeError) { console.error('Produce image cleanup failed:', removeError); return reply({ error: 'Uploaded images could not be cleaned up.' }, 500) }
    return reply({ removed: paths.length })
  } catch (error) {
    console.error('Produce image cleanup request failed:', error)
    return reply({ error: 'Unable to clean up uploaded images.' }, 500)
  }
}