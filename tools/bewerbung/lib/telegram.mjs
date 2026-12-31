// Telegram: Übersicht schicken, Knöpfe auswerten, Rückfragen stellen.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import * as sp from './speicher.mjs'
import { merkbar, norm, passendeOption } from './zuordnung.mjs'

// Zugang: Umgebungsvariablen oder die Datei, die „bewerben.mjs telegram“ anlegt (nur lokal, nie im Repo).
const DATEI = () => sp.pfad('telegram-zugang.json')
let vorlaeufig = null
const zugang = () => vorlaeufig || sp.lies(DATEI(), {})
const token = () => vorlaeufig?.token || process.env.BEWERBUNG_BOT_TOKEN || zugang().token || process.env.TELEGRAM_BOT_TOKEN
const chat = () => vorlaeufig?.chat || process.env.BEWERBUNG_CHAT_ID || zugang().chat || process.env.TELEGRAM_CHAT_ID
export const bereit = () => !!(token() && chat())
const BASIS = process.env.TELEGRAM_API || 'https://api.telegram.org'

export async function api(methode, daten = {}, timeoutMs = 30000) {
  if (!bereit()) throw new Error('Telegram ist nicht eingerichtet: zuerst „node bewerben.mjs telegram“ ausführen.')
  const formular = daten instanceof FormData
  let r
  for (let versuch = 0; ; versuch++) {
    try {
      const a = await fetch(`${BASIS}/bot${token()}/${methode}`, { method: 'POST', body: formular ? daten : JSON.stringify(daten), headers: formular ? {} : { 'content-type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
      r = await a.json()
    } catch (e) {
      // Nie die URL ausgeben, darin steht der Token. Senden nur wiederholen, wenn sicher nichts ankam.
      if (methode === 'getUpdates' && versuch < 5) { await new Promise((x) => setTimeout(x, 2000 * (versuch + 1))); continue }
      throw new Error(`Telegram ${methode} nicht erreichbar (${e.cause?.code || e.name})`)
    }
    if (r.ok) return r.result
    if (r.error_code === 429 && versuch < 5) { await new Promise((x) => setTimeout(x, (r.parameters?.retry_after || 3) * 1000)); continue }
    throw new Error(`Telegram ${methode}: ${r.description}`)
  }
}

/** Verbindet den Bot: Wer den angezeigten Code an den Bot schickt, wird als Besitzer eingetragen. */
export async function verbinde(neuerToken, zeige, minuten = 5) {
  if (!/^\d+:[\w-]{30,}$/.test(neuerToken)) throw new Error('Das sieht nicht wie ein Bot-Token aus (Form: 123456789:ABC…).')
  vorlaeufig = { token: neuerToken, chat: '0' }
  try {
    const { username } = await api('getMe')
    const code = String(crypto.randomInt(100000, 1000000))
    zeige(username, code)
    let offset = 0
    for (const ende = Date.now() + minuten * 60e3; Date.now() < ende;) {
      for (const u of await api('getUpdates', { offset, timeout: 20, allowed_updates: ['message', 'callback_query'] }, 35000)) {
        offset = u.update_id + 1
        const m = u.message
        if (m?.chat?.type !== 'private' || m.text?.trim() !== code) continue
        sp.schreib(DATEI(), { token: neuerToken, chat: String(m.from.id) })
        sp.schreib(sp.pfad('telegram.json'), { offset })
        return username
      }
    }
    throw new Error('Kein Code angekommen. Bitte noch einmal starten.')
  } finally { vorlaeufig = null }
}

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const kurz = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** Teilt an Zeilengrenzen, Telegram erlaubt 4096 Zeichen. */
export function teile(zeilen, max = 3800) {
  const t = ['']
  for (const z of zeilen.flatMap((z) => (z.length <= max ? [z] : stuecke(z, max)))) {
    if (t.at(-1).length + z.length + 1 > max) t.push('')
    t[t.length - 1] += (t.at(-1) ? '\n' : '') + z
  }
  return t.filter(Boolean)
}
// Überlange Zeilen: Markierungen entfernen und nicht mitten in &amp; trennen.
const stuecke = (z, max) => (z.replace(/<\/?[bi]>/g, '').match(new RegExp(`[\\s\\S]{1,${max - 10}}(?![^&\\s]{0,5};)`, 'g')) || [])

export async function text(zeilen, knoepfe) {
  const teileListe = teile([].concat(zeilen))
  let m
  for (let i = 0; i < teileListe.length; i++) {
    const letzte = i === teileListe.length - 1
    m = await api('sendMessage', { chat_id: chat(), text: teileListe[i], parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(letzte && knoepfe ? { reply_markup: knoepfe } : {}) })
  }
  return m
}
export async function datei(p, titel) {
  const f = new FormData()
  f.append('chat_id', String(chat())); f.append('caption', kurz(titel || '', 1000))
  f.append('document', new Blob([fs.readFileSync(p)]), path.basename(p))
  return api('sendDocument', f, 90000)
}

const QUELLE = { entwurf: '✍️', bibliothek: '♻️', vorbelegt: '🔹' }
const zeigeWert = (f) => (f.art === 'haken' ? (f.wert ? 'Ja (Haken)' : 'Nein (kein Haken)') : f.art === 'passwort' ? '••••••' : f.art === 'datei' ? [].concat(f.wert).map((x) => path.basename(x)).join(', ') : [].concat(f.wert).join(', '))
const sauberesLabel = (f) => kurz(f.label.replace(/[*✱:]+\s*$/g, '').trim() || f.name || 'Feld ohne Namen', 220)

export function uebersicht(b) {
  const auszug = b.antwort?.text.length > 1200 ? b.antwort.text.slice(0, 1200) + ' …' : b.antwort?.text
  if (b.art === 'mail') return [b.antwort ? '📬 <b>Antwort von einer Firma</b>' : '✉️ <b>E-Mail prüfen</b>', `<b>${esc(b.firma)}</b>`, '',
    ...(b.hinweis ? [`❗ ${esc(b.hinweis)}`, ''] : []), ...(b.antwort ? ['<b>Sie schreiben:</b>', ...auszug.split('\n').map(esc), '', '✍️ <b>Mein Entwurf</b>'] : []), `An: <b>${esc(b.an)}</b>`, `Betreff: <b>${esc(b.betreff)}</b>`, '', ...b.text.split('\n').map(esc), '<i>+ deine Signatur</i>', '', `📎 ${b.dateien.map((d) => esc(path.basename(d))).join(', ') || 'kein Anhang'}`]
  if (b.art === 'frei') return [`📋 <b>${esc(b.titel)}</b>`, '', ...b.text.split('\n').map(esc), ...(b.dateien?.length ? ['', `📎 ${b.dateien.map((d) => esc(path.basename(d))).join(', ')}`] : [])]
  const z = [`${b.konto ? '🔑 <b>Konto anlegen?</b>' : '📋 <b>Bewerbung prüfen</b>'}`, `<b>${esc(b.firma || 'Firma unbekannt')}</b>${b.stelle ? ' – ' + esc(b.stelle) : ''}`, esc(b.url), `<i>${esc(b.system)}, ${b.schritte} Schritt${b.schritte === 1 ? '' : 'e'}</i>`]
  if (b.konto) z.push('', 'Dieses Portal verlangt zuerst ein Bewerberkonto. Die Bewerbung selbst zeige ich dir danach.')
  if (b.startNoetig) z.push('', '➡️ <b>Darf ich anfangen?</b> Das Formular hat mehrere Schritte. Beim Weiterklicken gehen diese Angaben schon als Entwurf an das Unternehmen. Vor dem Absenden frage ich dich noch einmal.')
  const gut = b.felder.filter((f) => f.status === 'ok')
  const zust = gut.filter((f) => f.zustimmung), dok = gut.filter((f) => f.art === 'datei')
  const rest = gut.filter((f) => !f.zustimmung && f.art !== 'datei')
  let schritt = 0
  for (const f of rest) {
    if (b.schritte > 1 && f.schritt !== schritt) { schritt = f.schritt; z.push('', `<b>Schritt ${schritt}</b>`) } else if (!schritt) { schritt = f.schritt; z.push('') }
    z.push(`${QUELLE[f.quelle] ? QUELLE[f.quelle] + ' ' : '• '}${esc(sauberesLabel(f))}: <b>${esc(zeigeWert(f))}</b>`)
  }
  if (dok.length) z.push('', '📎 <b>Dokumente</b>', ...dok.map((f) => `• ${esc(sauberesLabel(f))}: <b>${esc(zeigeWert(f))}</b>${f.grund ? ` <i>(${esc(f.grund)})</i>` : ''}`))
  if (zust.length) z.push('', '☑️ <b>Dem stimmst du zu</b>', ...zust.map((f) => `• ${esc(kurz(f.label, 500))}${f.art === 'haken' ? '' : ` → <b>${esc(zeigeWert(f))}</b>`}`))
  const offen = b.felder.filter((f) => f.status === 'offen')
  if (offen.length) z.push('', '❗ <b>Noch offen</b>', ...offen.map((f) => `• ${esc(sauberesLabel(f))} <i>(${esc(f.grund)})</i>`))
  const leer = b.felder.filter((f) => f.status === 'leer')
  if (leer.length) z.push('', `<i>Leer gelassen (freiwillig): ${esc(kurz(leer.map((f) => kurz(sauberesLabel(f), 60)).join(', '), 700))}</i>`)
  if (b.probleme?.length) z.push('', '⚠️ ' + b.probleme.map(esc).join('\n⚠️ '))
  if (rest.some((f) => QUELLE[f.quelle])) z.push('', '<i>✍️ Entwurf/Antwort für diese Stelle, ♻️ frühere Antwort, 🔹 vom Formular vorbelegt</i>')
  return z
}

const knopf = (b, hash, text, aktion) => ({ text, callback_data: `${b.id}:${hash}:${aktion}` })
export function tastatur(b, hash) {
  const zweite = [knopf(b, hash, '💬 Kommentar', 'kom'), knopf(b, hash, '⏰ Später', 'spa')]
  if (b.uebergabe) return { inline_keyboard: [[{ text: '🔗 Stelle öffnen', url: b.url }], [knopf(b, hash, '✅ Selbst abgesendet', 'fer'), knopf(b, hash, '❌ Nein', 'nei')], zweite] }
  const ja = b.art === 'frei' ? '✅ Ja' : b.art === 'mail' ? '✅ Ja, senden' : b.startNoetig ? '✅ Ja, weiter ausfüllen' : b.konto ? '✅ Ja, Konto anlegen' : '✅ Ja, absenden'
  return { inline_keyboard: [[...(b.bereit === false ? [] : [knopf(b, hash, ja, 'ja')]), knopf(b, hash, '❌ Nein', 'nei')], zweite] }
}

const kennung = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 10)
export const offeneFragen = (b) => (b.felder || []).filter((f) => f.status === 'offen' && f.pflicht && !f.technisch && !f.captcha)

export async function frage(b, f) {
  const n = offeneFragen(b).length
  const kopf = [`❓ <b>${esc(b.firma || 'Bewerbung')}</b>${n > 1 ? ` (noch ${n} Fragen)` : ''}`, '', esc(kurz(f.label, 1500))]
  const wahl = (f.optionen || []).filter((o) => !/^(-+|bitte w[äa]hlen.*|please select.*|select.*)$/i.test(o))
  let m
  if (f.art === 'haken' || (f.art === 'auswahl' && wahl.length && wahl.length <= 24)) {
    const opts = f.art === 'haken' ? ['Ja', 'Nein'] : wahl
    const k = opts.map((o) => ({ text: kurz(o, 60), callback_data: `${b.id}:${kennung(f.key)}:f${f.art === 'haken' ? (o === 'Ja' ? 1 : 0) : f.optionen.indexOf(o)}` }))
    const breit = opts.some((o) => o.length > 18)
    m = await text([...kopf, ...opts.filter((o) => o.length > 60).map((o) => `• ${esc(o)}`)], { inline_keyboard: breit ? k.map((x) => [x]) : k.reduce((r, x, i) => (i % 2 ? r.at(-1).push(x) : r.push([x]), r), []) })
  } else {
    m = await text([...kopf, ...(wahl.length ? ['', '<i>Möglich: ' + esc(kurz(wahl.join(' | '), 1500)) + '</i>'] : []), '', f.art === 'datei' ? '<i>Dafür fehlt ein Dokument im Profil. Schreib mir, was ich nehmen soll.</i>' : `<i>Antworte auf diese Nachricht.${f.maxLaenge ? ` Höchstens ${f.maxLaenge} Zeichen.` : ''}</i>`], { force_reply: true, input_field_placeholder: 'Deine Antwort' })
  }
  b.wartetAuf = { art: 'frage', key: f.key, nachricht: m.message_id, seit: m.date }
  sp.sichere(b)
}

/** Schickt die Bewerbung zur Freigabe. Erst offene Fragen, danach Übersicht, Bilder und Knöpfe. */
export async function sende(b) {
  if (['abgesendet', 'sende', 'unklar'].includes(b.status)) throw new Error(`Bewerbung ${b.id} ist schon im Status „${b.status}“.`)
  const f = offeneFragen(b)[0]
  if (f && !b.uebergabe) { b.status = 'fragen'; await frage(b, f); return 'fragen' }
  const hash = sp.planHash(b)
  if (b.uebergabe) {
    await text([...uebersicht(b), '', `✋ <b>Den letzten Schritt musst du selbst machen:</b> ${esc(b.uebergabe)}`, 'Die Angaben oben kannst du übernehmen.'])
  } else await text(uebersicht(b))
  for (const p of b.bilder || []) if (fs.existsSync(p)) await datei(p, path.basename(p, '.png').replace('-', ' '))
  for (const d of b.dateien || []) await datei(sp.dokument(d), path.basename(d))
  const m = await text(b.uebergabe ? 'Sag mir Bescheid, wenn du fertig bist.' : b.bereit === false ? 'So kann ich noch nicht absenden. Was soll ich ändern?' : 'Ist das ok?', tastatur(b, hash))
  Object.assign(b, { status: b.uebergabe ? 'uebergabe' : 'wartet', freigabe: null, gesendet: { hash, nachricht: m.message_id, zeit: new Date().toISOString() }, wartetAuf: null })
  sp.sichere(b)
  return b.status
}

const fertigeTastatur = (m) => api('editMessageReplyMarkup', { chat_id: chat(), message_id: m, reply_markup: { inline_keyboard: [] } }).catch(() => {})

async function uebernimmAntwort(b, f, wert) {
  b.eigene = { ...b.eigene, [f.key]: { wert, quelle: 'entwurf' } }
  Object.assign(f, { wert, status: 'ok', quelle: 'entwurf', grund: undefined })
  if (merkbar(f, b.firma)) { const bib = sp.bibliothek(); bib[norm(f.label)] = { wert, zeit: new Date().toISOString().slice(0, 10) }; sp.schreib(sp.pfad('antworten.json'), bib) }
  b.wartetAuf = null
  const n = offeneFragen(b)[0]
  if (n) { await frage(b, n); return null }
  b.status = 'beantwortet'; sp.sichere(b)
  return { ereignis: 'beantwortet', id: b.id }
}

/** Verarbeitet ein Telegram-Update. Rückgabe: Ereignis oder null. */
export async function verarbeite(u) {
  const von = u.callback_query?.from?.id ?? u.message?.from?.id
  const wo = u.callback_query?.message?.chat?.id ?? u.message?.chat?.id
  // Nur der eigene Chat und nur die eigene Person zählen.
  if (String(von) !== String(chat()) || String(wo) !== String(chat())) return null

  if (u.callback_query) {
    const q = u.callback_query
    const antwort = (t, alarm = false) => api('answerCallbackQuery', { callback_query_id: q.id, text: t, show_alert: alarm }).catch(() => {})
    const [, id, hash, aktion] = /^([a-f0-9]{6}):([a-f0-9]{10}):(ja|nei|kom|spa|fer|f\d+)$/.exec(q.data || '') || []
    let b
    try { b = sp.lade(id) } catch { await antwort('Diese Bewerbung gibt es nicht mehr.', true); return null }
    if (/^f\d/.test(aktion)) {
      const f = offeneFragen(b).find((f) => kennung(f.key) === hash)
      if (!f || b.status !== 'fragen') { await antwort('Schon beantwortet.'); return null }
      const wert = f.art === 'haken' ? aktion === 'f1' : f.optionen?.[Number(aktion.slice(1))]
      if (wert === undefined) { await antwort('Option unbekannt.', true); return null }
      await antwort('Notiert'); await fertigeTastatur(q.message.message_id)
      return uebernimmAntwort(b, f, wert)
    }
    if (hash !== b.gesendet?.hash || !['wartet', 'uebergabe', 'spaeter'].includes(b.status)) {
      await antwort('Das ist eine ältere Fassung oder schon erledigt. Bitte die neueste Nachricht nehmen.', true); return null
    }
    if (aktion === 'spa') {
      await antwort('Ok, ich erinnere dich in 3 Stunden.')
      b.erinnern = new Date(Date.now() + 3 * 3600e3).toISOString(); sp.sichere(b); return null
    }
    if (aktion === 'kom') {
      await antwort('')
      const m = await text('💬 Was soll ich ändern? Antworte auf diese Nachricht.', { force_reply: true, input_field_placeholder: 'Dein Kommentar' })
      b.wartetAuf = { art: 'kommentar', nachricht: m.message_id, seit: m.date }; sp.sichere(b); return null
    }
    if (aktion === 'ja' && (b.bereit === false || b.uebergabe || sp.planHash(b) !== hash)) { await antwort('Inzwischen hat sich etwas geändert. Ich schicke dir eine neue Fassung.', true); return { ereignis: 'veraltet', id } }
    await fertigeTastatur(q.message.message_id)
    b.erinnern = null
    if (aktion === 'ja') { b.status = 'freigegeben'; b.freigabe = { hash, zeit: new Date().toISOString() }; await antwort('Freigegeben') }
    if (aktion === 'nei') { b.status = 'abgelehnt'; await antwort('Verworfen'); }
    if (aktion === 'fer') { b.status = 'abgesendet'; b.selbst = true; b.abgesendetAm = new Date().toISOString(); await antwort('Super, notiert') }
    sp.sichere(b)
    return { ereignis: b.status, id }
  }

  const t = u.message?.text?.trim()
  if (!t || t.startsWith('/')) return null
  const auf = u.message.reply_to_message?.message_id
  const offene = sp.alle().filter((b) => ['wartet', 'fragen', 'uebergabe'].includes(b.status))
  // Ohne direkte Antwort zählt nur, was nach der Frage kam. Alte, nie abgeholte Nachrichten sind keine Antwort.
  const warten = offene.filter((b) => b.wartetAuf && !(u.message.date < b.wartetAuf.seit))
  const b = auf ? offene.find((b) => b.wartetAuf?.nachricht === auf || b.gesendet?.nachricht === auf) : warten.length === 1 ? warten[0] : null
  if (!b) {
    if (offene.length) await text('Zu welcher Bewerbung gehört das? Bitte direkt auf die passende Nachricht antworten.')
    return null
  }
  if (b.wartetAuf?.art === 'frage' && b.status === 'fragen') {
    const f = b.felder.find((x) => x.key === b.wartetAuf.key)
    if (f.art === 'datei') { (b.kommentare ||= []).push({ zeit: new Date().toISOString(), text: `Zu „${f.label}“: ${t}` }); b.status = 'kommentar'; b.wartetAuf = null; sp.sichere(b); return { ereignis: 'kommentar', id: b.id, text: t } }
    if (f.maxLaenge && t.length > f.maxLaenge) { await text(`Das sind ${t.length} Zeichen, erlaubt sind ${f.maxLaenge}.`); await frage(b, f); return null }
    let wert = t
    if (f.art === 'haken') wert = /^(ja|yes)$/i.test(t) ? true : /^(nein|no)$/i.test(t) ? false : null
    else if (f.optionen?.length) wert = passendeOption(f.optionen, [t])
    if (wert === null) { await text('Das passt zu keiner der Möglichkeiten. Bitte wähle eine davon.'); await frage(b, f); return null }
    return uebernimmAntwort(b, f, f.art === 'mehrfach' ? [wert] : wert)
  }
  ;(b.kommentare ||= []).push({ zeit: new Date().toISOString(), text: t })
  Object.assign(b, { status: 'kommentar', wartetAuf: null, freigabe: null, erinnern: null }); sp.sichere(b)
  await text('👍 Notiert. Du bekommst eine neue Fassung zum Prüfen.')
  return { ereignis: 'kommentar', id: b.id, text: t }
}

/** Holt neue Updates ab und merkt sich die Position, damit nichts doppelt verarbeitet wird. */
export async function hole(sekunden = 50) {
  const p = sp.pfad('telegram.json')
  const stand = sp.lies(p, { offset: 0 })
  const liste = await api('getUpdates', { offset: stand.offset, timeout: sekunden, allowed_updates: ['message', 'callback_query'] }, (sekunden + 15) * 1000)
  const ereignisse = []
  for (const u of liste) {
    sp.schreib(p, { offset: u.update_id + 1 })
    const e = await verarbeite(u)
    if (e) ereignisse.push(e)
  }
  return ereignisse
}
export async function erinnere() {
  for (const b of sp.alle()) if (b.erinnern && b.erinnern < new Date().toISOString() && ['wartet', 'uebergabe'].includes(b.status)) {
    const m = await text(`⏰ Erinnerung: <b>${esc(b.firma || b.titel)}</b>${b.stelle ? ' – ' + esc(b.stelle) : ''} wartet auf dich. Ist das ok?`, tastatur(b, b.gesendet.hash))
    b.erinnern = null; b.gesendet.nachricht = m.message_id; sp.sichere(b)
  }
}
