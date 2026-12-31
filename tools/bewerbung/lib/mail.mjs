// Versand direkt über Gmail (SMTP) mit App-Passwort. Nur so bleibt das Foto der Signatur an seinem Platz:
// Bilder werden als „related“ verpackt, nicht als Anhang.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as sp from './speicher.mjs'

const DATEI = () => sp.pfad('gmail-zugang.json')
// In der Cloud ist SMTP gesperrt. Dort sendet google-skript.gs im Google-Konto des Nutzers (Adresse nur als Umgebungsvariable).
const skript = () => (process.env.BEWERBUNG_MAIL_URL ? { url: process.env.BEWERBUNG_MAIL_URL, schluessel: sp.lies(sp.pfad('mail-schluessel.json'))?.schluessel } : null)
export const bereit = () => !!(skript() || sp.lies(DATEI()))
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function verbindung({ user, pass }) {
  const { default: nodemailer } = await import('nodemailer')
  const zeiten = { connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 }
  const test = process.env.BEWERBUNG_SMTP_PORT // nur für die Prüfungen: lokaler Server
  return nodemailer.createTransport(test ? { host: '127.0.0.1', port: Number(test), secure: false, ignoreTLS: true, auth: { user, pass }, ...zeiten } : { host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, ...zeiten })
}

export function nachricht({ an, betreff, text, dateien = [], antwort }, zugang, name) {
  const s = sp.signatur()
  let html = s?.html || ''
  const bilder = (s?.bilder || []).map((b, i) => {
    const cid = `bild${i}`
    html = html.replaceAll(`src="${b.name}"`, `src="cid:${cid}"`)
    return { filename: b.name, path: b.pfad, cid, contentDisposition: 'inline' }
  })
  const kopf = antwort && `${antwort.datum ? `Am ${antwort.datum} schrieb` : 'Es schrieb'} ${an}:`
  const zitat = antwort ? `\n\n${kopf}\n${antwort.text.split(/\r?\n/).map((z) => `> ${z}`).join('\n')}` : ''
  const zitatHtml = antwort ? `<br><div>${esc(kopf)}</div><blockquote style="margin:0 0 0 8px;padding-left:8px;border-left:1px solid #999999">${esc(antwort.text).replace(/\r?\n/g, '<br>')}</blockquote>` : ''
  return {
    from: { name: name || '', address: zugang.user }, to: an, subject: betreff,
    text: (s?.text ? `${text}\n\n${s.text}` : text) + zitat,
    ...(s ? { html: `<div>${esc(text).replace(/\r?\n/g, '<br>')}</div><br>${html}${zitatHtml}` } : {}),
    attachments: [...bilder, ...dateien.map((d) => ({ filename: path.basename(d), path: sp.dokument(d) }))],
  }
}

async function anSkript(daten) {
  const s = skript()
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(s.url) && !/^http:\/\/127\.0\.0\.1:/.test(s.url)) throw Object.assign(new Error('BEWERBUNG_MAIL_URL muss mit https://script.google.com/macros/s/ beginnen und mit /exec enden.'), { nichtGesendet: true })
  const r = await fetch(s.url, { method: 'POST', body: JSON.stringify({ ...daten, schluessel: s.schluessel }), signal: AbortSignal.timeout(90000) })
  const roh = await r.text()
  let a
  try { a = JSON.parse(roh) } catch { throw new Error(`Google-Skript antwortet unerwartet (${r.status}).`) }
  if (!a.ok) throw Object.assign(new Error(a.fehler || 'Skript meldet einen Fehler'), { nichtGesendet: true })
  return a
}
export const pingSkript = () => { if (!skript()) throw new Error('BEWERBUNG_MAIL_URL fehlt.'); return anSkript({ ping: true }) }

export async function sende(m, name) {
  if (skript()) {
    const n = nachricht(m, { user: '' }, name)
    const datei = (a) => ({ name: a.filename, cid: a.cid, typ: { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg' }[path.extname(a.path).toLowerCase()] || 'application/octet-stream', daten: fs.readFileSync(a.path).toString('base64') })
    return anSkript({ id: m.id || crypto.randomUUID(), an: n.to, betreff: n.subject, text: n.text, html: n.html, name, bilder: n.attachments.filter((a) => a.cid).map(datei), anhaenge: n.attachments.filter((a) => !a.cid).map(datei) })
  }
  const z = sp.lies(DATEI())
  const t = await verbindung(z)
  try { return await t.sendMail(nachricht(m, z, name)) } finally { t.close() }
}
export async function verbinde(user, pass) {
  const z = { user, pass: pass.replace(/\s+/g, '') }
  if (!/^[a-z]{16}$/i.test(z.pass)) throw new Error('Ein App-Passwort hat 16 Buchstaben. Dein normales Google-Passwort gehört hier nicht hin.')
  const t = await verbindung(z)
  try { await t.verify() } catch (e) { throw new Error(e.code === 'EAUTH' ? 'Google lehnt das App-Passwort ab.' : `Keine Verbindung zu Gmail: ${e.message}`) } finally { t.close() }
  sp.schreib(DATEI(), z)
}
/** Ist die Mail sicher NICHT rausgegangen? Sonst gilt sie als unklar und wird nie wiederholt. */
export const sicherNichtGesendet = (e) => e.nichtGesendet || ['EAUTH', 'EDNS', 'EENVELOPE'].includes(e.code) || e.syscall === 'connect'
