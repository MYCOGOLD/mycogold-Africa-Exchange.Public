'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { createClient, type Listing } from '../lib/supabase'
import { formatPrice } from '../lib/priceRules'
import { compressProducePhoto, MAX_PRODUCE_PHOTOS, MAX_PRODUCE_PHOTO_BYTES } from '../lib/produce-photo'

const categories = ['Mushroom', 'Potatoes', 'Onions', 'Kales', 'Cabbage', 'Cereals', 'Beef', 'Tomato', 'Carrot', 'Spinach']

function detect(value: string) {
  const text = value.toLowerCase()
  if (/sukuma|kale/.test(text)) return 'Kales'
  if (/viazi|potato/.test(text)) return 'Potatoes'
  if (/kitunguu|onion/.test(text)) return 'Onions'
  if (text.includes('cabbage')) return 'Cabbage'
  if (/mushroom|oyster|button/.test(text)) return 'Mushroom'
  if (text.includes('beef')) return 'Beef'
  if (/maize|beans|rice/.test(text)) return 'Cereals'
  if (text.includes('tomato')) return 'Tomato'
  if (text.includes('carrot')) return 'Carrot'
  if (text.includes('spinach')) return 'Spinach'
  return ''
}

export function AddProduceModal({
  open,
  onClose,
  onCreated,
  userId,
  initialProduct = '',
  onNeedAuth,
}: {
  open: boolean
  onClose: () => void
  onCreated: (listing: Listing) => void
  userId: string | null
  userName: string
  initialProduct?: string
  onNeedAuth: () => void
}) {
  const [photos, setPhotos] = useState<File[]>([])
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const cameraStreamRef = useRef<MediaStream | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [processingPhotos, setProcessingPhotos] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const photoPreviews = useMemo(() => photos.map(file => URL.createObjectURL(file)), [photos])
  useEffect(() => () => photoPreviews.forEach(url => URL.revokeObjectURL(url)), [photoPreviews])

  function stopCamera() {
    cameraStreamRef.current?.getTracks().forEach(track => track.stop())
    cameraStreamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraActive(false)
  }

  useEffect(() => {
    if (!open) {
      cameraStreamRef.current?.getTracks().forEach(track => track.stop())
      cameraStreamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
      setCameraActive(false)
    }
    return () => cameraStreamRef.current?.getTracks().forEach(track => track.stop())
  }, [open])

  useEffect(() => {
    if (cameraActive && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current
      void videoRef.current.play().catch(() => setError('Could not start the camera preview.'))
    }
  }, [cameraActive])
  const [category, setCategory] = useState('')
  const [varieties, setVarieties] = useState<string[]>([])
  const [variety, setVariety] = useState('')
  const [customVariety, setCustomVariety] = useState('')
  const [price, setPrice] = useState('')
  const [quantity, setQuantity] = useState('')
  const [location, setLocation] = useState('')
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (open) {
      setCategory(detect(initialProduct))
      setVariety(initialProduct ? '__CUSTOM__' : '')
      setCustomVariety(initialProduct)
      setError('')
      setPhotos([])
    }
  }, [open, initialProduct])

  useEffect(() => {
    if (!open) return
    let active = true
    setLocation('')
    setLatitude(null)
    setLongitude(null)

    if (!navigator.geolocation) {
      setError('Enable GPS to post')
      return
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        if (!active) return
        const lat = position.coords.latitude
        const lng = position.coords.longitude
        setLatitude(lat)
        setLongitude(lng)
        setLocation(`${lat.toFixed(6)}, ${lng.toFixed(6)}`)
        setError('')
      },
      () => {
        if (!active) return
        setLatitude(null)
        setLongitude(null)
        setLocation('')
          setError('Enable GPS to post')
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )

    return () => { active = false }
  }, [open])

  useEffect(() => {
    const input = photoInputRef.current
    if (!open || !input) return

    const handleCancel = () => {
      input.value = ''
      setError('Camera capture was cancelled. You can reopen the camera or choose another photo.')
    }

    input.addEventListener('cancel', handleCancel)
    return () => input.removeEventListener('cancel', handleCancel)
  }, [open])

  useEffect(() => {
    if (!open || !category) {
      setVarieties([])
      return
    }
    let active = true
    createClient()
      .from('product_catalog')
      .select('variety')
      .eq('category', category)
      .order('variety')
      .then(({ data, error: catalogError }) => {
        if (!active) return
        if (catalogError) {
          setError(`Could not load ${category.toLowerCase()} varieties. Please try again.`)
          return
        }
        setVarieties((data || []).map(item => item.variety))
      })
    return () => { active = false }
  }, [open, category])

  async function addPhotoFiles(files: FileList | File[]) {
    const incoming = Array.from(files)
    if (!incoming.length) return
    const remaining = MAX_PRODUCE_PHOTOS - photos.length
    if (remaining <= 0) {
      setError('A listing can contain up to 6 photos.')
      return
    }
    setProcessingPhotos(true)
    setError('')
    try {
      const compressed: File[] = []
      for (const file of incoming.slice(0, remaining)) compressed.push(await compressProducePhoto(file))
      setPhotos(current => [...current, ...compressed].slice(0, MAX_PRODUCE_PHOTOS))
      if (incoming.length > remaining) setError('Only photos up to the 6-photo limit were added.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not process camera photos.')
    } finally {
      setProcessingPhotos(false)
      if (photoInputRef.current) photoInputRef.current.value = ''
    }
  }

  async function startCamera() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Live camera is unavailable here. Use the camera capture button below instead.')
      photoInputRef.current?.click()
      return
    }
    try {
      stopCamera()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 }, height: { ideal: 1200 } },
      })
      cameraStreamRef.current = stream
      setCameraActive(true)
    } catch {
      stopCamera()
      setError('Camera permission was denied or the camera is busy. Use the camera capture fallback.')
    }
  }

  async function capturePhoto() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Camera is still starting. Try again in a moment.')
      return
    }
    if (photos.length >= MAX_PRODUCE_PHOTOS) {
      setError('You have reached the 6-photo limit.')
      return
    }
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1600 / video.videoWidth)
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      setError('Camera capture is unavailable in this browser.')
      return
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(async blob => {
      if (!blob) {
        setError('Could not capture the camera image.')
        return
      }
      const raw = new File([blob], 'produce-camera.jpg', { type: 'image/jpeg', lastModified: Date.now() })
      await addPhotoFiles([raw])
    }, 'image/jpeg', 0.92)
  }

  const detected = useMemo(() => detect(initialProduct), [initialProduct])
  const total = Number(price || 0) * Number(quantity || 0)
  const displayProduct = variety === '__CUSTOM__' ? customVariety : variety

  if (!open) return null

  async function publish(event: FormEvent) {
    event.preventDefault()
    const finalVariety = variety === '__CUSTOM__' ? customVariety.trim() : variety
    const clean = finalVariety
    const finalCategory = category || detected
    const numericPrice = Number(price)
    const numericQuantity = Number(quantity)

    if (!userId) {
      onNeedAuth()
      return
    }
    if (latitude === null || longitude === null) {
      setError('Enable GPS to post')
      return
    }
    if (!clean || !finalCategory || !location) {
      setError('Select or enter a product variety, category, and location.')
      return
    }
    if (clean.length > 80) {
      setError('Product variety must be 80 characters or fewer.')
      return
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError('Enter a valid price greater than zero.')
      return
    }
    if (!Number.isFinite(numericQuantity) || numericQuantity <= 0) {
      setError('Enter a valid quantity greater than zero.')
      return
    }
    if (!photos.length) {
      setError('Capture at least one produce photo. You can add up to 6.')
      return
    }
    if (photos.some(item => item.type !== 'image/jpeg' || item.size > MAX_PRODUCE_PHOTO_BYTES)) {
      setError('Every photo must be a compressed JPEG of 400 KB or less.')
      return
    }

    setLoading(true)
    setUploadProgress(0)
    setError('')
    const uploaded: Array<{ path: string; sizeBytes: number; contentType: string }> = []
    let accessToken = ''

    try {
      const supabase = createClient()
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      const { data: { user }, error: authError } = await supabase.auth.getUser()
      if (sessionError || authError || !session || !user || user.id !== userId) {
        throw new Error('Your session is no longer valid. Sign in again.')
      }
      accessToken = session.access_token

      if (variety === '__CUSTOM__') {
        const { error: catalogError } = await supabase
          .from('product_catalog')
          .upsert(
            { category, variety: finalVariety, created_by: user.id },
            { onConflict: 'category,variety', ignoreDuplicates: true },
          )
        if (catalogError) throw new Error(`Could not save mushroom variety: ${catalogError.message}`)
      }

      for (const photo of photos) {
        const uploadForm = new FormData()
        uploadForm.append('file', photo)
        const uploadResponse = await fetch('/api/listings/photo', {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: uploadForm,
        })
        const uploadResult = await uploadResponse.json().catch(() => ({}))
        if (!uploadResponse.ok || typeof uploadResult.path !== 'string' || Number(uploadResult.sizeBytes) > MAX_PRODUCE_PHOTO_BYTES) {
          throw new Error(String(uploadResult.error || 'Secure photo upload failed.'))
        }
        uploaded.push({ path: uploadResult.path, sizeBytes: Number(uploadResult.sizeBytes), contentType: 'image/jpeg' })
        setUploadProgress(uploaded.length)
      }

      const { data, error: insertError } = await supabase
        .from('listings')
        .insert({
          seller_id: user.id,
          category: finalCategory,
          product: clean,
          location,
          latitude,
          longitude,
          price: numericPrice,
          quantity: numericQuantity,
          photo_path: uploaded[0].path,
          status: 'pending',
        })
        .select()
        .single()

      if (insertError) throw new Error(insertError.message)
      if (!data) throw new Error('The listing was not saved.')

      const { error: mediaError } = await supabase.from('listing_media').insert(uploaded.map((item, position) => ({
        listing_id: data.id,
        owner_id: user.id,
        object_path: item.path,
        media_type: 'image',
        content_type: item.contentType,
        size_bytes: item.sizeBytes,
        position,
      })))
      if (mediaError) {
        await supabase.from('listings').delete().eq('id', data.id)
        throw new Error(`Listing media could not be saved: ${mediaError.message}`)
      }

      onCreated(data as Listing)
      stopCamera()
      setPhotos([])
      setCategory('')
      setVariety('')
      setCustomVariety('')
      setPrice('')
      setQuantity('')
      setLocation('')
      onClose()
    } catch (cause) {
      if (uploaded.length) {
        try {
          await fetch('/api/listings/photo', {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: uploaded.map(item => item.path) }),
          })
        } catch { /* Cleanup is best-effort; the submission error remains visible. */ }
      }
      setError(cause instanceof Error ? cause.message : 'Could not submit the listing.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-labelledby="add-produce-title">
      <div className="glass w-full max-w-lg p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="mono text-[10px] uppercase tracking-[.25em] gold">ADD PRODUCE</p>
            <h2 id="add-produce-title" className="mt-1 text-xl font-bold">Submit listing for review</h2>
          </div>
          <button className="ghost-btn p-2" onClick={onClose} aria-label="Close" disabled={loading}>
            <X size={18}/>
          </button>
        </div>

        <form onSubmit={publish} className="mt-5 space-y-3">
          <div className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Produce photos ({photos.length}/6)</span>
              <span className="text-xs muted">Max 400 KB each</span>
            </div>
            {cameraActive && <div className="space-y-2">
              <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full rounded-lg bg-black object-cover" aria-label="Live rear camera preview"/>
              <div className="flex gap-2">
                <button type="button" className="gold-btn min-h-11 flex-1" onClick={capturePhoto} disabled={processingPhotos || photos.length >= MAX_PRODUCE_PHOTOS}>Capture photo</button>
                <button type="button" className="ghost-btn min-h-11" onClick={stopCamera}>Stop camera</button>
              </div>
            </div>}
            {!cameraActive && <button type="button" className="gold-btn min-h-11 w-full" onClick={startCamera} disabled={processingPhotos || photos.length >= MAX_PRODUCE_PHOTOS}>Open live camera</button>}
            <input ref={photoInputRef} className="field min-h-11 w-full" type="file" accept="image/*" capture="environment" multiple onChange={event => { if (event.target.files) void addPhotoFiles(event.target.files) }} aria-label="Capture or choose produce photos"/>
            {processingPhotos && <p className="text-xs gold">Compressing photos for mobile upload…</p>}
            {photoPreviews.length > 0 && <div className="grid grid-cols-3 gap-2">{photoPreviews.map((url, index) => (
              <div className="relative" key={url}>
                <img src={url} alt={'Produce photo ' + (index + 1)} className="aspect-square w-full rounded-lg object-cover"/>
                <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px]">{(photos[index].size / 1024).toFixed(0)} KB</span>
                <button type="button" className="absolute right-1 top-1 rounded-full bg-black/80 px-2 py-1 text-xs" onClick={() => setPhotos(current => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={'Remove photo ' + (index + 1)}>×</button>
              </div>
            ))}</div>}
            <p className="text-[11px] muted">Use the rear camera for genuine produce photos. Images are resized and compressed before upload.</p>
          </div>
          <select className="field min-h-11" value={category} onChange={event => { setCategory(event.target.value); setVariety(''); setCustomVariety('') }} required>
            <option value="">Category</option>
            {categories.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="field min-h-11" value={variety} onChange={event => { setVariety(event.target.value); setCustomVariety('') }} required aria-label="Product variety" disabled={!category}>
            <option value="">{category ? `${category} variety` : 'Select a category first'}</option>
            {varieties.map(item => <option key={item} value={item}>{item}</option>)}
            <option value="__CUSTOM__">Add new variety...</option>
          </select>
          {variety === '__CUSTOM__' && (
            <input className="field min-h-11" value={customVariety} onChange={event => setCustomVariety(event.target.value)} placeholder="Enter product variety" aria-label="New product variety" maxLength={80} required/>
          )}
          {detected && detected !== category && <p className="text-xs gold">Suggested category: {detected}</p>}
          <input className="field min-h-11" type="number" min="0.01" step="0.01" value={price} onChange={event => setPrice(event.target.value)} placeholder="Price per kg KES e.g. 50" aria-label="Price per kg KES" required/>
          <input className="field min-h-11" type="number" min="0.01" step="0.01" value={quantity} onChange={event => setQuantity(event.target.value)} placeholder="Quantity kg e.g. 20" aria-label="Quantity kg" required/>
          <input className="field min-h-11" value={location} placeholder="Waiting for GPS location..." aria-label="Location" readOnly required/>

          {displayProduct && quantity && price && location && (
            <div className="rounded-xl bg-[#ffd60a]/10 p-3 text-sm">
              {quantity} kg of {displayProduct} at {formatPrice(numericSafe(price), 'KES')}/kg in {location} = {total.toLocaleString()} KES.
            </div>
          )}
          {error && <p className="text-sm text-[#ff7777]" role="alert">{error}</p>}
          <div className="flex gap-2">
            <button type="button" className="ghost-btn min-h-11 flex-1" onClick={onClose} disabled={loading}>Cancel</button>
            <button className="gold-btn min-h-11 flex-1" disabled={loading || processingPhotos || photos.length === 0}>
              {loading ? 'Uploading ' + uploadProgress + '/' + photos.length + '…' : 'Submit for review'}
            </button>
          </div>
          <p className="text-[11px] muted">Listings are not independently verified. Staff review is required before they become publicly visible.</p>
        </form>
      </div>
    </div>
  )
}

function numericSafe(value: string) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}
