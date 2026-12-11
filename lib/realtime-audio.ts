'use client'

let audioContext: AudioContext | null = null

/**
 * Must be called from a direct user gesture (button click) to satisfy
 * browser autoplay policies. Audio remains opt-in and is never started
 * automatically on page load.
 */
export async function enableRealtimeAudio(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  try {
    const AudioContextConstructor = window.AudioContext
    if (!AudioContextConstructor) return false
    if (!audioContext || audioContext.state === 'closed') {
      audioContext = new AudioContextConstructor()
    }
    if (audioContext.state === 'suspended') await audioContext.resume()
    return audioContext.state === 'running'
  } catch {
    return false
  }
}

export function playRealtimeAlert(kind: 'price' | 'order'): boolean {
  if (!audioContext || audioContext.state !== 'running') return false
  try {
    const now = audioContext.currentTime
    const frequencies = kind === 'order' ? [660, 990] : [880]
    frequencies.forEach((frequency, index) => {
      const start = now + index * 0.19
      const oscillator = audioContext!.createOscillator()
      const gain = audioContext!.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.setValueAtTime(frequency, start)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14)
      oscillator.connect(gain)
      gain.connect(audioContext!.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.15)
    })
    return true
  } catch {
    return false
  }
}
