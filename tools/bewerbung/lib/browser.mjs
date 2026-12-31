// Steuert den Browser: Formular finden, ausfüllen, zurücklesen, weiterblättern, absenden.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { scanne, finde, erkenneCaptcha } from './scanner.mjs'
import { erkenneSystem } from './systeme.mjs'
import { loeseFeld, vergibSchluessel, passendeOption, istPlatzhalter, norm } from './zuordnung.mjs'
import { HOME, pfad, dokument, zugang, merkeZugang, neuesPasswort } from './speicher.mjs'

const COOKIE = /^(alle(s)? ablehnen|ablehnen|reject( all| non-essential)?( cookies)?|decline( all| non-essential)?( cookies)?|nur (technisch )?(notwendige|essenzielle|erforderliche).*|only (necessary|essential|required).*|(use )?necessary (cookies )?only|essential only|deny|deny all|weiter ohne.*|continue without.*|verstanden)$/i
const BEWERBEN = /^(jetzt |hier |direkt |online |sofort )*((online[- ]?)?bewerben|bewirb dich.*|zur (online-?)?bewerbung|(online-?)?bewerbung starten|apply( now| here| online| manually| for this (job|position|role))?|manuell bewerben|i.?m interested|ich bin interessiert|jetzt (online )?bewerben.*|apply now.*|online-bewerbung.*)( *[›»>→])?$/i
const MANUELL = /^(manuell bewerben|apply manually|manuell ausf[üu]llen|enter manually)$/i
const WEITER = /^((speichern (und|&) )?(weiter|fortfahren|n[äa]chste[rs]?( schritt)?)|zum n[äa]chsten schritt|(save (and|&) )?(continue|next)( step)?|continue to.*|weiter zu.*|weiter zum.*)( *[›»>→])?$/i
const ABSENDEN = [
  /^(bewerbung (jetzt |definitiv |verbindlich )?(ab)?(senden|schicken)|bewerbung (definitiv |verbindlich |jetzt )?einreichen|(jetzt )?bewerbung abschlie(ß|ss)en|submit( my| your)? application|send( my| your)? application|complete application)$/i,
  /^(konto (anlegen|erstellen)|account erstellen|create (an )?account|registrieren|sign up)$/i,
  /^(jetzt |verbindlich )?(absenden|abschicken|einreichen|senden|submit|send|[üu]bermitteln)$/i,
  /^(jetzt )?(bewerben|apply)( now)?$/i,
]
const KONTO = /^(noch kein konto.*|(neues )?konto (erstellen|anlegen)|erstellen sie ein konto,?|create (an |your )?account,?|registrier(en|ung)|jetzt registrieren|sign ?up|register)$/i
const LOGIN = /^(anmelden|einloggen|log ?in|sign ?in|[üu]bermitteln|submit)$/i
const LOGIN_MAIL = /^(anmelden mit e-?mail|sign in with email|mit e-?mail (anmelden|fortfahren)|continue with email)$/i
const DANKE = /vielen dank f[üu]r (deine|ihre|die) bewerbung|bewerbung (ist |wurde )?(erfolgreich )?(eingegangen|[üu]bermittelt|abgesendet|versendet|eingereicht|verschickt)|(deine|ihre) bewerbung (ist|wurde|haben)|thank(s| you) for (applying|your application|your interest)|application (was |has been |is )?(successfully )?(submitted|received|sent)|successfully (applied|submitted)|konto (wurde )?(erfolgreich )?(erstellt|angelegt)|account (has been |was )?(successfully )?created|we.?ve received your application/i

export class Stopp extends Error { constructor(art, text, extra = {}) { super(text); this.art = art; Object.assign(this, extra) } }
const host = (u) => new URL(u).host
const pause = (page, ms) => page.waitForTimeout(ms)
const ruhe = async (page) => { await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {}); await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {}); await pause(page, 500) }

export async function starte({ sichtbar = false, url } = {}) {
  let chromium
  try { ({ chromium } = createRequire(import.meta.url)('playwright')) } catch { throw new Error('Playwright fehlt. Im Ordner tools/bewerbung ausführen: npm install && npx playwright install chromium') }
  const browser = await chromium.launch({ headless: !sichtbar })
  const sitzung = url && pfad('sitzungen', `${host(url)}.json`)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', ...(sitzung && fs.existsSync(sitzung) ? { storageState: sitzung } : {}) })
  ctx.setDefaultTimeout(8000)
  return { browser, ctx, page: await ctx.newPage() }
}
/** Merkt sich die Anmeldung (Cookies) je Portal, damit man sich nicht jedes Mal neu anmelden muss. */
export async function merkeSitzung(ctx, url) {
  fs.mkdirSync(pfad('sitzungen'), { recursive: true, mode: 0o700 })
  const datei = pfad('sitzungen', `${host(url)}.json`)
  await ctx.storageState({ path: datei }); fs.chmodSync(datei, 0o600)
}

const drueck = async (page, k) => {
  const l = await finde(page, k.bw)
  if (!l) throw new Stopp('fehler', `Knopf „${k.text}“ ist verschwunden`)
  await l.scrollIntoViewIfNeeded().catch(() => {})
  await l.click()
}
const istLogin = (s) => s.felder.filter((f) => f.art === 'passwort').length === 1 && s.felder.filter((f) => ['text', 'langtext', 'datei'].includes(f.art)).length <= 1
const istFormular = (s) => {
  const echte = s.felder.filter((f) => !(f.bauart === 'combobox' && /sprache|language|^$/i.test(f.label)))
  const wichtig = (f) => f.art === 'datei' || /e-?mail|vorname|nachname|first name|last name|^name/i.test(f.label)
  return echte.filter((f) => f.art === 'passwort').length > 0 || echte.some((f) => f.art === 'datei') || (echte.some(wichtig) && echte.length >= 3) 
}

const nurMail = (s) => { const t = s.felder.filter((f) => f.art === 'text'); return t.length === 1 && /e-?mail/i.test(t[0].label) && !s.felder.some((f) => ['datei', 'langtext', 'passwort'].includes(f.art)) && s.knoepfe.some((k) => WEITER.test(k.text)) && !s.knoepfe.some((k) => BEWERBEN.test(k.text)) }

/** Öffnet die Stelle und klickt sich bis zum Formular durch. */
export async function oeffne({ ctx, page }, url, protokoll) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
  let cookies = false
  for (let i = 0; i < 7; i++) {
    await ruhe(page)
    let s = await scanne(page)
    const c = !cookies && s.knoepfe.find((k) => COOKIE.test(k.text))
    if (c) { cookies = true; await drueck(page, c).catch(() => {}); await pause(page, 600); s = await scanne(page) }
    if (istLogin(s)) return { page, login: true, scan: s }
    if (istFormular(s)) return { page, login: false, scan: s }
    if (nurMail(s)) throw new Stopp('uebergabe', 'Dieses Portal fragt zuerst die E-Mail ab und schickt dann einen Code oder Link. Bitte einmal selbst anmelden (Befehl „login“).')
    const k = s.knoepfe.find((k) => MANUELL.test(k.text)) || s.knoepfe.find((k) => LOGIN_MAIL.test(k.text)) || s.knoepfe.find((k) => BEWERBEN.test(k.text) && !k.aus)
    if (!k) {
      // Manche Formulare laden langsam: noch einmal in Ruhe nachsehen.
      if (i < 2) { await pause(page, 2500); continue }
      if (s.captcha) throw new Stopp('uebergabe', `${s.captcha} vor dem Formular`)
      throw new Stopp('uebergabe', 'Kein Bewerbungsformular gefunden (Anzeige abgelaufen, Botschutz oder ungewohnter Aufbau)')
    }
    protokoll?.push(`Klick: ${k.text}`)
    const neu = ctx.waitForEvent('page', { timeout: 2500 }).catch(() => null)
    await drueck(page, k).catch(async (e) => { if (/^https?:/.test(k.link)) await page.goto(k.link); else throw e })
    page = (await neu) || page
  }
  throw new Stopp('uebergabe', 'Formular nach mehreren Klicks nicht erreicht')
}

/** Anmelden, wenn Zugangsdaten hinterlegt sind; sonst zur Registrierung wechseln. */
export async function anmelden(page, scan, protokoll) {
  const z = zugang(host(page.url()))
  if (z?.aktiv && z.passwort) {
    const [mail, pw] = [scan.felder.find((f) => f.art === 'text'), scan.felder.find((f) => f.art === 'passwort')]
    if (mail) await (await finde(page, mail.bw[0])).fill(z.email)
    await (await finde(page, pw.bw[0])).fill(z.passwort)
    const k = scan.knoepfe.filter((k) => LOGIN.test(k.text)).sort((a, b) => b.submit - a.submit)
    protokoll.push(`Anmeldung bei ${host(page.url())}`)
    if (k[0]) await drueck(page, k[0]); else await page.keyboard.press('Enter')
    await ruhe(page); await pause(page, 1500)
    const s = await scanne(page)
    if (istLogin(s)) throw new Stopp('konto', 'Anmeldung hat nicht geklappt. Zugangsdaten prüfen oder E-Mail bestätigen.')
    return 'angemeldet'
  }
  // Manche Seiten (SAP) reagieren erst nach ein paar Sekunden auf Klicks, deshalb bis zu drei Versuche.
  for (let versuch = 0; versuch < 3; versuch++) {
    const k = (versuch ? await scanne(page) : scan).knoepfe.find((k) => KONTO.test(k.text))
    if (!k) throw new Stopp('konto', 'Dieses Portal verlangt ein Konto, und es gibt noch keine Zugangsdaten.')
    protokoll.push(`Klick: ${k.text}`)
    await drueck(page, k)
    for (let i = 0; i < 6; i++) {
      await pause(page, 800)
      const s = await scanne(page).catch(() => null)
      if (s && s.felder.length > 1 && !istLogin(s)) return 'registrierung'
    }
  }
  throw new Stopp('konto', 'Registrierung nicht erreichbar. Bitte Konto selbst anlegen und Zugang hinterlegen.')
}

// ---------- einzelne Felder ----------
const optionenOffen = async (page) => {
  const treffer = []
  for (const f of page.frames()) {
    const l = f.locator('[role=option]:visible, [role=listbox] li:visible')
    const texte = await l.allInnerTexts().catch(() => [])
    texte.forEach((t, i) => treffer.push({ text: t.replace(/\s+/g, ' ').trim(), l: l.nth(i) }))
  }
  return treffer.filter((t) => t.text && !/^(no options|keine (optionen|ergebnisse|treffer)|no results|loading)/i.test(t.text))
}
async function warteOptionen(page, ms = 2500) {
  for (let t = 0; t < ms; t += 250) { const o = await optionenOffen(page); if (o.length) return o; await pause(page, 250) }
  return []
}
const klappeAuf = async (page, l) => {
  await l.scrollIntoViewIfNeeded().catch(() => {})
  await l.click({ timeout: 4000 }).catch(() => l.click({ force: true }))
  let o = await warteOptionen(page, 1200)
  if (!o.length) { await l.press('ArrowDown').catch(() => {}); o = await warteOptionen(page, 1200) }
  return o
}
// Liste schließen. Nicht einfach Escape drücken: das schließt in Dialogen gern das ganze Formular.
async function klappeZu(page, l) {
  if (!(await optionenOffen(page)).length) return
  await l.click({ timeout: 1500 }).catch(() => {})
  await pause(page, 200)
  if (!(await optionenOffen(page)).length) return
  await l.evaluate((e) => e.blur?.()).catch(() => {})
  await pause(page, 200)
  if ((await optionenOffen(page)).length) await l.press('Escape', { timeout: 1500 }).catch(() => {})
}
/** Liest die Optionen einer Such-Liste aus, ohne etwas auszuwählen. */
async function liesOptionen(page, f) {
  const l = await finde(page, f.bw[0])
  if (!l) return null
  const o = await klappeAuf(page, l)
  await klappeZu(page, l)
  return o.length ? [...new Set(o.map((x) => x.text))].slice(0, 400) : null
}

async function waehleCombobox(page, f, wert) {
  const l = await finde(page, f.bw[0])
  let o = await klappeAuf(page, l)
  let text = passendeOption(o.map((x) => x.text), [wert])
  if (!text && (await l.evaluate((e) => e.tagName === 'INPUT').catch(() => false))) {
    await l.fill('').catch(() => {})
    await l.pressSequentially(String(wert).slice(0, 40), { delay: 25 })
    await pause(page, 700)
    o = await warteOptionen(page, 3500)
    text = passendeOption(o.map((x) => x.text), [wert])
  }
  const ziel = text && o.find((x) => x.text === text)
  if (ziel) { await ziel.l.click({ timeout: 3000 }).catch(() => ziel.l.dispatchEvent('click')); await pause(page, 200); return text }
  await klappeZu(page, l)
  if (f.ersatz) { const s = await finde(page, f.ersatz[0]); await s.selectOption({ label: wert }, { force: true }); return wert }
  throw new Error(`Option „${wert}“ nicht in der Liste`)
}

export async function fuelle(page, f, wert, umgebung) {
  const l = await finde(page, f.bw[0])
  if (!l) throw new Error('Feld nicht mehr da')
  if (f.art === 'passwort') return l.fill(wert === '(passwort)' ? umgebung.passwort : wert)
  if (f.art === 'datei') {
    const pfade = [].concat(wert).map(dokument)
    for (const p of pfade) if (!fs.existsSync(p)) throw new Error(`Datei fehlt: ${p}`)
    await l.setInputFiles(f.mehrere ? pfade : pfade[0])
    return pause(page, 1500)
  }
  if (f.art === 'haken') {
    if (f.wert === wert) return
    const echt = await l.evaluate((e) => e.tagName === 'INPUT')
    if (!echt) return l.click()
    return l.setChecked(wert, { timeout: 2500 }).catch(() => l.setChecked(wert, { force: true, timeout: 2500 })).catch(() => l.evaluate((e) => (e.labels?.[0] || e).click()))
  }
  if (f.bauart === 'knoepfe') {
    for (const w of [].concat(wert)) {
      const i = f.optionen.indexOf(w)
      if (i < 0) throw new Error(`Option „${w}“ fehlt`)
      const o = await finde(page, f.bw[i])
      if (await o.evaluate((e) => e.tagName === 'INPUT')) {
        await o.check({ timeout: 2500 }).catch(() => o.check({ force: true, timeout: 2500 })).catch(() => o.evaluate((e) => (e.labels?.[0] || e).click()))
      } else await o.click()
    }
    return
  }
  if (f.bauart === 'select') return l.selectOption([].concat(wert).map((label) => ({ label })), f.versteckt ? { force: true } : {})
  if (f.bauart === 'combobox') { for (const w of [].concat(wert)) await waehleCombobox(page, f, w); return }
  // Text, Langtext, Datum
  await l.fill(String(wert)).catch(async () => { await l.click(); await l.press('ControlOrMeta+a'); await l.pressSequentially(String(wert), { delay: 15 }) })
  const da = await l.evaluate((e) => (e.value ?? e.textContent) || '')
  if (!gleich(da, wert)) { await l.click(); await l.press('ControlOrMeta+a'); await l.pressSequentially(String(wert), { delay: 20 }) }
  if (umgebung?.regel === 'ortland') {
    // Ortsfelder mit Vorschlägen (Lever u. a.) behalten nur einen angeklickten Vorschlag.
    const stadt = String(wert).split(',')[0]
    const v = l.page().locator('[class*=dropdown i]:visible, [class*=suggest i]:visible, [class*=autocomplete i]:visible, [role=option]:visible').getByText(stadt).first()
    await l.fill(''); await l.pressSequentially(stadt, { delay: 60 })
    if (await v.waitFor({ timeout: 4000 }).then(() => true, () => false)) { await v.click(); return pause(page, 300) }
    await l.fill(String(wert))
  }
  await l.evaluate((e) => e.blur()).catch(() => {})
}

const glatt = (x) => norm([].concat(x).join('|')).replace(/[^\p{L}\p{N}]+/gu, '')
export function gleich(ist, soll) {
  const [a, b] = [glatt(ist), glatt(soll)]
  if (a === b) return true
  // Telefonfelder formatieren gern um: Ziffern vergleichen
  const [x, y] = [a.replace(/\D/g, ''), b.replace(/\D/g, '')]
  return /^[+\d\s()/-]{7,}$/.test(String(soll)) && x.slice(-8) === y.slice(-8)
}
function stimmt(f, soll, scanFeld) {
  if (!scanFeld) return true // nach dem Upload/Umschalten ausgeblendet
  if (f.art === 'passwort') return !!scanFeld.wert
  if (f.art === 'haken') return scanFeld.wert === soll
  if (f.art === 'datei') return true // viele Portale leeren das Feld nach dem Upload; der Screenshot zeigt es
  if (f.art === 'mehrfach' && f.bauart !== 'knoepfe') return true
  if (f.bauart === 'combobox') return gleich(scanFeld.wert, soll) || glatt(scanFeld.wert).includes(glatt(soll)) || (!!scanFeld.wert && glatt(soll).includes(glatt(scanFeld.wert)))
  if (f.regel === 'ortland') return glatt(scanFeld.wert).includes(glatt(String(soll).split(',')[0]))
  return gleich(scanFeld.wert, soll)
}

function endknopf(s) {
  for (const re of ABSENDEN) { const t = s.knoepfe.filter((k) => re.test(k.text)); if (t.length) return t.sort((a, b) => a.submit - b.submit).at(-1) }
  return null
}

/**
 * Geht das ganze Formular durch.
 *  loese(feld)   → Ergebnis wie loeseFeld()
 *  weiterErlaubt → false: vor dem ersten „Weiter“ anhalten, denn dabei gehen Daten schon an das Unternehmen
 *  dateien       → 'immer' oder 'spaet' (erst hochladen, wenn es weitere Schritte gibt oder abgesendet wird)
 * Hält immer vor dem letzten Knopf an. Gibt Felder, Bilder und den Absende-Knopf zurück.
 */
export async function gehDurch(page, { loese, ordnerBilder, dateien = 'spaet', klicks = [], umgebung, protokoll, weiterErlaubt = true }) {
  const erg = { felder: [], bilder: [], knopf: null, schritte: 0, captcha: null, probleme: [] }
  const zaehler = {}
  for (let schritt = 1; schritt <= 15; schritt++) {
    erg.schritte = schritt
    const gesehen = new Set()
    for (const k of klicks.filter((k) => k.schritt === schritt)) {
      const t = (await scanne(page)).knoepfe.find((x) => norm(x.text) === norm(k.text))
      if (t) { await drueck(page, t); await pause(page, 800); protokoll.push(`Klick: ${k.text}`) } else erg.probleme.push(`Knopf „${k.text}“ in Schritt ${schritt} nicht gefunden`)
    }
    let s, aktuell
    // Antworten können neue Felder einblenden, deshalb mehrere Runden.
    for (let runde = 0; runde < 6; runde++) {
      s = await scanne(page)
      const z = Object.fromEntries(Object.entries(zaehler))
      const felder = vergibSchluessel(s.felder.filter((f) => !(f.bauart === 'combobox' && /^(sprache|language)?$|languageSelector/i.test(f.label || f.id) )), schritt, z)
      aktuell = new Map(felder.map((f) => [f.key, f]))
      const neue = felder.filter((f) => !gesehen.has(f.key))
      if (!neue.length) break
      const extra = {
        vorwahlFeld: felder.some((f) => /country (phone )?code|l[äa]ndervorwahl|landesvorwahl/i.test(f.label)),
        hausnummerFeld: felder.some((f) => /^(hausnummer|haus-?nr|house number)/i.test(norm(f.label))),
      }
      for (const f of neue) {
        gesehen.add(f.key)
        if (f.bauart === 'combobox' && !f.optionen) f.optionen = await liesOptionen(page, f)
        const e = loese(f, extra)
        const eintrag = { ...f, vorher: f.wert, ...e }
        delete eintrag.frame
        erg.felder.push(eintrag)
        if (e.status !== 'ok') continue
        if (f.art === 'datei' && dateien === 'spaet') { eintrag.wartetAufUpload = true; continue }
        try { await fuelle(page, f, e.wert, { ...umgebung, regel: e.regel }) } catch (x) { eintrag.status = 'offen'; eintrag.grund = `Ausfüllen hat nicht geklappt: ${x.message.split('\n')[0]}`; eintrag.technisch = true }
      }
      await pause(page, 400)
    }
    const hier = erg.felder.filter((f) => f.schritt === schritt)
    const weiter = s.knoepfe.filter((k) => WEITER.test(k.text)).at(-1)
    const ende = endknopf(s)
    const mehr = weiter && !(ende && ABSENDEN[0].test(ende.text))
    if (mehr && weiterErlaubt) for (const f of hier.filter((f) => f.wartetAufUpload)) {
      try { await fuelle(page, { ...f, bw: (aktuell.get(f.key) || f).bw }, f.wert, umgebung); delete f.wartetAufUpload } catch (x) { f.status = 'offen'; f.grund = x.message; f.technisch = true }
    }
    // Zurücklesen: steht wirklich drin, was drinstehen soll?
    s = await scanne(page)
    const jetzt = new Map(vergibSchluessel(s.felder, schritt, { ...zaehler }).map((f) => [f.key, f]))
    for (const f of hier.filter((f) => f.status === 'ok')) {
      if (stimmt(f, f.wert, jetzt.get(f.key))) continue
      f.status = 'offen'; f.technisch = true; f.grund = `Im Formular steht „${jetzt.get(f.key).wert}“ statt „${f.wert}“`
    }
    erg.captcha = await erkenneCaptcha(page) || (hier.some((f) => f.captcha) ? 'Bild-Captcha' : null)
    const bild = path.join(ordnerBilder, `schritt-${schritt}.png`)
    await page.screenshot({ path: bild, fullPage: true, animations: 'disabled' }).then(() => erg.bilder.push(bild)).catch(() => {})
    if (!mehr) {
      if (!ende) erg.probleme.push('Kein Absende-Knopf gefunden')
      erg.knopf = ende
      return erg
    }
    if (hier.some((f) => f.status === 'offen' && f.pflicht)) return { ...erg, unvollstaendig: true }
    if (!weiterErlaubt) return { ...erg, brauchtStart: true, knopf: weiter }
    const vorher = JSON.stringify([page.url(), s.felder.map((f) => f.label)])
    const frisch = (await scanne(page)).knoepfe.filter((k) => WEITER.test(k.text)).at(-1)
    await drueck(page, frisch); protokoll.push(`Klick: ${frisch.text}`)
    let danach
    for (let i = 0; i < 12; i++) { await pause(page, 700); danach = await scanne(page); if (danach.knoepfe.length && JSON.stringify([page.url(), danach.felder.map((f) => f.label)]) !== vorher) break }
    if (JSON.stringify([page.url(), danach.felder.map((f) => f.label)]) === vorher) {
      erg.probleme.push(`Schritt ${schritt} lässt sich nicht abschließen${danach.fehler.length ? ': ' + danach.fehler.slice(0, 4).join(' / ') : ''}`)
      return { ...erg, unvollstaendig: true }
    }
    await ruhe(page)
  }
  erg.probleme.push('Mehr als 15 Schritte: abgebrochen')
  return { ...erg, unvollstaendig: true }
}

/** Letzter Klick. Erfolg nur bei klarer Bestätigung, sonst „unklar“ – es wird nie automatisch wiederholt. */
export async function sendeAb(page, knopf, bild) {
  const s = await scanne(page)
  const k = s.knoepfe.filter((x) => x.text === knopf.text).at(-1)
  if (!k) throw new Stopp('fehler', `Absende-Knopf „${knopf.text}“ nicht mehr da`)
  if (k.aus) throw new Stopp('fehler', `Absende-Knopf „${knopf.text}“ ist gesperrt`)
  const text = async () => (await Promise.all(page.frames().map((f) => f.evaluate(() => document.body?.innerText || '').catch(() => '')))).join('\n')
  const vorDanke = DANKE.test(await text())
  await drueck(page, k)
  let ergebnis = { status: 'unklar', text: 'Keine eindeutige Bestätigung gefunden' }
  for (let i = 0; i < 20; i++) {
    await pause(page, 1000)
    const t = await text()
    const m = t.match(DANKE)
    if (m && !vorDanke) { ergebnis = { status: 'abgesendet', text: t.split('\n').find((z) => DANKE.test(z))?.trim().slice(0, 200) }; break }
    const n = await scanne(page).catch(() => null)
    if (!n) continue
    if (n.captcha) { ergebnis = { status: 'uebergabe', text: `${n.captcha} beim Absenden` }; break }
    if (i >= 3 && n.fehler.length && n.knoepfe.some((x) => x.text === knopf.text)) { ergebnis = { status: 'fehler', text: `Formular meldet: ${n.fehler.slice(0, 5).join(' / ')}` }; break }
  }
  await page.screenshot({ path: bild, fullPage: true }).catch(() => {})
  return ergebnis
}

export function passwortFuer(url, email) {
  const h = host(url)
  const z = zugang(h)
  return z?.passwort || merkeZugang(h, { email, passwort: neuesPasswort(), aktiv: false }).passwort
}
export { erkenneSystem, scanne, loeseFeld, istPlatzhalter, HOME, host }
