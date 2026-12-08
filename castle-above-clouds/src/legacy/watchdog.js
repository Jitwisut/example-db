/* Loading watchdog (external script so strict CSP without 'unsafe-inline' works). */
(() => {
  const box = () => document.querySelector('#loading div')
  const show = (msg) => {
    const el = document.getElementById('loading')
    if (!el || el.classList.contains('done')) return
    const d = box()
    if (!d) return
    d.style.cssText = 'max-width:min(560px,90vw);line-height:1.9;letter-spacing:.12em;text-align:center;color:#f0a49a'
    d.textContent = ''
    d.append(document.createTextNode('THE CASTLE COULD NOT RISE'))
    d.append(document.createElement('br'))
    const span = document.createElement('span')
    span.style.cssText = 'color:#9aa6c4;letter-spacing:.04em'
    span.append(document.createTextNode(String(msg)))
    span.append(document.createElement('br'))
    span.append(document.createElement('br'))
    span.append(document.createTextNode('Reload without cache: Safari ⌥⌘R · Chrome ⇧⌘R'))
    d.append(span)
  }
  addEventListener(
    'error',
    (e) => {
      const t = e.target
      if (t && t !== window && (t.src || t.href)) show('Could not load ' + (t.src || t.href))
      else show(e.message || 'script error')
    },
    true,
  )
  setTimeout(() => {
    if (window.__castleModuleRan) return
    show('Scripts did not finish loading after 15 s.')
  }, 15000)
})()
