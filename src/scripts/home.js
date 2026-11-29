import Experience from '@/js/components/Experience'

/**
 * Galaxy boot for every page.
 *
 * The homepage runs the `portfolio` mode: scroll spline, chapter nodes and the
 * floating HUD. Every other page runs `ambient` mode: the same particle system
 * framed by a slow cinematic drift. The module is still loaded lazily from
 * site.js, so Three.js never blocks the first paint.
 */

const $ = (selector, scope = document) => scope.querySelector(selector)
const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector))

const isPortfolio = document.body.dataset.galaxyMode === 'portfolio'

let experience = null
try {
  experience = new Experience()
} catch (error) {
  console.warn('[experience] WebGL scene could not start:', error)
  $('.scene')?.remove()
  $('.scene-veil')?.remove()
  $('#orbit')?.remove()
  document.documentElement.classList.add('no-webgl')
}

if (isPortfolio) {
  const PALETTES = {
    hero: [
      [227, 178, 99],
      [121, 215, 208],
    ],
    about: [
      [156, 140, 246],
      [227, 178, 99],
    ],
    toolkit: [
      [121, 215, 208],
      [156, 140, 246],
    ],
    work: [
      [227, 178, 99],
      [156, 140, 246],
    ],
    now: [
      [121, 215, 208],
      [227, 178, 99],
    ],
    contact: [
      [227, 178, 99],
      [156, 140, 246],
    ],
  }

  const currentPalette = PALETTES.hero.map((color) => [...color])
  let paletteTarget = PALETTES.hero
  let writtenGlow = ''
  let paletteSettled = false

  const rootStyle = document.documentElement.style

  /* ── section / palette state ───────────────────────────────── */

  const sectionObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        const name = entry.target.dataset.scene
        if (!name) return

        experience?.updateState(name)
        document.body.dataset.scene = name
        paletteTarget = PALETTES[name] || PALETTES.hero
        paletteSettled = false
      })
    },
    { rootMargin: '-42% 0px -42% 0px', threshold: 0 },
  )

  $$('section[data-scene]').forEach((section) => sectionObserver.observe(section))

  window.addEventListener('galaxy:section', (event) => {
    const name = event.detail?.id
    if (!name) return
    document.body.dataset.scene = name
    paletteTarget = PALETTES[name] || PALETTES.hero
    paletteSettled = false
  })

  /* ── ambient colour blending ───────────────────────────────── */

  const paletteLoop = () => {
    requestAnimationFrame(paletteLoop)
    if (paletteSettled) return

    let moving = false

    for (let i = 0; i < 2; i += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        const delta = paletteTarget[i][channel] - currentPalette[i][channel]
        if (Math.abs(delta) > 0.5) moving = true
        currentPalette[i][channel] += delta * 0.035
      }
    }

    // Writing a custom property every frame invalidates the blurred ambient
    // glows. Only touch the DOM when the rounded colour actually changed.
    const glow = `${currentPalette[0].map((value) => Math.round(value)).join(' ')}|${currentPalette[1].map((value) => Math.round(value)).join(' ')}`
    if (glow !== writtenGlow) {
      writtenGlow = glow
      const [a, b] = glow.split('|')
      rootStyle.setProperty('--glow-a', a)
      rootStyle.setProperty('--glow-b', b)
    }

    if (!moving) paletteSettled = true
  }

  paletteLoop()

  /* ── hand the galaxy over to the static dossier ────────────── */

  const dossier = $('#dossier')

  if (dossier) {
    const dossierObserver = new IntersectionObserver(
      (entries) => {
        const done = entries.some((entry) => entry.isIntersecting)
        document.body.classList.toggle('galaxy-done', done)
        experience?.setDossier?.(done)
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0 },
    )

    dossierObserver.observe(dossier)
  }

  /* ── orbit CTA still flies between chapters ────────────────── */

  $('#orbit-cta')?.addEventListener('click', (event) => {
    const href = event.currentTarget.getAttribute('href')
    const id = href?.replace(/^#/, '')
    if (!id) return

    if (experience?.state?.getSection?.(id)) {
      event.preventDefault()
      experience.focusSection(id)
    }
  })
}

/* ── debug hook ──────────────────────────────────────────────── */

if (new URLSearchParams(window.location.search).has('debug')) {
  window.__experience = experience
}
