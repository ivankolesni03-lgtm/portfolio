#!/usr/bin/env node
// Bewerbungs-Assistent: ausfüllen, per Telegram freigeben lassen, erst dann absenden. Anleitung: README.md
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import readline from 'node:readline'
import { Writable } from 'node:stream'
import * as sp from './lib/speicher.mjs'
import * as tg from './lib/telegram.mjs'
import * as post from './lib/mail.mjs'
import * as br from './lib/browser.mjs'
import { loeseFeld, norm } from './lib/zuordnung.mjs'

const HIER = path.dirname(fileURLToPath(import.meta.url))
const { values: o, positionals: [befehl, ziel, ...rest] } = parseArgs({
  allowPositionals: true,
  options: {
    firma: { type: 'string' }, stelle: { type: 'string' }, land: { type: 'string' }, quelle: { type: 'string' }, anschreiben: { type: 'string' },
    klick: { type: 'string', multiple: true }, datei: { type: 'string', multiple: true }, titel: { type: 'string' }, betreff: { type: 'string' }, textdatei: { type: 'string' }, text: { type: 'string' },
    antwort: { type: 'string' }, original: { type: 'string' }, datum: { type: 'string' }, hinweis: { type: 'string' }, fertig: { type: 'boolean' },
    minuten: { type: 'string' }, sichtbar: { type: 'boolean' }, senden: { type: 'boolean' }, json: { type: 'boolean' }, leer: { type: 'boolean' },
  },
})
// Führt Claude nach dem Ja mit eigenen Werkzeugen aus (z. B. Gmail), nicht der Browser.
const vonHand = (b) => b.art === 'frei' || (b.art === 'mail' && !post.bereit())
const sage = (...x) => console.log(...x)
const zeile = (f) => `${{ ok: '✓', offen: '❗', leer: '·' }[f.status] || ' '}${f.pflicht ? '*' : ' '} [${f.key}] ${f.status === 'ok' ? '= ' + JSON.stringify(f.wert) : f.grund || ''}${f.status !== 'ok' && f.optionen ? `  Optionen: ${f.optionen.slice(0, 12).join(' | ')}${f.optionen.length > 12 ? ` … (${f.optionen.length})` : ''}` : ''}`

async function geheim(frage) {
  process.stdout.write(frage)
  const rl = readline.createInterface({ input: process.stdin, output: new Writable({ write: (_, __, fertig) => fertig() }), terminal: !!process.stdin.isTTY })
  const t = await new Promise((r) => { rl.once('line', r); rl.once('close', () => r('')) })
  rl.close(); sage('')
  return t.trim()
}
const umfeld = (b) => ({ profil: sp.profil(), bibliothek: sp.bibliothek(), eigene: b.eigene || {}, dokumente: b.dokumente || {}, firma: b.firma, land: b.land, quelle: b.quelle, sprache: b.sprache || 'de' })

async function vorbereiten(b) {
  const ctx = umfeld(b)
  const protokoll = []
  const s = await br.starte({ url: b.url, sichtbar: o.sichtbar })
  Object.assign(b, { felder: [], bilder: [], probleme: [], uebergabe: null, konto: false, freigabe: null, gesendet: null, bereit: false })
  try {
    let { page, login, scan } = await br.oeffne(s, b.url, protokoll)
    b.system = (await br.erkenneSystem(page)).name
    b.sprache = ctx.sprache = /^en/i.test(await page.evaluate(() => document.documentElement.lang)) ? 'en' : 'de'
    if (login) {
      const wie = await br.anmelden(page, scan, protokoll)
      b.konto = wie === 'registrierung'
      if (wie === 'angemeldet') await br.merkeSitzung(s.ctx, b.url)
    }
    const mitPasswort = b.konto || scan.felder.some((f) => f.art === 'passwort')
    const erg = await br.gehDurch(page, {
      loese: (f, extra) => loeseFeld(f, { ...ctx, ...extra }), klicks: b.klicks, protokoll, ordnerBilder: sp.ordner(b.id),
      weiterErlaubt: !!b.startErlaubt || ctx.profil.einstellungen?.entwuerfeErlaubt === true,
      umgebung: { passwort: mitPasswort ? br.passwortFuer(page.url(), ctx.profil.person?.email) : null },
    })
    Object.assign(b, { felder: erg.felder, bilder: erg.bilder, schritte: erg.schritte, absendeKnopf: erg.knopf?.text || null, probleme: erg.probleme, unvollstaendig: !!erg.unvollstaendig, startNoetig: !!erg.brauchtStart })
    if (b.absendeKnopf && /konto|account|registr|sign up/i.test(b.absendeKnopf)) b.konto = true
    if (erg.captcha && !b.startNoetig) b.uebergabe = `${erg.captcha} auf der Seite, das darf nur ein Mensch lösen.`
    b.bereit = !b.unvollstaendig && !b.uebergabe && !!b.absendeKnopf && !erg.probleme.length && !erg.felder.some((f) => f.status === 'offen' && (f.pflicht || f.technisch))
  } catch (e) {
    if (!(e instanceof br.Stopp)) throw e
    b.system ||= 'unbekannt'; b.schritte ||= 0
    if (e.art === 'fehler') b.probleme.push(e.message); else b.uebergabe = e.message
    await s.ctx.pages().at(-1)?.screenshot({ path: path.join(sp.ordner(b.id), 'stand.png') }).then(() => b.bilder.push(path.join(sp.ordner(b.id), 'stand.png'))).catch(() => {})
  } finally { await s.browser.close() }
  Object.assign(b, { protokoll, status: 'entwurf' })
  sp.sichere(b)
  return b
}

/** „Ja“ gedrückt: entweder weiter ausfüllen (mehrstufig) oder absenden. */
function pruefeMailFreigabe(b) {
  if (b.art !== 'mail' || b.status !== 'freigegeben') throw new Error(`Nicht freigegeben (${b.status}).`)
  if (sp.planHash(b) !== b.freigabe?.hash || Date.now() - new Date(b.freigabe.zeit) > 72 * 3600e3) throw new Error('Freigabe gilt nicht mehr. Bitte neu senden.')
}
async function sendeMail(b) {
  pruefeMailFreigabe(b)
  b.status = 'sende'; sp.sichere(b)
  const p = sp.profil().person || {}
  try {
    await post.sende(b, `${p.vorname || ''} ${p.nachname || ''}`.trim())
    Object.assign(b, { status: 'abgesendet', abgesendetAm: new Date().toISOString(), ergebnis: 'Von Gmail angenommen' })
  } catch (e) { Object.assign(b, { status: post.sicherNichtGesendet(e) ? 'fehler' : 'unklar', ergebnis: e.message }) }
  sp.sichere(b)
  await tg.text({ abgesendet: `🎉 E-Mail an <b>${tg.esc(b.firma)}</b> gesendet (${tg.esc(b.an)}).`, fehler: `⚠️ E-Mail an <b>${tg.esc(b.firma)}</b> ging nicht raus: ${tg.esc(b.ergebnis)}`, unklar: `⚠️ Unklar, ob die E-Mail an <b>${tg.esc(b.firma)}</b> rausging. Bitte schau in Gmail unter „Gesendet“, ich sende nicht noch einmal.` }[b.status])
  return b
}

async function nachJa(b) {
  if (b.art === 'mail') {
    try { return await sendeMail(b) } catch (e) { // Inhalt geändert oder Freigabe zu alt: neu fragen
      if (b.status !== 'freigegeben') throw e
      await tg.sende(b); return b
    }
  }
  if (!b.startNoetig) return absenden(b)
  if (b.freigabe?.hash !== sp.planHash(b)) throw new Error('Der Inhalt hat sich seit der Freigabe geändert.')
  b.startErlaubt = true
  await vorbereiten(b); await tg.sende(b)
  return b
}

async function absenden(b) {
  if (b.art === 'frei') throw new Error('Freie Freigaben sendet Claude selbst, nicht der Browser.')
  if (b.status !== 'freigegeben' || !b.freigabe) throw new Error(`Keine Freigabe für ${b.id} (Status „${b.status}“). Ohne dein Ja wird nichts abgesendet.`)
  if (b.startNoetig) throw new Error('Freigegeben ist nur das Ausfüllen, nicht das Absenden.')
  if (b.freigabe.hash !== sp.planHash(b)) throw new Error('Der Inhalt hat sich seit der Freigabe geändert. Bitte neu zur Prüfung senden.')
  if (Date.now() - new Date(b.freigabe.zeit) > 72 * 3600e3) throw new Error('Die Freigabe ist älter als 72 Stunden. Bitte neu zur Prüfung senden.')
  const plan = new Map(b.felder.map((f) => [f.key, f]))
  const s = await br.starte({ url: b.url, sichtbar: o.sichtbar })
  const protokoll = []
  let erg
  try {
    let { page, login, scan } = await br.oeffne(s, b.url, protokoll)
    if (login) await br.anmelden(page, scan, protokoll)
    const abweichung = []
    const lauf = await br.gehDurch(page, {
      klicks: b.klicks, protokoll, ordnerBilder: path.join(sp.ordner(b.id), 'absenden'), dateien: 'immer',
      umgebung: { passwort: b.felder.some((f) => f.art === 'passwort') ? br.passwortFuer(page.url()) : null },
      // Nur Freigegebenes eintragen. Neue Pflichtfelder brechen ab.
      loese: (f) => {
        const p = plan.get(f.key)
        if (p) return { wert: p.wert, status: p.status, quelle: p.quelle, zustimmung: p.zustimmung, regel: p.regel }
        if (f.pflicht || f.wert) abweichung.push(f.label)
        return { wert: null, status: f.pflicht ? 'offen' : 'leer', grund: 'Neu seit der Freigabe' }
      },
    })
    const fehlt = b.felder.filter((f) => f.status === 'ok' && !lauf.felder.some((x) => x.key === f.key)).map((f) => f.label)
    const kaputt = lauf.felder.filter((f) => f.technisch || (f.status === 'offen' && f.pflicht)).map((f) => `${f.label}: ${f.grund}`)
    if (abweichung.length || fehlt.length || kaputt.length || lauf.unvollstaendig || lauf.knopf?.text !== b.absendeKnopf) {
      throw new br.Stopp('fehler', `Das Formular sieht anders aus als bei der Freigabe, deshalb nicht abgesendet. ${[...abweichung.map((x) => 'Neu: ' + x), ...fehlt.map((x) => 'Weg: ' + x), ...kaputt, ...lauf.probleme].slice(0, 6).join('; ')}`)
    }
    if (lauf.captcha) throw new br.Stopp('uebergabe', `${lauf.captcha}, das darf nur ein Mensch lösen.`)
    b.status = 'sende'; sp.sichere(b) // Schutz vor doppeltem Absenden, falls hier etwas abbricht
    erg = await br.sendeAb(page, lauf.knopf, path.join(sp.ordner(b.id), 'ergebnis.png'))
    await br.merkeSitzung(s.ctx, b.url)
    if (erg.status === 'abgesendet' && b.felder.some((f) => f.art === 'passwort')) sp.merkeZugang(br.host(page.url()), { aktiv: true })
  } catch (e) {
    erg = b.status === 'sende' ? { status: 'unklar', text: `Abbruch während des Absendens: ${e.message.split('\n')[0]}` } : { status: e.art === 'uebergabe' || e.art === 'konto' ? 'uebergabe' : 'fehler', text: e.message.split('\n')[0] }
  } finally { await s.browser.close() }
  b.freigabe = null
  b.ergebnis = erg.text
  if (erg.status === 'uebergabe') { b.uebergabe = erg.text; b.status = 'entwurf'; sp.sichere(b); if (tg.bereit()) await tg.sende(b); return b }
  b.status = erg.status === 'abgesendet' && b.konto ? 'konto_fertig' : erg.status
  if (erg.status === 'abgesendet') b.abgesendetAm = new Date().toISOString()
  sp.sichere(b)
  if (tg.bereit()) {
    const kopf = `<b>${tg.esc(b.firma || '')}</b>${b.stelle ? ' – ' + tg.esc(b.stelle) : ''}`
    await tg.text({
      abgesendet: [`🎉 Abgesendet: ${kopf}`, `<i>${tg.esc(erg.text)}</i>`],
      konto_fertig: [`🔑 Konto angelegt: ${kopf}`, 'Bitte schau ins E-Mail-Postfach, ob du es bestätigen musst. Danach mache ich mit der Bewerbung weiter.'],
      unklar: [`⚠️ Unklar, ob es geklappt hat: ${kopf}`, tg.esc(erg.text), 'Bitte prüfe dein E-Mail-Postfach. Ich sende nicht noch einmal, sonst gäbe es sie doppelt.'],
      fehler: [`❗ Nicht abgesendet: ${kopf}`, tg.esc(erg.text)],
    }[b.status])
    const bild = path.join(sp.ordner(b.id), 'ergebnis.png')
    if (fs.existsSync(bild)) await tg.datei(bild, 'Ergebnis')
  }
  return b
}

function zeige(b) {
  if (o.json) return sage(JSON.stringify(b, null, 2))
  sage(`\n${b.id}  ${b.firma || b.titel || ''}${b.stelle ? ' – ' + b.stelle : ''}  [${b.status}]${b.system ? '  ' + b.system : ''}`)
  if (b.url) sage(b.url)
  for (const f of b.felder || []) sage(zeile(f))
  if (b.absendeKnopf) sage(`Letzter Knopf: ${b.absendeKnopf}`)
  if (b.startNoetig) sage('Mehrstufig: Vor dem ersten „Weiter“ fragt Telegram um Erlaubnis.')
  if (b.konto) sage('Zuerst wird ein Konto angelegt.')
  if (b.uebergabe) sage(`Übergabe nötig: ${b.uebergabe}`)
  for (const p of b.probleme || []) sage(`Problem: ${p}`)
  for (const k of b.kommentare || []) sage(`Kommentar ${k.zeit}: ${k.text}`)
  if (b.felder) sage(`Bereit zum Absenden (nach Freigabe): ${b.bereit ? 'ja' : 'nein'}`)
}

const befehle = {
  async einrichten() {
    if (sp.imGitRepo(sp.HOME)) sage(`⚠️ ${sp.HOME} liegt in einem Git-Repo. Achte darauf, dass es privat ist.`)
    for (const d of ['', 'dokumente', 'bewerbungen', 'sitzungen']) fs.mkdirSync(sp.pfad(d), { recursive: true, mode: 0o700 })
    const p = sp.pfad('profil.json')
    if (!fs.existsSync(p)) { fs.copyFileSync(path.join(HIER, 'profil.beispiel.json'), p); fs.chmodSync(p, 0o600); sage(`Profil angelegt: ${p} (Platzhalter bitte ersetzen)`) } else sage(`Profil vorhanden: ${p}`)
    if (!tg.bereit()) return sage('Telegram: noch nicht verbunden. Weiter mit: node bewerben.mjs telegram')
    const ich = await tg.api('getMe')
    await tg.text('👋 Der Bewerbungs-Assistent ist verbunden. Hier kommen Bewerbungen zur Freigabe an.')
    sage(`Telegram: verbunden als @${ich.username}`)
  },
  // Fragt den Token im Terminal ab, ohne ihn anzuzeigen. Gehört ins eigene Terminal, nicht in einen Chat.
  async telegram() {
    const t = await geheim('Bot-Token von @BotFather einfügen und Enter drücken (wird nicht angezeigt): ')
    await tg.verbinde(t, (name, code) => sage(`Bot gefunden: @${name}\nÖffne https://t.me/${name}, tippe auf Start und schick ihm diesen Code: ${code}`))
    await tg.text('👋 Der Bewerbungs-Assistent ist verbunden. Hier kommen Bewerbungen zur Freigabe an.')
    sage('Verbunden. Der Token liegt nur auf diesem Rechner.')
  },
  // Direkter Versand über Gmail. App-Passwort: myaccount.google.com/apppasswords (braucht Bestätigung in zwei Schritten).
  async gmail() {
    const p = sp.profil().person || {}
    if (!p.email) throw new Error('Im Profil fehlt person.email.')
    if (process.env.BEWERBUNG_MAIL_URL) await post.pingSkript()
    else await post.verbinde(p.email, await geheim(`App-Passwort für ${p.email} einfügen und Enter drücken (wird nicht angezeigt): `))
    await post.sende({ an: p.email, betreff: '[TEST] Bewerbungs-Assistent', text: 'Der direkte Versand funktioniert. So sieht deine Signatur aus:' }, `${p.vorname || ''} ${p.nachname || ''}`.trim())
    sage(`Verbunden. Eine Testmail ist unterwegs an ${p.email}. `)
  },
  async pruefen() {
    const p = sp.profil(), leer = []
    const lauf = (x, w) => { for (const [k, v] of Object.entries(x)) { const n = [...w, k].join('.'); if (k.startsWith('_')) continue; if (v && typeof v === 'object') lauf(v, [...w, k]); else if (v === '' || v === null || /^(Max|Mustermann|max@example.com)$/.test(v)) leer.push(n) } }
    lauf(p, [])
    for (const [k, v] of Object.entries(p.dokumente || {})) if (v && !fs.existsSync(sp.dokument(v))) leer.push(`dokumente.${k} (Datei fehlt)`)
    sage(leer.length ? `Noch leer oder Platzhalter:\n- ${leer.join('\n- ')}` : 'Profil vollständig.')
  },
  async scannen() {
    const s = await br.starte({ url: ziel, sichtbar: o.sichtbar })
    try {
      const prot = []
      const { page, login, scan } = await br.oeffne(s, ziel, prot)
      sage(`${(await br.erkenneSystem(page)).name}${login ? ' (Anmeldung nötig)' : ''}${scan.captcha ? ' Captcha: ' + scan.captcha : ''}\n${prot.join('\n')}\n${page.url()}`)
      for (const f of scan.felder) sage(`${f.pflicht ? '*' : ' '} ${f.art}: ${f.label || f.name}${f.optionen ? '  [' + f.optionen.slice(0, 8).join(' | ') + ']' : ''}`)
      sage('Knöpfe:', scan.knoepfe.map((k) => k.text).join(' · '))
    } finally { await s.browser.close() }
  },
  async vorbereiten() {
    if (!ziel) throw new Error('Adresse der Stelle oder ID fehlt')
    let b
    if (/^[a-f0-9]{6}$/.test(ziel)) {
      b = sp.lade(ziel)
      if (['abgesendet', 'sende', 'unklar'].includes(b.status)) throw new Error(`Schon im Status „${b.status}“, wird nicht noch einmal vorbereitet.`)
    } else {
      const url = new URL(ziel).href
      const da = sp.alle().find((x) => x.url === url && x.status !== 'abgelehnt')
      if (da) throw new Error(`Für diese Stelle gibt es schon ${da.id} (${da.status}). Weiter mit: vorbereiten ${da.id}`)
      if (!/^[A-Z]{2}$/.test(o.land || '')) throw new Error('--land fehlt (Land der Stelle, z. B. DE oder CH). Davon hängen Fragen zur Arbeitserlaubnis ab.')
      b = { id: sp.neueId(), art: 'formular', url, erstellt: new Date().toISOString() }
    }
    for (const k of ['firma', 'stelle', 'land', 'quelle']) if (o[k]) b[k] = o[k]
    if (o.anschreiben) b.dokumente = { ...b.dokumente, anschreiben: path.resolve(o.anschreiben) }
    if (o.klick) b.klicks = o.klick.map((k) => { const m = /^(\d+):(.+)$/.exec(k); if (!m) throw new Error('--klick braucht die Form "Schritt:Knopftext"'); return { schritt: Number(m[1]), text: m[2] } })
    await vorbereiten(b)
    if (o.senden) await tg.sende(b)
    zeige(b)
  },
  async setze() {
    const b = sp.lade(ziel)
    if (['abgesendet', 'sende', 'unklar'].includes(b.status)) throw new Error(`Schon im Status „${b.status}“.`)
    const paare = o.datei ? Object.entries(sp.lies(path.resolve(o.datei[0]))) : [[rest[0], o.leer ? null : rest.slice(1).join(' ')]]
    for (const [key, wert] of paare) {
      const f = b.felder?.find((f) => f.key === key)
      if (!f) throw new Error(`Feld „${key}“ gibt es nicht. Schlüssel stehen in: zeigen ${b.id}`)
      if (f.captcha || f.art === 'passwort') throw new Error(`„${f.label}“ wird nicht gesetzt.`)
      b.eigene = { ...b.eigene, [key]: { wert, quelle: 'entwurf' } }
    }
    Object.assign(b, { status: 'entwurf', freigabe: null, gesendet: null }); sp.sichere(b)
    sage(`${paare.length} Antwort(en) gespeichert. Jetzt: vorbereiten ${b.id} --senden`)
  },
  async senden() { sage(await tg.sende(sp.lade(ziel))) },
  async freigabe() {
    if (!o.titel || !(o.text || o.datei)) throw new Error('--titel und --text (oder --datei) fehlen')
    const b = { id: sp.neueId(), art: 'frei', titel: o.titel, text: o.text || '', dateien: (o.datei || []).map((d) => path.resolve(d)), erstellt: new Date().toISOString() }
    await tg.sende(b); sage(b.id)
  },
  // Initiativbewerbung per E-Mail. Neu: mail <adresse> …, geänderte Fassung: mail <id> …
  async mail() {
    let b
    if (/^[a-f0-9]{6}$/.test(ziel || '')) {
      b = sp.lade(ziel)
      if (b.art !== 'mail' || ['abgesendet', 'sende', 'unklar'].includes(b.status)) throw new Error(`${b.id} ist keine offene E-Mail (${b.status}).`)
    } else {
      if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(ziel || '')) throw new Error('Genau eine gültige E-Mail-Adresse angeben.')
      if (o.antwort) {
        if (sp.postfach().gesehen[o.antwort]) throw new Error(`Die Nachricht ${o.antwort} ist schon bearbeitet.`)
        if (/^(no-?reply|do-?not-?reply|mailer-daemon|postmaster)/i.test(ziel)) throw new Error('An diese Adresse kann man nicht antworten. Bitte „melde“ nutzen.')
        if (!o.original) throw new Error('--original (Datei mit dem Text der erhaltenen Mail) fehlt.')
      }
      const da = !o.antwort && sp.alle().find((x) => x.art === 'mail' && x.an.toLowerCase() === ziel.toLowerCase() && x.status !== 'abgelehnt')
      if (da) throw new Error(`An ${ziel} gibt es schon ${da.id} (${da.status}).`)
      b = { id: sp.neueId(), art: 'mail', an: ziel, erstellt: new Date().toISOString(), dateien: o.antwort ? [] : [sp.profil().dokumente?.lebenslauf].filter(Boolean) }
      if (o.antwort) b.antwort = { id: o.antwort, datum: o.datum || '', text: fs.readFileSync(o.original, 'utf8').trim().slice(0, 8000) }
    }
    if (o.firma) b.firma = o.firma
    if (o.hinweis) b.hinweis = o.hinweis
    if (o.betreff) b.betreff = b.antwort && !/^(re|aw):/i.test(o.betreff) ? `Re: ${o.betreff}` : o.betreff
    if (o.textdatei || o.text) b.text = (o.textdatei ? fs.readFileSync(o.textdatei, 'utf8') : o.text).trim()
    if (o.datei) b.dateien = o.datei.map((d) => path.resolve(d))
    if (!b.firma || !b.betreff || !b.text) throw new Error('--firma, --betreff und --text (oder --textdatei) fehlen')
    if (/[\r\n]/.test(b.betreff)) throw new Error('Der Betreff darf nur eine Zeile haben.')
    if (/\[[^\]\n]{2,40}\]|\{\{|\bXXX?\b/.test(b.text)) throw new Error('Im Text steht noch ein Platzhalter.')
    for (const d of b.dateien) if (!fs.existsSync(sp.dokument(d))) throw new Error(`Datei fehlt: ${d}`)
    const stand = await tg.sende(b)
    if (b.antwort) sp.merkeNachricht(b.antwort.id, { art: 'antwort', bewerbung: b.id })
    sage(b.id, stand)
  },
  // Was die tägliche Postfach-Prüfung wissen muss. Mit --fertig den Zeitpunkt merken.
  async postfach() {
    const p = sp.postfach()
    if (o.fertig) { sp.schreib(sp.pfad('postfach.json'), { ...p, geprueft: new Date().toISOString() }); return sage('Postfach-Prüfung gemerkt.') }
    sage(JSON.stringify({ geprueft: p.geprueft, gesehen: Object.keys(p.gesehen), bewerbungen: sp.alle().filter((b) => b.status !== 'abgelehnt').map((b) => ({ id: b.id, firma: b.firma, stelle: b.stelle, an: b.an, url: b.url, status: b.status, am: b.abgesendetAm })) }, null, 2))
  },
  // Nachricht ohne Antwortmöglichkeit nur melden (Eingangsbestätigung, Portal, noreply). Je Nachricht einmal.
  async melde() {
    if (!ziel || !o.firma || !(o.text || o.textdatei)) throw new Error('Aufruf: melde <nachricht-id> --firma … --text …')
    if (sp.postfach().gesehen[ziel]) throw new Error(`Die Nachricht ${ziel} ist schon bearbeitet.`)
    await tg.text(['📬 <b>Post von einer Firma</b>', `<b>${tg.esc(o.firma)}</b>`, '', ...(o.textdatei ? fs.readFileSync(o.textdatei, 'utf8') : o.text).trim().slice(0, 3000).split('\n').map(tg.esc)])
    sp.merkeNachricht(ziel, { art: 'meldung' })
    sage('gemeldet')
  },
  // Gibt eine freigegebene E-Mail genau einmal zum Versand heraus.
  async mailholen() {
    const b = sp.lade(ziel)
    pruefeMailFreigabe(b)
    if (post.bereit()) throw new Error('Gmail ist direkt verbunden: „warten“ oder „absenden“ sendet selbst.')
    if (sp.signatur()?.bilder.length) throw new Error('Die Signatur enthält Bilder. Die gehen nur über den direkten Versand: zuerst „node bewerben.mjs gmail“.')
    b.status = 'sende'; sp.sichere(b)
    const anhang = (p) => ({ filename: path.basename(p), mimeType: { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(p).toLowerCase()] || 'application/octet-stream', content: `sha256:${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}:${p}` })
    const mail = { to: [b.an], subject: b.betreff, body: b.text, attachments: b.dateien.map((d) => anhang(sp.dokument(d))) }
    const s = sp.signatur()
    if (s) mail.htmlBody = `<div>${tg.esc(b.text).replace(/\r?\n/g, '<br>')}</div><br>${s.html}`
    else mail.includeSignature = true
    sage(JSON.stringify(mail, null, 2))
  },
  // Wartet auf Antworten. „Ja“ und beantwortete Fragen erledigt das Programm selbst, nur Kommentare gehen zurück an Claude.
  async warten() {
    const ende = Date.now() + Number(o.minuten || 110) * 60e3
    const offen = () => sp.alle().filter((b) => ['wartet', 'fragen', 'uebergabe', 'freigegeben', 'beantwortet'].includes(b.status))
    for (const b of sp.alle()) { // Reste aus einem abgebrochenen Lauf
      if (b.status === 'freigegeben' && !vonHand(b)) await nachJa(b)
      else if (b.status === 'beantwortet') { await vorbereiten(b); await tg.sende(b) }
      else if (b.status === 'sende' && Date.now() - new Date(b.geaendert) > 5 * 60e3) {
        Object.assign(b, { status: 'unklar', ergebnis: 'Abbruch während des Absendens' }); sp.sichere(b)
        await tg.text(`⚠️ Bei <b>${tg.esc(b.firma || '')}</b> gab es beim Absenden einen Abbruch. Bitte prüfe dein E-Mail-Postfach, ich sende nicht noch einmal.`)
      }
    }
    let stopp = false
    while (Date.now() < ende) {
      if (!offen().length) return sage(JSON.stringify({ ereignis: 'nichts_offen' }))
      await tg.erinnere()
      for (const e of await tg.hole(Math.max(1, Math.min(50, Math.round((ende - Date.now()) / 1000))))) {
        sage(JSON.stringify(e))
        const b = sp.lade(e.id)
        if (e.ereignis === 'freigegeben' && !vonHand(b)) sage(JSON.stringify({ ereignis: (await nachJa(b)).status, id: b.id, text: b.ergebnis }))
        else if (e.ereignis === 'beantwortet' || e.ereignis === 'veraltet') { if (!['frei', 'mail'].includes(b.art)) await vorbereiten(b); await tg.sende(b) }
        // Hier muss Claude weitermachen.
        if (['kommentar', 'konto_fertig', 'fehler', 'unklar'].includes(sp.lade(e.id).status) || vonHand(b)) stopp = true
      }
      if (stopp) return
    }
    sage(JSON.stringify({ ereignis: 'zeit_um', offen: offen().map((b) => b.id) }))
  },
  async absenden() { const x = sp.lade(ziel); if (vonHand(x)) throw new Error('Das ist kein Formular. E-Mails: mailholen.'); const b = x.art === 'mail' ? await sendeMail(x) : await absenden(x); sage(b.status, b.ergebnis || '') },
  // Für Captchas am eigenen Rechner: sichtbarer Browser, alles ausgefüllt, der letzte Klick gehört dir.
  async uebergeben() {
    const b = sp.lade(ziel)
    if (['abgesendet', 'sende', 'unklar'].includes(b.status)) throw new Error(`Schon im Status „${b.status}“.`)
    const s = await br.starte({ url: b.url, sichtbar: true })
    const prot = []
    let { page, login, scan } = await br.oeffne(s, b.url, prot)
    if (login) await br.anmelden(page, scan, prot)
    const ctx = umfeld(b)
    await br.gehDurch(page, { loese: (f, x) => loeseFeld(f, { ...ctx, ...x }), klicks: b.klicks, dateien: 'immer', protokoll: prot, ordnerBilder: sp.ordner(b.id), umgebung: { passwort: br.passwortFuer(page.url(), ctx.profil.person?.email) } })
    sage('Alles ausgefüllt. Bitte prüfen, Captcha lösen, selbst absenden und danach das Fenster schließen.')
    await new Promise((r) => { s.browser.once('disconnected', r); page.once('close', r) })
    await br.merkeSitzung(s.ctx, b.url).catch(() => {})
    await s.browser.close().catch(() => {})
    sage(`Wenn du abgesendet hast: node bewerben.mjs erledigt ${b.id}`)
  },
  // Am eigenen Rechner einmal von Hand anmelden; die Sitzung wird gemerkt.
  async login() {
    const s = await br.starte({ url: ziel, sichtbar: true })
    await s.page.goto(ziel)
    sage('Bitte im Fenster anmelden und danach hier Enter drücken.')
    await new Promise((r) => process.stdin.once('data', r))
    await br.merkeSitzung(s.ctx, ziel); await s.browser.close(); process.stdin.pause()
  },
  async erledigt() {
    const b = sp.lade(ziel)
    if (b.art === 'mail') {
      if (b.status !== 'sende') throw new Error(`E-Mail ist nicht im Versand (${b.status}).`)
      Object.assign(b, { status: 'abgesendet', abgesendetAm: new Date().toISOString() }); sp.sichere(b)
      await tg.text(`🎉 E-Mail an <b>${tg.esc(b.firma)}</b> gesendet (${tg.esc(b.an)}).`)
      return sage('Notiert.')
    }
    Object.assign(b, { status: 'abgesendet', selbst: true, abgesendetAm: new Date().toISOString() }); sp.sichere(b); sage('Notiert.')
  },
  async zeigen() { zeige(sp.lade(ziel)) },
  async liste() { for (const b of sp.alle()) sage(`${b.id}  ${b.status.padEnd(12)} ${b.firma || b.titel || ''}${b.stelle ? ' – ' + b.stelle : ''}  ${b.url || b.an || ''}`) },
}

if (!befehle[befehl]) { sage(`Befehle: ${Object.keys(befehle).join(', ')}\nSiehe README.md`); process.exit(befehl ? 1 : 0) }
try { await befehle[befehl]() } catch (e) { console.error(`Fehler: ${e.message}`); process.exitCode = 1 }
