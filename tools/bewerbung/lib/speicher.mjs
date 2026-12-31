// Alle persönlichen Daten liegen außerhalb des Repos (Standard: ~/.bewerbung, änderbar mit BEWERBUNG_HOME).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

export const HOME = path.resolve(process.env.BEWERBUNG_HOME || path.join(os.homedir(), '.bewerbung'))
export const pfad = (...t) => path.join(HOME, ...t)

export function imGitRepo(dir) {
  for (let d = dir; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d
    if (d === path.dirname(d)) return null
  }
}
export function lies(datei, sonst = null) {
  let roh
  try { roh = fs.readFileSync(datei, 'utf8') } catch (e) { if (e.code === 'ENOENT') return sonst; throw e }
  try { return JSON.parse(roh) } catch (e) { throw new Error(`${datei} ist kein gültiges JSON: ${e.message}`) }
}
export function schreib(datei, daten) {
  fs.mkdirSync(path.dirname(datei), { recursive: true, mode: 0o700 })
  const tmp = `${datei}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(daten, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, datei)
}
export const profil = () => {
  const p = lies(pfad('profil.json'))
  if (!p) throw new Error(`Kein Profil gefunden (${pfad('profil.json')}). Zuerst: node bewerben.mjs einrichten`)
  return p
}
export const bibliothek = () => lies(pfad('antworten.json'), {})

export const ordner = (id) => {
  if (!/^[a-f0-9]{6}$/.test(id)) throw new Error(`Ungültige Bewerbungs-ID: ${id}`)
  return pfad('bewerbungen', id)
}
export const lade = (id) => {
  const b = lies(path.join(ordner(id), 'bewerbung.json'))
  if (!b) throw new Error(`Bewerbung ${id} gibt es nicht.`)
  return b
}
export const sichere = (b) => { b.geaendert = new Date().toISOString(); schreib(path.join(ordner(b.id), 'bewerbung.json'), b); return b }
export const neueId = () => crypto.randomBytes(3).toString('hex')
export function alle() {
  let ids = []
  try { ids = fs.readdirSync(pfad('bewerbungen')) } catch {}
  return ids.filter((i) => /^[a-f0-9]{6}$/.test(i)).map((i) => lies(path.join(ordner(i), 'bewerbung.json'))).filter(Boolean).sort((a, b) => (a.erstellt < b.erstellt ? 1 : -1))
}

export const dokument = (p) => (p ? path.resolve(HOME, p.replace(/^~(?=\/|\\)/, os.homedir())) : null)
const dateiHash = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')

/** Eigene Mail-Signatur: signatur/signatur.html, Bilder daneben als <img src="foto.jpg">. Ohne Datei: null. */
export function signatur() {
  let html
  try { html = fs.readFileSync(pfad('signatur', 'signatur.html'), 'utf8') } catch (e) { if (e.code === 'ENOENT') return null; throw e }
  const bilder = [...new Set([...html.matchAll(/<img[^>]*\ssrc="([^":/\\]+)"/g)].map((m) => m[1]))]
  let text = null
  try { text = fs.readFileSync(pfad('signatur', 'signatur.txt'), 'utf8').trim() } catch {}
  return { html, text, bilder: bilder.map((name) => ({ name, pfad: pfad('signatur', name) })) }
}
const signaturHash = () => { const s = signatur(); return s ? [s.html, s.text, ...s.bilder.map((b) => dateiHash(b.pfad))] : null }

/** Fingerabdruck dessen, was der Nutzer freigibt. Ändert sich irgendetwas, gilt die Freigabe nicht mehr. */
export function planHash(b) {
  const inhalt = {
    art: b.art, url: b.url, firma: b.firma, stelle: b.stelle, knopf: b.absendeKnopf || '', start: !!b.startNoetig, text: b.text || '', ...(b.art === 'mail' ? { an: b.an, betreff: b.betreff, signatur: signaturHash(), ...(b.antwort ? { antwort: b.antwort } : {}) } : {}),
    felder: (b.felder || []).map((f) => [f.key, f.art === 'passwort' ? '(passwort)' : f.wert ?? null, f.zustimmung ? f.label : '']),
    dateien: [...(b.felder || []).filter((f) => f.art === 'datei').flatMap((f) => f.wert || []), ...(b.dateien || [])].map(dokument).map((p) => [path.basename(p), dateiHash(p)]),
  }
  return crypto.createHash('sha256').update(JSON.stringify(inhalt)).digest('hex').slice(0, 10)
}

// Welche Nachrichten im Postfach schon bearbeitet sind.
export const postfach = () => ({ geprueft: null, gesehen: {}, ...lies(pfad('postfach.json'), {}) })
export function merkeNachricht(id, daten) { const p = postfach(); p.gesehen[id] = { ...daten, zeit: new Date().toISOString() }; schreib(pfad('postfach.json'), p) }

// Zugangsdaten je Portal, nur lokal und nur für den eigenen Benutzer lesbar.
const ZUGANG = () => pfad('zugaenge.json')
export const zugang = (host) => lies(ZUGANG(), {})[host] || null
export function merkeZugang(host, daten) { const z = lies(ZUGANG(), {}); z[host] = { ...z[host], ...daten }; schreib(ZUGANG(), z); return z[host] }
export const neuesPasswort = () => {
  const zieh = (s, n) => Array.from({ length: n }, () => s[crypto.randomInt(s.length)]).join('')
  const roh = zieh('ABCDEFGHJKLMNPQRSTUVWXYZ', 4) + zieh('abcdefghijkmnopqrstuvwxyz', 6) + zieh('23456789', 4) + zieh('!#%+-', 2)
  return [...roh].map((c) => [crypto.randomInt(1e9), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('')
}
