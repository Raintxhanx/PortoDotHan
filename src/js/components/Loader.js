/**
 * First-load curtain for the homepage.
 *
 * The loader markup is server-rendered (see `BaseLayout.astro`), so it is the
 * very first thing painted. This controller only animates the progress bar and
 * decides when the curtain may leave:
 *
 *  - fonts + document load + the galaxy's first frame,
 *  - never before a short minimum (so it does not flash),
 *  - never after `MAX_VISIBLE`, so a slow chunk can never trap the visitor.
 *
 * When the curtain leaves it also publishes `loader:done`; the rest of the
 * chrome uses that to start the hero/reveal animations at the right moment.
 */

const MIN_VISIBLE = 1100
const MAX_VISIBLE = 4200
const HARD_STOP = MAX_VISIBLE + 1200
const HOLD_AT_FULL = 300
const REMOVE_AFTER = 1800

export default class Loader {
  constructor() {
    this.el = document.getElementById('loader')
    if (!this.el) return

    this.bar = document.getElementById('loader-bar')
    this.count = document.getElementById('load-count')
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    this.done = false
    this.released = false
    this.progress = 0
    this.target = 8
    this.startedAt = performance.now()
    this.raf = null
    this.tick = null
    this.galaxyObserver = null

    this.onPageShow = this.onPageShow.bind(this)
    window.addEventListener('pageshow', this.onPageShow)

    // Even if one of the promises never settles, the page must unlock.
    this.safety = setTimeout(() => this.finish(), HARD_STOP)

    if (this.reduced) {
      this.paint(100)
    } else {
      this.animate()
      this.tick = setInterval(() => this.bump(), 220)
    }

    this.wait()
  }

  /* ── progress bar ───────────────────────────────────────────── */

  bump() {
    if (this.done) return

    // Organic increments, but never behind a time-based floor: the bar should
    // already be moving by the time the minimum display elapses.
    const elapsed = (performance.now() - this.startedAt) / 1000
    const floor = 8 + elapsed * 20
    const next = this.target + Math.random() * 0.9 + 0.15

    this.target = Math.min(90, Math.max(next, floor))
  }

  paint(value) {
    if (this.bar) this.bar.style.width = `${value.toFixed(2)}%`
    if (this.count) this.count.textContent = String(Math.round(value)).padStart(2, '0')
  }

  animate = () => {
    this.progress += (this.target - this.progress) * 0.075
    this.paint(this.progress)
    if (!this.done) this.raf = requestAnimationFrame(this.animate)
  }

  /* ── finish conditions ──────────────────────────────────────── */

  async wait() {
    const minimum = new Promise((resolve) =>
      setTimeout(resolve, this.reduced ? 250 : MIN_VISIBLE),
    )

    await Promise.race([
      Promise.all([minimum, this.fontsReady(), this.pageLoad(), this.galaxyReady()]),
      new Promise((resolve) => setTimeout(resolve, MAX_VISIBLE)),
    ])

    this.finish()
  }

  fontsReady() {
    const fonts = document.fonts
    return fonts?.ready ? fonts.ready.catch(() => {}) : Promise.resolve()
  }

  pageLoad() {
    if (document.readyState === 'complete') return Promise.resolve()
    return new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
  }

  /**
   * Resolve once the scene has drawn its first frame. A failed WebGL context
   * sets `no-webgl` on <html>; treat that as "done trying" instead of waiting
   * the full timeout.
   */
  galaxyReady() {
    if (!document.querySelector('.scene')) return Promise.resolve()
    if (document.body.classList.contains('is-galaxy-ready')) return Promise.resolve()
    if (document.documentElement.classList.contains('no-webgl')) return Promise.resolve()

    return new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (
          document.body.classList.contains('is-galaxy-ready') ||
          document.documentElement.classList.contains('no-webgl')
        ) {
          observer.disconnect()
          resolve()
        }
      })

      this.galaxyObserver = observer
      observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    })
  }

  /* ── exit ───────────────────────────────────────────────────── */

  finish() {
    if (this.done) return
    this.done = true

    clearInterval(this.tick)
    clearTimeout(this.safety)
    cancelAnimationFrame(this.raf)
    this.galaxyObserver?.disconnect()

    this.progress = 100
    this.paint(100)

    setTimeout(() => this.hide(), this.reduced ? 120 : HOLD_AT_FULL)
  }

  hide() {
    this.el?.classList.add('is-done')
    this.release()
    setTimeout(() => this.el?.remove(), REMOVE_AFTER)
  }

  /** Hand control back to the page (scroll + hero animations). */
  release() {
    if (this.released) return
    this.released = true

    document.body.classList.remove('is-loading')
    document.body.classList.add('is-ready')
    window.dispatchEvent(new CustomEvent('loader:done'))
  }

  /** Back/forward cache: never replay the curtain on a restored page. */
  onPageShow(event) {
    if (!event.persisted || !this.el) return

    this.done = true
    clearInterval(this.tick)
    clearTimeout(this.safety)
    cancelAnimationFrame(this.raf)
    this.galaxyObserver?.disconnect()
    this.el.remove()
    this.release()
  }
}
