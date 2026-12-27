// Liest alle Formularfelder einer Seite aus: auch in iframes und offenen Shadow-DOMs.
// `imBrowser` läuft in der Seite selbst und darf deshalb nichts von außen benutzen.

function imBrowser(start) {
  const sauber = (s) => (s || '').replace(/[\s\u00a0\u200b]+/g, ' ').trim()
  const alle = []
  const lauf = (wurzel) => {
    for (const el of wurzel.querySelectorAll('*')) {
      alle.push(el)
      if (el.shadowRoot) lauf(el.shadowRoot)
    }
  }
  lauf(document)
  alle.forEach((el) => el.removeAttribute('data-bw')) // alte Nummern löschen, sonst trifft ein Klick das falsche Element

  const sichtbar = (el) => {
    if (!el || !el.getClientRects().length) return false
    const st = getComputedStyle(el)
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 1 && r.height > 1 && r.right + scrollX > 0 && r.bottom + scrollY > 0
  }
  // Spam-Fallen (Honeypots): für Menschen unsichtbar. Wer sie ausfüllt, wird aussortiert.
  const falle = (el) => {
    if (/honey[-_ ]?pot/i.test(`${el.id} ${el.getAttribute('name')} ${el.className} ${el.getAttribute('aria-label')}`)) return true
    for (let k = el, i = 0; k && i < 5; i++, k = eltern(k)) {
      const st = getComputedStyle(k), b = k.getBoundingClientRect()
      if (Number(st.opacity) === 0) return true
      if (i > 0 && st.overflow === 'hidden' && (b.width <= 2 || b.height <= 2)) return true
      if (/rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(st.clip) || /inset\((50|100)%\)/.test(st.clipPath)) return true
    }
    return el.tabIndex === -1 && el.getAttribute('autocomplete') === 'off' && !!el.closest('[aria-hidden=true]')
  }
  const perId = (el, id) => {
    const w = el.getRootNode()
    try { return w.querySelector('#' + CSS.escape(id)) || document.getElementById(id) } catch { return null }
  }
  const eltern = (el) => el.assignedSlot || el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null)
  const nurZeichen = (t) => (/[\p{L}\p{N}]/u.test(t) ? t : '')
  const text = (el) => {
    if (!el) return ''
    // Nur sichtbaren Text lesen, ohne Eingabefelder, Knöpfe und eingeblendete Hinweise.
    const sammle = (n) => {
      if (n.nodeType === 3) return n.textContent
      if (n.nodeType !== 1 || n.matches('script,style,select,textarea,input,button,[role=listbox],[role=option],svg,template')) return ''
      if (n !== el) { const st = getComputedStyle(n); if (st.display === 'none' || st.visibility === 'hidden') return '' }
      return [...n.childNodes].map(sammle).join(/^(SPAN|B|I|EM|STRONG|A|SUP|ABBR|FONT)$/.test(n.tagName) ? '' : ' ')
    }
    return nurZeichen(sauber(sammle(el)))
  }
  const perAria = (el, attr) => sauber((el.getAttribute(attr) || '').split(/\s+/).filter(Boolean).map((id) => text(perId(el, id))).join(' '))

  const labelVon = (el) => {
    for (const l of el.labels || []) { const t = text(l); if (t) return t }
    if (el.id) {
      try { const t = text(el.getRootNode().querySelector(`label[for="${CSS.escape(el.id)}"]`)); if (t) return t } catch {}
    }
    return perAria(el, 'aria-labelledby') || sauber(el.getAttribute('aria-label')) || text(el.closest('label'))
  }
  // Fallback: der nächste Text oberhalb des Feldes, solange der Container nur dieses eine Feld (bzw. diese Gruppe) enthält.
  const FELD = 'input:not([type=hidden]),select,textarea'
  const fremd = (k, gruppe) => [...k.querySelectorAll(FELD)].some((x) => !gruppe.includes(x) && sichtbar(x))
  // Tabellen- und Zeilenlayout: Beschriftung steht in der Zelle davor.
  const davor = (k) => {
    const v = k.previousElementSibling
    if (!v || v.matches(FELD) || v.querySelector(FELD) || !sichtbar(v)) return ''
    const t = text(v)
    return t.length <= 300 ? t : ''
  }
  const labelAusUmgebung = (el, gruppe = [el]) => {
    if (gruppe.length === 1 && davor(el)) return davor(el)
    let k = eltern(el)
    for (let i = 0; k && i < 7; i++, k = eltern(k)) {
      if (fremd(k, gruppe)) return ''
      const kopf = k.querySelector('legend,label,h2,h3,h4,h5,[class*=label i],[class*=question i],[class*=title i]')
      if (kopf && !gruppe.some((g) => [...(g.labels || [])].includes(kopf) || kopf.contains(g))) { const t = text(kopf); if (t) return t }
      const direkt = sauber([...k.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '))
      if (direkt.length > 2 && !gruppe.some((g) => [...(g.labels || [])].includes(k))) return direkt
      if (davor(k)) return davor(k)
    }
    return ''
  }
  const gruppenLabel = (els) => {
    const g = els[0].closest('fieldset,[role=radiogroup],[role=group]')
    if (g) {
      const t = text(g.querySelector('legend')) || perAria(g, 'aria-labelledby') || sauber(g.getAttribute('aria-label'))
      if (t) return t
    }
    return labelAusUmgebung(els[0], els)
  }
  const abschnitt = (el) => {
    for (let k = eltern(el), i = 0; k && i < 12; i++, k = eltern(k)) {
      const h = [...(k.querySelectorAll?.(':scope > h1,:scope > h2,:scope > h3,:scope > legend,:scope > header') || [])].find(sichtbar)
      if (h) return text(h).slice(0, 120)
    }
    return ''
  }
  const STERN = /[*✱＊]|\(?(pflichtfeld|pflichtangabe|erforderlich|required|obligatorisch)\)?/i
  const sternDaneben = (el, gruppe) => {
    for (let k = eltern(el), i = 0; k && i < 5; i++, k = eltern(k)) {
      if (fremd(k, gruppe)) return false
      if ([...k.querySelectorAll('span,sup,b,i,em,abbr,font,td,div')].some((x) => /^[*✱]$/.test(x.textContent.trim()))) return true
    }
    return false
  }
  const pflicht = (el, label, gruppe = [el]) =>
    (!/optional|freiwillig/i.test(label) && sternDaneben(el, gruppe)) ||
    el.required || el.getAttribute('aria-required') === 'true' || !!el.closest('[aria-required=true]') || /required|pflicht/i.test([...(el.labels || [])].map((l) => l.className).join(' ')) || (STERN.test(label) && !/nicht erforderlich|not required/i.test(label))

  const gewaehlt = (el) => {
    let k = el
    for (let i = 0; k && i < 5; i++, k = eltern(k)) {
      const w = k.querySelectorAll('[class*=single-value i],[class*=singleValue],[class*=multi-value__label i],[class*=multiValueLabel]')
      if (w.length) return [...w].map((x) => sauber(x.textContent)).join(' | ')
      if (k.querySelectorAll('input:not([type=hidden]),select').length > 1) break
    }
    return ''
  }
  const felder = []
  const erledigt = new Set()
  let nr = start
  const markiere = (el) => { el.setAttribute('data-bw', String(nr)); return nr++ }
  const technik = (el) => {
    const t = []
    for (let k = el, i = 0; k && i < 4 && !(i && fremd(k, [el])); i++, k = eltern(k)) for (const a of ['data-ui', 'data-testid', 'data-qa', 'data-automation-id', 'data-field', 'data-field-path']) if (k.getAttribute(a)) t.push(k.getAttribute(a))
    return t.join(' ').slice(0, 200)
  }
  const basis = (el, label, gruppe) => ({
    technik: technik(el),
    label: label.slice(0, 600),
    name: el.getAttribute('name') || '',
    id: el.id || '',
    autocomplete: el.getAttribute('autocomplete') || '',
    platzhalter: sauber(el.getAttribute('placeholder')),
    hinweis: perAria(el, 'aria-describedby').slice(0, 300),
    abschnitt: abschnitt(el),
    pflicht: pflicht(el, label, gruppe),
    maxLaenge: el.maxLength > 0 ? el.maxLength : null,
  })

  for (const el of alle) {
    if (erledigt.has(el)) continue
    const tag = el.tagName
    const rolle = el.getAttribute('role') || ''
    const typ = (el.getAttribute('type') || 'text').toLowerCase()

    if (tag === 'INPUT' && ['hidden', 'submit', 'button', 'image', 'reset', 'search'].includes(typ) && rolle !== 'combobox') continue
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue

    if (tag === 'INPUT' && typ === 'file') {
      const label = labelVon(el) || ''
      const um = labelAusUmgebung(el)
      const generisch = !label || /^(datei|upload|attach|browse|durchsuchen|hochladen|choose|select|drop|hinzuf|anh[äa]ng)/i.test(label)
      felder.push({ ...basis(el, generisch && um ? um : label || um), art: 'datei', accept: el.accept || '', mehrere: el.multiple, wert: [...el.files].map((f) => f.name).join(', '), bw: [markiere(el)] })
      continue
    }
    if (tag === 'INPUT' && (typ === 'radio' || typ === 'checkbox')) {
      const wurzel = el.form || el.getRootNode()
      let gruppe = el.name ? [...wurzel.querySelectorAll(`input[type=${typ}]`)].filter((x) => x.name === el.name) : [el]
      if (!el.name && typ === 'radio') {
        const rg = el.closest('fieldset,[role=radiogroup]')
        if (rg) gruppe = [...rg.querySelectorAll('input[type=radio]')]
      }
      if (typ === 'checkbox' && gruppe.length <= 2) {
        const fs = el.closest('fieldset,[role=group]')
        const inFs = fs ? [...fs.querySelectorAll('input[type=checkbox]')] : []
        const kopf = fs && (text(fs.querySelector('legend,[class*=question i],[class*=title i]')) || perAria(fs, 'aria-labelledby'))
        if (inFs.length > 1 && kopf && inFs.length === fs.querySelectorAll('input:not([type=hidden]),select,textarea').length && !inFs.some((x) => x.required)) gruppe = inFs
      }
      gruppe.forEach((x) => erledigt.add(x))
      const zeigbar = (x) => sichtbar(x) || [...(x.labels || [])].some(sichtbar) || sichtbar(x.parentElement)
      if (!gruppe.some(zeigbar)) continue
      if (typ === 'checkbox' && gruppe.length === 1) {
        const label = labelVon(el) || labelAusUmgebung(el)
        felder.push({ ...basis(el, label), art: 'haken', wert: el.checked, bw: [markiere(el)] })
      } else {
        const optionen = gruppe.map((x) => labelVon(x) || x.value)
        const label = gruppenLabel(gruppe)
        const b = basis(el, label, gruppe)
        b.pflicht = b.pflicht || gruppe.some((x) => x.required)
        felder.push({ ...b, art: typ === 'radio' ? 'auswahl' : 'mehrfach', bauart: 'knoepfe', optionen, wert: optionen.filter((_, i) => gruppe[i].checked).join(' | '), bw: gruppe.map(markiere) })
      }
      continue
    }
    if (rolle === 'radiogroup' && !el.querySelector('input[type=radio]')) {
      const r = [...el.querySelectorAll('[role=radio]')]
      r.forEach((x) => erledigt.add(x))
      if (!r.length || !r.some(sichtbar)) continue
      const optionen = r.map((x) => labelVon(x) || text(x) || sauber(x.textContent))
      const label = perAria(el, 'aria-labelledby') || sauber(el.getAttribute('aria-label')) || labelAusUmgebung(el)
      felder.push({ ...basis(el, label), art: 'auswahl', bauart: 'knoepfe', optionen, wert: optionen.filter((_, i) => r[i].getAttribute('aria-checked') === 'true').join(' | '), bw: r.map(markiere) })
      continue
    }
    if (tag === 'SELECT') {
      // Verstecktes <select> hinter einer schönen Attrappe trotzdem aufnehmen, sofern die Umgebung sichtbar ist.
      if (!sichtbar(el) && !sichtbar(el.parentElement)) continue
      const label = labelVon(el) || labelAusUmgebung(el)
      const opts = [...el.options].filter((o) => !o.disabled)
      const optionen = opts.map((o) => sauber(o.textContent)).filter(Boolean)
      felder.push({ ...basis(el, label), art: el.multiple ? 'mehrfach' : 'auswahl', bauart: 'select', versteckt: !sichtbar(el), optionen: optionen.slice(0, 400), wert: el.value ? sauber(el.selectedOptions[0]?.textContent) : '', bw: [markiere(el)] })
      continue
    }
    // Ja/Nein als Knopfgruppe (z. B. Ashby)
    if (rolle === 'group' && el.querySelector('button[aria-pressed]')) {
      const k = [...el.querySelectorAll('button[aria-pressed]')]
      if (k.length < 2 || k.length > 8 || !k.some(sichtbar)) continue
      ;[...k, ...el.querySelectorAll('input')].forEach((x) => erledigt.add(x))
      const optionen = k.map((x) => sauber(x.textContent))
      const f = el.querySelector('input')
      const label = perAria(el, 'aria-labelledby') || sauber(el.getAttribute('aria-label')) || (f && labelVon(f)) || labelAusUmgebung(el)
      felder.push({ ...basis(f || el, label), art: 'auswahl', bauart: 'knoepfe', optionen, wert: optionen.filter((_, i) => k[i].getAttribute('aria-pressed') === 'true').join(' | '), bw: k.map(markiere) })
      continue
    }
    const listenknopf = tag === 'BUTTON' && el.getAttribute('aria-haspopup') === 'listbox'
    if ((rolle === 'combobox' && tag !== 'SELECT') || listenknopf || (tag === 'INPUT' && /list|both/.test(el.getAttribute('aria-autocomplete') || ''))) {
      if (!sichtbar(el) && !sichtbar(el.parentElement)) continue
      if (tag !== 'INPUT') el.querySelectorAll('input').forEach((x) => erledigt.add(x))
      const label = labelVon(el) || labelAusUmgebung(el)
      felder.push({ ...basis(el, label), art: 'auswahl', bauart: 'combobox', optionen: null, wert: tag === 'INPUT' ? el.value || gewaehlt(el) : text(el) || sauber(el.textContent), bw: [markiere(el)] })
      continue
    }
    if (rolle === 'checkbox' || rolle === 'switch') {
      if (!sichtbar(el) || el.querySelector('input')) continue
      felder.push({ ...basis(el, labelVon(el) || labelAusUmgebung(el)), art: 'haken', wert: el.getAttribute('aria-checked') === 'true', bw: [markiere(el)] })
      continue
    }
    const reich = el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === ''
    if (tag === 'INPUT' || tag === 'TEXTAREA' || reich) {
      if (!sichtbar(el) || falle(el)) continue
      if (el.readOnly && !/date|datum/i.test(el.id + el.name + el.className)) continue
      const label = labelVon(el) || labelAusUmgebung(el) || sauber(el.getAttribute('placeholder')) || el.getAttribute('name') || ''
      const art = tag === 'TEXTAREA' || reich ? 'langtext' : typ === 'date' ? 'datum' : typ === 'password' ? 'passwort' : 'text'
      felder.push({ ...basis(el, label), art, typ, wert: reich ? sauber(el.textContent) : el.value, bw: [markiere(el)] })
    }
  }

  const knoepfe = []
  for (const el of alle) {
    const tag = el.tagName
    const istKnopf = tag === 'BUTTON' || (tag === 'INPUT' && /^(submit|button)$/i.test(el.type)) || el.getAttribute('role') === 'button' || tag === 'A'
    if (!istKnopf || !sichtbar(el)) continue
    const t = sauber(el.getAttribute('aria-label')) || sauber(el.textContent) || sauber(el.value)
    if (!t || t.length > 80) continue
    if (!el.hasAttribute('data-bw')) markiere(el)
    knoepfe.push({ text: t, link: tag === 'A' ? el.href : '', submit: el.type === 'submit', aus: !!el.disabled || el.getAttribute('aria-disabled') === 'true', bw: Number(el.getAttribute('data-bw')) })
  }
  const fehler = alle
    .filter((el) => (el.getAttribute('role') === 'alert' || /(^|[\s_-])(error|fehler|invalid)([\s_-]|$|message)/i.test(el.getAttribute('class') || '')) && sichtbar(el) && !el.querySelector('input,select,textarea'))
    .map((el) => text(el)).filter((t) => t && t.length < 300)
  // Schöne Attrappe + verstecktes <select> sind ein und dasselbe Feld: zusammenlegen.
  const kern = (t) => t.toLowerCase().replace(/\(?(required|pflichtfeld)\)?/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const einzeln = []
  for (const f of felder) {
    const nahe = einzeln.slice(-2).find((g) => {
      const c = f.bauart === 'combobox' ? f : g, s = f.bauart === 'select' ? f : g
      return c !== s && c.bauart === 'combobox' && s.bauart === 'select' && kern(s.label) && kern(c.label).startsWith(kern(s.label)) && !g.ersatz
    })
    if (!nahe) { einzeln.push(f); continue }
    const c = f.bauart === 'combobox' ? f : nahe, s = f.bauart === 'select' ? f : nahe
    Object.assign(nahe, { ...s, art: s.art, bauart: 'combobox', bw: c.bw, ersatz: s.bw, pflicht: s.pflicht || c.pflicht, wert: s.wert || (kern(c.wert) && !/(please )?select|w[äa]hlen/i.test(c.wert) ? c.wert : '') })
  }
  return { felder: einzeln, knoepfe, fehler: [...new Set(fehler)], naechste: nr }
}

/** Scannt alle Frames. Jedes Feld bekommt `frame` (Index), damit es später wiedergefunden wird. */
export async function scanne(page) {
  let nr = 1
  const ergebnis = { url: page.url(), titel: await page.title().catch(() => ''), felder: [], knoepfe: [], fehler: [], captcha: null }
  const frames = page.frames()
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    if (/recaptcha|hcaptcha|challenges\.cloudflare|googletagmanager|doubleclick/.test(f.url())) continue
    if (i > 0) {
      const el = await f.frameElement().catch(() => null)
      if (!el || !(await el.isVisible().catch(() => false))) continue
    }
    const r = await f.evaluate(imBrowser, nr).catch(() => null)
    if (!r) continue
    nr = r.naechste
    ergebnis.felder.push(...r.felder.map((x) => ({ ...x, frame: f.url() })))
    ergebnis.knoepfe.push(...r.knoepfe.map((x) => ({ ...x, frame: f.url() })))
    ergebnis.fehler.push(...r.fehler)
  }
  ergebnis.captcha = await erkenneCaptcha(page)
  return ergebnis
}

/** Meldet nur sichtbare Captchas. Das System löst oder umgeht sie nie, es übergibt an den Menschen. */
export async function erkenneCaptcha(page) {
  for (const f of page.frames()) {
    const u = f.url()
    const art = /recaptcha/.test(u) ? 'reCAPTCHA' : /hcaptcha/.test(u) ? 'hCaptcha' : /challenges\.cloudflare/.test(u) ? 'Cloudflare Turnstile' : /friendlycaptcha/.test(u) ? 'Friendly Captcha' : null
    if (!art || /size=invisible/.test(u)) continue
    const el = await f.frameElement().catch(() => null)
    const box = await el?.boundingBox().catch(() => null)
    if (box && box.width > 60 && box.height > 40 && (await el.isVisible().catch(() => false))) return art
  }
  if (await page.locator('.frc-captcha:visible, input[name*=captcha i]:visible, img[src*=captcha i]:visible').count().catch(() => 0)) return 'Bild- oder Rätsel-Captcha'
  return null
}

/** Findet ein Element über seine Scan-Nummer, egal in welchem Frame oder Shadow-DOM. */
export async function finde(page, nr) {
  for (const f of page.frames()) {
    const l = f.locator(`[data-bw="${nr}"]`)
    if (await l.count().catch(() => 0)) return l.first()
  }
  return null
}
