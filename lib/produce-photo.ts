export const MAX_PRODUCE_PHOTOS = 6
export const MAX_PRODUCE_PHOTO_BYTES = 400 * 1024

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This photo could not be opened. Try another image.'))
    }
    image.src = url
  })
}

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('Your browser could not compress this photo.'))
    }, 'image/jpeg', quality)
  })
}

/** Re-encode camera or picker input to an orientation-corrected JPEG <= 400 KB. */
export async function compressProducePhoto(source: File): Promise<File> {
  if (!source.type.startsWith('image/')) throw new Error('Choose an image from the camera.')
  if (source.size > 15 * 1024 * 1024) throw new Error('Original photo is too large. Choose a photo under 15 MB.')

  let bitmap: ImageBitmap | null = null
  let image: HTMLImageElement | null = null
  try {
    if ('createImageBitmap' in window) {
      try { bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' }) } catch { bitmap = null }
    }
    if (!bitmap) image = await loadImage(source)

    const width = bitmap?.width || image?.naturalWidth || 0
    const height = bitmap?.height || image?.naturalHeight || 0
    if (!width || !height || width * height > 40000000) throw new Error('Photo dimensions are not supported.')

    let targetWidth = Math.min(width, 1600)
    let targetHeight = Math.round(height * targetWidth / width)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Photo processing is unavailable in this browser.')

    for (let resizeAttempt = 0; resizeAttempt < 4; resizeAttempt++) {
      canvas.width = targetWidth
      canvas.height = targetHeight
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, targetWidth, targetHeight)
      if (bitmap) context.drawImage(bitmap, 0, 0, targetWidth, targetHeight)
      else if (image) context.drawImage(image, 0, 0, targetWidth, targetHeight)

      for (const quality of [0.82, 0.74, 0.66, 0.58, 0.50, 0.44]) {
        const blob = await canvasBlob(canvas, quality)
        if (blob.size <= MAX_PRODUCE_PHOTO_BYTES) {
          const name = source.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'produce-photo'
          return new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
        }
      }
      targetWidth = Math.round(targetWidth * 0.78)
      targetHeight = Math.round(targetHeight * 0.78)
    }
    throw new Error('Could not compress this image below 400 KB. Try a different photo.')
  } finally {
    bitmap?.close()
  }
}
