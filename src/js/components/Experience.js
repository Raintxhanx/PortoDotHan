import {
  Clock,
  PerspectiveCamera,
  Scene,
  sRGBEncoding,
  Vector3,
  WebGLRenderer,
} from 'three'

import GalaxyEngine from '@/js/galaxy/GalaxyEngine'
import CameraController from '@/js/galaxy/CameraController'
import PortfolioState from '@/js/galaxy/PortfolioState'
import UIProjector from '@/js/galaxy/UIProjector'
import PerformanceMonitor from '@/js/galaxy/PerformanceMonitor'
import DriftCamera from '@/js/galaxy/DriftCamera'
import { bindCardAutoAdvance } from '@/js/galaxy/CardScroll'
import { DOSSIER_CAMERA, getAmbientPreset } from '@/js/galaxy/galaxyConfig'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const damp = (current, target, lambda, dt) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt))

// Pages without a `data-page` key (the 404) still get a matching mood from
// their accent.
const ACCENT_PAGE = { violet: 'tentang', cyan: 'kontak', gold: 'proyek' }

/**
 * Render loop / scene manager.
 *
 * Two modes share the same GPU resources:
 *  - `portfolio` (homepage): the scroll spline, chapter nodes, HUD and raycast.
 *  - `ambient` (every other page): the same galaxy, framed by a slow cinematic
 *    drift, without nodes, tether, raycast or HUD.
 *
 * The homepage can also flip into a `dossier` blend: the orbit HUD disappears,
 * the dust dims and the camera eases from its last chapter into the drift while
 * the visitor reads the static content below the track.
 */
export default class Experience {
  constructor() {
    this.canvas = document.querySelector('.scene')
    this.mode = document.body.dataset.galaxyMode === 'ambient' ? 'ambient' : 'portfolio'
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    this.isMobile = this.getIsMobile()

    this.visible = true
    this.paused = false
    this.time = 0
    this.raf = null
    this.measureRaf = null
    this.scrollMeasureTimer = null
    this.hoverIndex = -1

    this.accum = 0
    // Real time since the last rendered frame. Kept apart from `accum` (the
    // limiter's phase) so the galaxy animates at wall-clock speed on every
    // refresh rate.
    this.renderDt = 0
    this.hasRendered = false
    this.needsRender = true
    this.dossierMode = false
    this.ambientBlend = 0
    this._look = new Vector3()

    if (!this.canvas || !this.supportsWebGL()) {
      this.fallback()
      return
    }

    this.init()
  }

  getIsMobile() {
    return window.innerWidth < 768
  }

  getFov() {
    return this.isMobile ? 60 : 46
  }

  supportsWebGL() {
    try {
      const canvas = document.createElement('canvas')
      return Boolean(
        window.WebGLRenderingContext &&
          (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')),
      )
    } catch (error) {
      return false
    }
  }

  fallback() {
    document.documentElement.classList.add('no-webgl')
    if (this.canvas) this.canvas.style.display = 'none'
  }

  init() {
    try {
      const ambient = this.mode === 'ambient'
      const pageKey =
        document.body.dataset.page ??
        ACCENT_PAGE[document.body.dataset.galaxyAccent]
      const preset = ambient ? getAmbientPreset(pageKey) : null

      this.renderer = new WebGLRenderer({
        canvas: this.canvas,
        // Additive point sprites are already soft-edged; MSAA would only cost
        // fill-rate. This is the cheapest antialiasing decision we can make.
        antialias: false,
        alpha: true,
        powerPreference: ambient ? 'default' : 'high-performance',
      })
      this.renderer.setClearColor(0x000000, 0)
      this.renderer.outputEncoding = sRGBEncoding
      this.renderer.setPixelRatio(this.getPixelRatio())

      this.scene = new Scene()
      this.camera = new PerspectiveCamera(
        this.getFov(),
        window.innerWidth / window.innerHeight,
        0.1,
        240,
      )

      this.galaxy = new GalaxyEngine(this.scene, {
        isMobile: this.isMobile,
        reduced: this.reduced,
        pixelRatio: this.renderer.getPixelRatio(),
        mode: this.mode,
        colours: preset?.colours,
        brightness: preset?.brightness,
        withNodes: !ambient,
      })

      this.driftCamera = new DriftCamera({
        camera: this.camera,
        preset: ambient ? preset.camera : DOSSIER_CAMERA,
        isMobile: this.isMobile,
        reduced: this.reduced,
      })

      if (ambient) {
        this.setGlowFromPreset(preset)
      } else {
        this.state = new PortfolioState(this.galaxy.nodes)

        this.cameraController = new CameraController({
          camera: this.camera,
          nodes: this.galaxy.nodes,
          state: this.state,
          isMobile: this.isMobile,
          reduced: this.reduced,
          onNodeSelect: (index) => this.focusSection(this.galaxy.nodes[index]?.id),
          onHoverChange: (index) => this.setHover(index),
        })

        this.uiProjector = new UIProjector({
          camera: this.camera,
          nodes: this.galaxy.nodes,
          state: this.state,
          isMobile: this.isMobile,
          onFocus: (id) => this.focusSection(id),
        })

        bindCardAutoAdvance(
          document.getElementById('orbit-card'),
          () => this.focusSection(this.neighbourId(+1)),
          () => this.focusSection(this.neighbourId(-1)),
        )

        this.state.subscribe((detail) => {
          this.galaxy.setActive(detail.section.index)
          document.body.dataset.scene = detail.id
        })

        this.galaxy.setActive(this.state.getActiveSection()?.index ?? 0)
        document.body.dataset.scene = this.state.active
      }

      this.performance = new PerformanceMonitor({
        renderer: this.renderer,
        galaxy: this.galaxy,
        isMobile: this.isMobile,
        targetFps: ambient ? 30 : 60,
      })

      this.bind()
      this.resize()

      if (ambient) {
        this.driftCamera.update(0)
        this.camera.position.copy(this.driftCamera.position)
        this.camera.lookAt(this.driftCamera.lookPoint)
      } else {
        this.cameraController.update(0.016)
      }

      this.clock = new Clock()
      this.clock.start()
      this.draw()

      if (new URLSearchParams(window.location.search).has('debug')) {
        window.__experience = this
      }
    } catch (error) {
      console.warn('[experience] WebGL scene could not start:', error)
      this.fallback()
    }
  }

  setGlowFromPreset(preset) {
    if (!preset?.glow) return
    const style = document.documentElement.style
    style.setProperty('--glow-a', preset.glow[0])
    style.setProperty('--glow-b', preset.glow[1])
  }

  getPixelRatio() {
    // `degrade()` drops to 1x and never restores; a later resize must respect
    // that decision instead of jumping the ratio back up.
    const degraded = this.performance && this.performance.tier > 0
    const cap = degraded ? 1 : (this.mode === 'portfolio' ? 2 : 1.5)
    return Math.min(window.devicePixelRatio || 1, cap)
  }

  /* ── document measurements ───────────────────────────────── */

  measure() {
    if (!this.cameraController) return

    // The galaxy belongs to the opening track only. Static content below the
    // track (the SEO dossier) must not stretch the camera anchors.
    const track = document.querySelector('#galaxy-track')
    const trackRect = track?.getBoundingClientRect()
    const trackBottom = trackRect
      ? trackRect.bottom + window.scrollY
      : document.documentElement.scrollHeight
    const documentMax = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    )

    const maxScroll = Math.max(0, Math.min(documentMax, trackBottom - window.innerHeight))
    const viewport = window.innerHeight
    const last = this.galaxy.nodes.length - 1

    const anchors = this.galaxy.nodes.map((node, index) => {
      if (index === 0) return 0
      if (index === last) return maxScroll

      const element = document.querySelector(`section[data-scene="${node.id}"]`)
      if (!element) return (maxScroll * index) / last

      const top = element.getBoundingClientRect().top + window.scrollY
      return clamp(top + element.offsetHeight / 2 - viewport / 2, 0, maxScroll)
    })

    for (let i = 1; i < anchors.length; i += 1) {
      const ceiling = Math.max(anchors[i - 1] + 1, maxScroll - (last - i))
      anchors[i] = Math.min(Math.max(anchors[i], anchors[i - 1] + 1), ceiling)
    }
    anchors[last] = maxScroll

    this.anchors = anchors
    this.cameraController.setAnchors(anchors)
  }

  scheduleMeasure() {
    if (this.measureRaf) return

    this.measureRaf = requestAnimationFrame(() => {
      this.measureRaf = null
      this.measure()
    })
  }

  /* ── public API ──────────────────────────────────────────── */

  /** Kept for the existing IntersectionObserver in site/galaxy boot. */
  updateState(name) {
    if (!this.state) return
    // While a fly-to is in progress the target chapter is already active; do
    // not let sections passing under the viewport flash the HUD mid-flight.
    if (this.cameraController?.isFlying) return
    this.state.setActive(name)
  }

  focusSection(id) {
    if (!id || !this.state) return

    const section = this.state.getSection(id)
    if (!section) return

    this.state.setActive(id)
    this.cameraController.focus(section.index)
  }

  /**
   * Homepage hand-off: blend the scroll camera into the dossier drift, dim the
   * dust and hide the chapter markers while the static content is on screen.
   */
  setDossier(active) {
    if (this.mode !== 'portfolio' || !this.galaxy) return

    const next = Boolean(active)
    if (next === this.dossierMode) return

    this.dossierMode = next
    document.body.classList.toggle('dossier-mode', next)
    this.galaxy.setAmbient(next)
    this.performance?.setTargetFps(next ? 30 : 60)
    this.accum = 0
    this.renderDt = 0
    this.needsRender = true

    if (next) this.driftCamera.seedFrom(this.camera.position)
    // Reduced motion means no long camera glide between the two framings.
    if (this.reduced) this.ambientBlend = next ? 1 : 0
  }

  /** Stop rendering while the visitor reads the static content below. */
  setPaused(paused) {
    this.paused = Boolean(paused)
    if (!this.paused) {
      this.clock?.getDelta()
      this.accum = 0
      this.renderDt = 0
    }
  }

  setHover(index) {
    this.hoverIndex = index

    this.galaxy?.setHover(index)
    this.uiProjector?.setHover(index)

    window.dispatchEvent(
      new CustomEvent('galaxy:hover', { detail: { index } }),
    )
  }

  /** Keep the HUD/nav in step with free scrolling, not just direct clicks. */
  syncActiveSection() {
    if (!this.state || !this.cameraController || this.cameraController.isFlying) return

    const progress = this.cameraController.progress
    const index = Math.round(progress)
    const node = this.galaxy.nodes[index]

    if (!node) return
    // Only commit once the camera has settled near a waypoint, so the card does
    // not flicker through every chapter it passes on a long scroll.
    if (Math.abs(progress - index) > 0.42) return
    if (this.state.active !== node.id) this.state.setActive(node.id)
  }

  neighbourId(step) {
    if (!this.state) return undefined
    const i = this.state.getActiveSection().index + step
    return this.galaxy.nodes[i]?.id
  }

  /* ── events ──────────────────────────────────────────────── */

  bind() {
    this.onResize = () => this.resize()

    this.onVisibility = () => {
      this.visible = !document.hidden
      if (this.visible) {
        this.clock?.getDelta()
        this.accum = 0
        this.renderDt = 0
        this.needsRender = true
      }
    }

    // Do not tear the scene down when the page is only entering the
    // back/forward cache; it must come back exactly as it was.
    this.onPageHide = (event) => {
      if (!event.persisted) this.dispose()
    }

    window.addEventListener('resize', this.onResize, { passive: true })
    document.addEventListener('visibilitychange', this.onVisibility)
    window.addEventListener('pagehide', this.onPageHide, { once: true })

    if (this.mode === 'portfolio') {
      // Some sections change height after fonts, images or the mobile sheet
      // settle. Re-measure once scrolling stops so the last anchor is never
      // stranded past the real maximum scroll.
      this.onScrollMeasure = () => {
        clearTimeout(this.scrollMeasureTimer)
        this.scrollMeasureTimer = setTimeout(() => this.scheduleMeasure(), 180)
      }

      window.addEventListener('scroll', this.onScrollMeasure, { passive: true })
      window.addEventListener('load', () => this.scheduleMeasure(), { once: true })
      document.fonts?.ready?.then(() => this.scheduleMeasure())

      const main = document.querySelector('main')
      if (main && 'ResizeObserver' in window) {
        this.resizeObserver = new ResizeObserver(() => this.scheduleMeasure())
        this.resizeObserver.observe(main)
      }
    }

    window.addEventListener('galaxy:quality', (event) => {
      document.documentElement.dataset.galaxyQuality = String(event.detail.tier)
    })
  }

  resize() {
    if (!this.renderer) return

    const wasMobile = this.isMobile
    this.isMobile = this.getIsMobile()

    this.camera.aspect = window.innerWidth / window.innerHeight
    this.camera.fov = this.getFov()
    this.camera.updateProjectionMatrix()

    const pixelRatio = this.getPixelRatio()
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.galaxy.setPixelRatio(pixelRatio)

    if (wasMobile !== this.isMobile) {
      this.cameraController?.setViewport(this.isMobile)
      this.uiProjector?.setViewport(this.isMobile)
      if (this.driftCamera) this.driftCamera.isMobile = this.isMobile
    }

    if (this.mode === 'portfolio') this.scheduleMeasure()
    this.accum = 0
    this.renderDt = 0
    this.needsRender = true
  }

  /* ── camera ──────────────────────────────────────────────── */

  updateCamera(dt) {
    if (this.mode === 'portfolio') {
      this.cameraController.update(dt)
      this.ambientBlend = damp(this.ambientBlend, this.dossierMode ? 1 : 0, 2.4, dt)

      if (this.ambientBlend < 0.002) return

      this.driftCamera.update(dt)
      const blend = this.ambientBlend

      this._look
        .copy(this.cameraController.lookPoint)
        .lerp(this.driftCamera.lookPoint, blend)
      this.camera.position.lerp(this.driftCamera.position, blend)
      this.camera.lookAt(this._look)
      if (this.driftCamera.roll) this.camera.rotateZ(this.driftCamera.roll * blend)
      return
    }

    this.driftCamera.update(dt)
    this.camera.position.copy(this.driftCamera.position)
    this.camera.lookAt(this.driftCamera.lookPoint)
    if (this.driftCamera.roll) this.camera.rotateZ(this.driftCamera.roll)
  }

  /* ── render loop ─────────────────────────────────────────── */

  draw = () => {
    this.raf = requestAnimationFrame(this.draw)

    const dt = Math.min(this.clock.getDelta(), 0.05)
    if (!this.visible || this.paused) return

    // The mobile menu is a full-screen blurred overlay; nothing behind it needs
    // a new frame.
    if (document.body.classList.contains('menu-open')) return

    // With reduced motion, an ambient page is a still image: render it once and
    // only wake up for a resize or a visibility change.
    const stillAmbient = this.mode === 'ambient' && this.reduced
    if (stillAmbient && this.hasRendered && !this.needsRender) return
    if (stillAmbient) this.needsRender = false

    let frameDt = 0.016

    if (!stillAmbient) {
      // Ambient pages are decorative: 30fps is indistinguishable from 60fps
      // for a slow drift and halves the GPU work. The dossier is calmer still.
      const fps = this.mode === 'portfolio' ? (this.dossierMode ? 30 : 60) : 30
      const budget = 1 / fps

      this.accum = Math.min(this.accum + dt, 0.1)
      this.renderDt = Math.min(this.renderDt + dt, 0.1)

      // rAF on a nominal 60Hz display often reports 16.6ms, a hair under the
      // 16.667ms budget. Without the tolerance the limiter would skip that
      // frame and halve the rate, which the FPS watchdog reads as a slow device.
      if (this.accum < budget - 0.001) return

      frameDt = Math.min(this.renderDt, 0.05)
      this.renderDt = 0

      // Carry the remainder instead of resetting to 0: at 75/90/144Hz a reset
      // quantises the render rate down (e.g. 75Hz -> 37.5fps) and trips the
      // watchdog's lowest tier.
      this.accum = Math.max(0, this.accum - budget)
    }

    this.time += frameDt

    this.updateCamera(frameDt)
    this.syncActiveSection()
    this.camera.updateMatrixWorld()

    this.galaxy.update(this.time, frameDt)
    this.uiProjector?.update(this.cameraController?.progress ?? 0)
    this.performance.tick(frameDt)

    this.renderer.render(this.scene, this.camera)

    if (!this.hasRendered) {
      this.hasRendered = true
      document.body.classList.add('is-galaxy-ready')
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    cancelAnimationFrame(this.measureRaf)
    clearTimeout(this.scrollMeasureTimer)
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('scroll', this.onScrollMeasure)
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('pagehide', this.onPageHide)
    this.resizeObserver?.disconnect()
    this.cameraController?.dispose()
    this.uiProjector?.dispose()
    this.galaxy?.dispose()
    this.renderer?.dispose()
    document.body.classList.remove('is-galaxy-ready', 'dossier-mode')
  }
}
