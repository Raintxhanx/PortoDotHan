import { Vector3 } from 'three'

import { AMBIENT_CAMERA } from './galaxyConfig'

const UP = new Vector3(0, 1, 0)
const damp = (current, target, lambda, dt) =>
  current + (target - current) * (1 - Math.exp(-lambda * dt))

/**
 * Cinematic background camera.
 *
 * Instead of following the chapter spline, the camera drifts: a slow orbit
 * around the core, a breathing radius, a gentle bob in height and a barely
 * perceptible roll. It is deliberately slow and never repeats a loop the eye
 * can lock onto.
 *
 * `seedFrom()` is what makes the homepage hand-off seamless: when the dossier
 * scrolls in, the drift starts from the exact position the scroll camera had,
 * then eases toward the designed framing.
 */
export default class DriftCamera {
  constructor({ camera, preset = {}, isMobile = false, reduced = false } = {}) {
    this.camera = camera
    this.isMobile = isMobile
    this.reduced = reduced
    this.preset = { ...AMBIENT_CAMERA, ...preset }

    this.elapsed = 0
    this.angle = this.preset.angle
    this.distance = this.preset.distance
    this.height = this.preset.height
    this.roll = 0

    this.position = new Vector3()
    this.lookPoint = new Vector3()

    this._forward = new Vector3()
    this._right = new Vector3()
    this._look = new Vector3()
  }

  applyPreset(preset = {}) {
    this.preset = { ...this.preset, ...preset }
  }

  /** Align the drift with an existing camera transform (no snap on entry). */
  seedFrom(position) {
    if (!position) return

    this.angle = Math.atan2(position.z, position.x)
    this.distance = Math.hypot(position.x, position.z) || this.preset.distance
    this.height = position.y
    this.elapsed = 0
  }

  update(dt) {
    const p = this.preset

    if (this.reduced) {
      this.angle = p.angle
      this.distance = p.distance
      this.height = p.height
    } else {
      this.elapsed += dt
      this.distance = damp(this.distance, p.distance, 0.8, dt)
      this.height = damp(this.height, p.height, 0.8, dt)
    }

    const time = this.elapsed
    // Phones are portrait, so the horizontal field of view is the tight one.
    // Keep the camera a touch further up on mobile so the disc is not cropped.
    const distance = this.isMobile ? this.distance * 0.8 : this.distance
    const height = this.isMobile ? this.height * 1.1 : this.height

    const angle = this.angle + time * p.speed
    const radius = distance + Math.sin(time * 0.07) * p.breathe
    const y = height + Math.sin(time * 0.11 + 1.7) * p.bob

    this.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius)

    // A small lissajous keeps the composition alive without the camera ever
    // feeling like it is being driven by a machine.
    this.lookPoint.set(
      Math.sin(time * 0.05 + 0.4) * p.lookDrift,
      Math.sin(time * 0.09) * p.lookDrift * 0.35,
      Math.cos(time * 0.043) * p.lookDrift,
    )

    // Push the disc off-centre so page copy always keeps the calm side of the
    // frame. Desktop gets the full offset; phones only a hint of it.
    this._forward.copy(this.lookPoint).sub(this.position).normalize()
    this._right.crossVectors(this._forward, UP)
    if (this._right.lengthSq() < 1e-6) this._right.set(1, 0, 0)
    this._right.normalize()

    const shiftX = this.isMobile ? p.shiftX * 0.25 : p.shiftX
    const shiftY = this.isMobile ? p.shiftY * 1.5 : p.shiftY

    this._look.copy(this.lookPoint).addScaledVector(this._right, shiftX)
    this._look.y += shiftY
    this.lookPoint.copy(this._look)

    this.roll = this.reduced ? 0 : Math.sin(time * 0.08 + 0.6) * p.roll
  }
}
