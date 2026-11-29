/**
 * Ambient audio toggle.
 *
 * The MP3 is intentionally created on the first click (not at construction),
 * so a page load never downloads the 6.5 MB track.
 */

export default class Ambient {
  constructor(button) {
    this.button = button
    this.audio = null
    this.playing = false

    if (!button) return

    button.addEventListener('click', () => this.toggle())
    this.initAutoplay()
  }

  /** Create the audio element on first user gesture, not on page load. */
  ensureAudio() {
    if (this.audio) return this.audio

    this.audio = new Audio('/audio/Lullabye.mp3')
    this.audio.loop = true
    this.audio.volume = 0.35
    this.audio.preload = 'auto' // Ubah dari 'none' agar langsung dimuat

    return this.audio
  }

  updateUI() {
    if (!this.button) return
    this.button.classList.toggle('is-on', this.playing)
    this.button.setAttribute('aria-pressed', String(this.playing))
  }

  /** Panggil method ini di dalam constructor() atau saat inisialisasi class */
  async initAutoplay() {
    const audio = this.ensureAudio()

    const cleanup = () => {
      window.removeEventListener('pointerdown', onFirstGesture)
      window.removeEventListener('keydown', onFirstGesture)
    }

    const tryPlay = async () => {
      if (this.playing) return
      try {
        await audio.play()
        this.playing = true
        this.updateUI()
        cleanup()
      } catch {
        // Diblokir browser sampai ada interaksi pertama dari user
      }
    }

    const onFirstGesture = (e) => {
      // Hindari bentrok jika interaksi pertama user adalah klik tombol Suara itu sendiri
      if (this.button && this.button.contains(e.target)) {
        cleanup()
        return
      }
      tryPlay()
    }

    // 1. Coba langsung putar saat halaman dibuka
    await tryPlay()

    // 2. Jika diblokir browser, putar otomatis saat klik/ketuk pertama di halaman
    if (!this.playing) {
      window.addEventListener('pointerdown', onFirstGesture, { passive: true })
      window.addEventListener('keydown', onFirstGesture, { passive: true })
    }
  }

  async toggle() {
    const audio = this.ensureAudio()
    if (!audio) return

    if (this.playing) {
      this.audio.pause()
      this.playing = false
    } else {
      try {
        await this.audio.play()
        this.playing = true
      } catch (error) {
        console.error('Gagal memutar lagu:', error)
        return
      }
    }

    this.updateUI()
  }
}
