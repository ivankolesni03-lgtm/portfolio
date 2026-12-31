// Versand direkt über Gmail (SMTP) mit App-Passwort. Nur so bleibt das Foto der Signatur an seinem Platz:
// Bilder werden als „related“ verpackt, nicht als Anhang.
import path from 'node:path'
import nodemailer from 'nodemailer'
import * as sp from './speicher.mjs'

const DATEI = () => sp.pfad('gmail-zugang.json')
export const bereit = () => !!sp.lies(DATEI())
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function verbindung({ user, pass }) {
  const zeiten = { connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000 }
  const test = process.env.BEWERBUNG_SMTP_PORT // nur für die Prüfungen: lokaler Server
  return nodemailer.createTransport(test ? { host: '127.0.0.1', port: Number(test), secure: false, ignoreTLS: true, auth: { user, pass }, ...zeiten } : { host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass }, ...zeiten })
}

export function nachricht({ an, betreff, text, dateien = [] }, zugang, name) {
  const s = sp.signatur()
  let html = s?.html || ''
  const bilder = (s?.bilder || []).map((b, i) => {
    const cid = `bild${i}@signatur`
    html = html.replaceAll(`src="${b.name}"`, `src="cid:${cid}"`)
    return { filename: b.name, path: b.pfad, cid, contentDisposition: 'inline' }
  })
  return {
    from: { name: name || '', address: zugang.user }, to: an, subject: betreff,
    text: s?.text ? `${text}\n\n${s.text}` : text,
    ...(s ? { html: `<div>${esc(text).replace(/\r?\n/g, '<br>')}</div><br>${html}` } : {}),
    attachments: [...bilder, ...dateien.map((d) => ({ filename: path.basename(d), path: sp.dokument(d) }))],
  }
}

export async function sende(m, name) {
  const z = sp.lies(DATEI())
  const t = verbindung(z)
  try { return await t.sendMail(nachricht(m, z, name)) } finally { t.close() }
}
export async function verbinde(user, pass) {
  const z = { user, pass: pass.replace(/\s+/g, '') }
  if (!/^[a-z]{16}$/i.test(z.pass)) throw new Error('Ein App-Passwort hat 16 Buchstaben. Dein normales Google-Passwort gehört hier nicht hin.')
  const t = verbindung(z)
  try { await t.verify() } catch (e) { throw new Error(e.code === 'EAUTH' ? 'Google lehnt das App-Passwort ab.' : `Keine Verbindung zu Gmail: ${e.message}`) } finally { t.close() }
  sp.schreib(DATEI(), z)
}
/** Ist die Mail sicher NICHT rausgegangen? Sonst gilt sie als unklar und wird nie wiederholt. */
export const sicherNichtGesendet = (e) => ['EAUTH', 'EDNS', 'EENVELOPE'].includes(e.code) || e.syscall === 'connect'
