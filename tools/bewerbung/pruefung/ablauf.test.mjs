import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { portale, telegram } from './testfeld.mjs'

// Echte Zugänge aus der Umgebung dürfen nie in die Prüfungen gelangen.
for (const k of Object.keys(process.env)) if (/^(BEWERBUNG|TELEGRAM)_/.test(k)) delete process.env[k]

const CLI = fileURLToPath(new URL('../bewerben.mjs', import.meta.url))
const PROFIL = {
  person: { anrede: 'Herr', vorname: 'Max', nachname: 'Mustermann', email: 'max@example.com', telefon: '+49 151 23456789', geburtsdatum: '2001-02-03', staatsangehoerigkeit: 'DE' },
  adresse: { strasse: 'Musterweg', hausnummer: '1', plz: '12345', ort: 'Musterstadt', land: 'DE' },
  bewerbung: { eintritt: '2027-05-01', gehalt: '1.500 €', fuehrerschein: true, brauchtVisum: { DE: false } },
  berufserfahrung: [{ firma: 'Beispiel AG', position: 'Praktikant', von: '2024-03', bis: '2024-08' }, { firma: 'Muster GmbH', position: 'Werkstudent', von: '2023-01', bis: '2023-12' }],
  dokumente: { lebenslauf: 'dokumente/lebenslauf.pdf' },
}
let p
before(async () => { p = await portale() })
after(() => p.zu())

async function welt(tc, reagiere, alt, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-'))
  fs.mkdirSync(path.join(home, 'dokumente'))
  fs.writeFileSync(path.join(home, 'dokumente/lebenslauf.pdf'), '%PDF-1.4 test')
  fs.writeFileSync(path.join(home, 'profil.json'), JSON.stringify(PROFIL))
  const t = await telegram({ reagiere, alt })
  tc.after(() => { t.zu(); fs.rmSync(home, { recursive: true, force: true }) })
  const lauf = (...a) => new Promise((r) => {
    const k = spawn(process.execPath, [CLI, ...a], { env: { ...process.env, BEWERBUNG_HOME: home, BEWERBUNG_BOT_TOKEN: 'x', BEWERBUNG_CHAT_ID: '4711', TELEGRAM_API: t.url, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', ...extra } })
    let aus = ''; k.stdout.on('data', (d) => (aus += d)); k.stderr.on('data', (d) => (aus += d)); k.on('close', (code) => r({ code, aus }))
  })
  const dir = path.join(home, 'bewerbungen')
  const stand = (id) => JSON.parse(fs.readFileSync(path.join(dir, id || fs.readdirSync(dir)[0], 'bewerbung.json'), 'utf8'))
  return { home, t, lauf, stand }
}
const kurz = (b) => JSON.stringify({ s: b.status, e: b.ergebnis, u: b.uebergabe, p: b.probleme, prot: b.protokoll, f: b.felder?.map((f) => [f.key, f.status, f.wert, f.grund]) })
const antwort = (b, re) => b.felder.find((f) => re.test(f.label))

describe('Abläufe', { concurrency: 8 }, () => {
  test('klassisch: Frage per Telegram, Ja, Absenden', async (tc) => {
    const w = await welt(tc, (m, x, knopf) => {
      if (/Warum möchten/.test(m.text) && m.reply_markup?.force_reply) x.schreibe('Weil ich Marken liebe.')
      if (knopf(/Ja, absenden/)) { x.druecke(knopf(/Ja/), 999); x.druecke(knopf(/Ja/)) } // 999: fremde Person, muss ignoriert werden
    })
    const v = await w.lauf('vorbereiten', p.url + '/klassisch', '--land', 'DE', '--firma', 'Testfirma', '--stelle', 'Praktikum', '--senden')
    assert.equal(v.code, 0, v.aus)
    assert.equal(w.stand().status, 'fragen')
    assert.equal(p.eingang['/klassisch/senden'], undefined, 'ohne Freigabe darf nichts ankommen')
    const a = await w.lauf('warten', '--minuten', '0.5')
    const b = w.stand()
    assert.equal(b.status, 'abgesendet', a.aus)
    const e = p.eingang['/klassisch/senden']
    assert.equal(e.length, 1)
    const { warum, ...d } = e[0]
    assert.deepEqual(d, { anrede: 'Herr', vorname: 'Max', nachname: 'Mustermann', email: 'max@example.com', tel: '+49 151 23456789', website: '', geb: '', start: '01.05.2027', gehalt: '1500', fs: 'j', sb: 'k', quelle: 'Karriereseite', cv: 'lebenslauf.pdf', an: '', ds: 'on' })
    assert.equal(warum, 'Weil ich Marken liebe.')
    const texte = w.t.gesendet.map((m) => m.text).join('\n')
    assert.match(texte, /Dem stimmst du zu[\s\S]*Datenschutz/)
    assert.match(texte, /Abgesendet/)
    // Zweites Mal geht nicht
    assert.equal((await w.lauf('absenden', b.id)).code, 1)
    assert.equal((await w.lauf('vorbereiten', p.url + '/klassisch')).code, 1)
  })

  test('E-Mail: nur nach Ja, nur einmal, nur unverändert', async (tc) => {
    let ja = false
    const w = await welt(tc, (m, x, knopf) => { if (ja && knopf(/Ja, senden/)) x.druecke(knopf(/Ja/)) })
    const neu = (...a) => w.lauf('mail', 'jobs@firma.example', '--firma', 'Firma', '--betreff', 'Initiativ', ...a)
    assert.equal((await neu('--text', 'Hallo [Name]')).code, 1)
    assert.equal((await neu('--text', 'Hallo Team')).code, 0)
    const id = w.stand().id
    assert.equal((await w.lauf('mailholen', id)).code, 1, 'ohne Freigabe')
    assert.equal((await neu('--text', 'Noch mal')).code, 1, 'doppelt')
    fs.mkdirSync(path.join(w.home, 'signatur')); fs.writeFileSync(path.join(w.home, 'signatur/signatur.html'), '<b>Sig</b>')
    ja = true
    await w.lauf('mail', id, '--text', 'Hallo zusammen')
    assert.match((await w.lauf('warten', '--minuten', '0.3')).aus, /"freigegeben"/)
    const f = path.join(w.home, 'dokumente/lebenslauf.pdf'), alt = fs.readFileSync(f)
    fs.writeFileSync(f, 'anders'); assert.equal((await w.lauf('mailholen', id)).code, 1, 'Anhang geändert')
    fs.writeFileSync(f, alt)
    const m = JSON.parse((await w.lauf('mailholen', id)).aus)
    assert.deepEqual([m.to, m.subject, m.body, m.attachments[0].filename], [['jobs@firma.example'], 'Initiativ', 'Hallo zusammen', 'lebenslauf.pdf'])
    assert.equal(m.includeSignature, undefined)
    assert.match(m.htmlBody, /Hallo zusammen[^]*<b>Sig/)
    assert.equal((await w.lauf('mailholen', id)).code, 1, 'zweites Mal')
    assert.equal((await w.lauf('erledigt', id)).code, 0)
    assert.equal(w.stand().status, 'abgesendet')
  })

  test('E-Mail direkt über SMTP: Foto als related, genau einmal, Fehler werden nicht wiederholt', async (tc) => {
    const mails = []; let modus = 'ok'
    const srv = net.createServer((c) => {
      let daten = false, puffer = '', mail = ''
      const sag = (t) => c.write(t + '\r\n')
      sag('220 test'); c.on('error', () => {})
      c.on('data', (d) => {
        puffer += d
        for (let i; (i = puffer.indexOf('\r\n')) >= 0;) {
          const z = puffer.slice(0, i); puffer = puffer.slice(i + 2)
          if (daten) { if (z === '.') { daten = false; mails.push(mail); mail = ''; if (modus === 'abbruch') c.destroy(); else sag('250 ok') } else mail += z + '\n' } else if (/^EHLO/i.test(z)) c.write('250-test\r\n250 AUTH PLAIN\r\n')
          else if (/^AUTH/i.test(z)) sag(modus === 'auth' ? '535 nein' : '235 ok')
          else if (/^DATA/i.test(z)) { daten = true; sag('354 los') } else sag('250 ok')
        }
      })
    })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r))
    tc.after(() => srv.close())
    process.env.BEWERBUNG_SMTP_PORT = String(srv.address().port)
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/Ja, senden/)) x.druecke(knopf(/Ja/)) })
    fs.writeFileSync(path.join(w.home, 'gmail-zugang.json'), JSON.stringify({ user: 'max@example.com', pass: 'a'.repeat(16) }))
    fs.mkdirSync(path.join(w.home, 'signatur')); fs.writeFileSync(path.join(w.home, 'signatur/foto.png'), 'bild'); fs.writeFileSync(path.join(w.home, 'signatur/signatur.html'), '<img src="foto.png">')
    const los = async (an) => { const id = (await w.lauf('mail', an, '--firma', 'F', '--betreff', 'B', '--text', 'Hallo')).aus.slice(0, 6); const l = await w.lauf('warten', '--minuten', '0.2'); assert.match(l.aus, /"id"/, l.aus); return w.stand(id) }
    const b = await los('a@firma.example')
    assert.equal(b.status, 'abgesendet', b.ergebnis)
    assert.equal(mails.length, 1)
    assert.match(mails[0], /multipart\/mixed[^]*multipart\/related[^]*src=[^]*cid:bild0[^]*Content-Id: <bild0>[^]*Content-Disposition: inline[^]*lebenslauf\.pdf/i)
    assert.equal((await w.lauf('absenden', b.id)).code, 1)
    modus = 'auth'; assert.equal((await los('b@firma.example')).status, 'fehler')
    modus = 'abbruch'; assert.equal((await los('c@firma.example')).status, 'unklar')
    assert.equal(mails.length, 2)
  })

  test('Google-Skript: falscher Schlüssel sendet nichts, gleiche Mail nur einmal, Foto als inlineImage', () => {
    const K = 'k'.repeat(40), mails = [], props = {}
    const code = fs.readFileSync(new URL('../google-skript.gs', import.meta.url), 'utf8').replace('__SCHLUESSEL__', K)
    const doPost = new Function('MailApp', 'PropertiesService', 'LockService', 'ContentService', 'Utilities', 'Session', code + ';return doPost')(
      { sendEmail: (...a) => mails.push(a), getRemainingDailyQuota: () => 100 },
      { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v } }) },
      { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
      { MimeType: {}, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
      { base64Decode: (x) => x, newBlob: (d, typ, name) => ({ d, typ, name }), formatDate: () => 'heute' }, {})
    const ruf = (o) => doPost({ postData: { contents: JSON.stringify(o) } })
    const m = { schluessel: K, id: '1', an: 'a@b.de', betreff: 'B', text: 'T', html: '<img src="cid:bild0">', bilder: [{ cid: 'bild0', name: 'f.png', typ: 'image/png', daten: 'x' }], anhaenge: [{ name: 'cv.pdf', typ: 'application/pdf', daten: 'y' }] }
    assert.equal(ruf({ ...m, schluessel: 'falsch' }).ok, false)
    assert.equal(ruf({ ...m, an: 'a@b.de,c@d.de' }).ok, false)
    assert.equal(mails.length, 0)
    assert.equal(ruf(m).ok, true)
    assert.equal(ruf(m).doppelt, true)
    assert.equal(mails.length, 1)
    assert.equal(mails[0][3].inlineImages.bild0.name, 'f.png')
    assert.equal(mails[0][3].attachments.length, 1)
  })

  test('E-Mail über Google-Skript: Ja sendet, Ablehnung ist kein Versand', async (tc) => {
    const da = []; let gut = true
    const srv = http.createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => { if (gut) da.push(JSON.parse(t)); r.end(JSON.stringify(gut ? { ok: true } : { ok: false, fehler: 'Tageslimit erreicht' })) }) })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); tc.after(() => srv.close())
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/Ja, senden/)) x.druecke(knopf(/Ja/)) }, undefined, { BEWERBUNG_MAIL_URL: `http://127.0.0.1:${srv.address().port}` })
    fs.writeFileSync(path.join(w.home, 'mail-schluessel.json'), '{"schluessel":"s"}')
    const los = async (an) => { const id = (await w.lauf('mail', an, '--firma', 'F', '--betreff', 'B', '--text', 'Hallo')).aus.slice(0, 6); await w.lauf('warten', '--minuten', '0.2'); return w.stand(id) }
    const b = await los('a@firma.example')
    assert.equal(b.status, 'abgesendet', b.ergebnis)
    assert.deepEqual([da.length, da[0].id, da[0].schluessel, da[0].anhaenge[0].name], [1, b.id, 's', 'lebenslauf.pdf'])
    gut = false; assert.equal((await los('b@firma.example')).status, 'fehler')
  })

  test('Antwort an eine Firma: Entwurf mit Original, Zitat, ohne Lebenslauf, je Nachricht einmal', async (tc) => {
    const da = [], texte = []
    const srv = http.createServer((q, r) => { let t = ''; q.on('data', (d) => (t += d)); q.on('end', () => { da.push(JSON.parse(t)); r.end('{"ok":true}') }) })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); tc.after(() => srv.close())
    const w = await welt(tc, (m, x, knopf) => { texte.push(m.text || ''); if (knopf(/Ja, senden/)) x.druecke(knopf(/Ja/)) }, undefined, { BEWERBUNG_MAIL_URL: `http://127.0.0.1:${srv.address().port}` })
    fs.writeFileSync(path.join(w.home, 'mail-schluessel.json'), '{"schluessel":"s"}')
    const orig = path.join(w.home, 'o.txt'); fs.writeFileSync(orig, 'Passt Ihnen <Montag>?')
    const ruf = (an, id) => w.lauf('mail', an, '--antwort', id, '--original', orig, '--datum', '02.01.2027', '--firma', 'F', '--betreff', 'Ihre Bewerbung', '--text', 'Gern, Montag passt.', '--hinweis', 'Einladung, Termin prüfen')
    const erg = await ruf('a@firma.example', 'm1'); const id = erg.aus.slice(0, 6)
    assert.equal(erg.code, 0, erg.aus)
    assert.equal((await ruf('a@firma.example', 'm1')).code, 1)
    assert.equal((await ruf('noreply@firma.example', 'm2')).code, 1)
    await w.lauf('warten', '--minuten', '0.2')
    assert.equal(w.stand(id).status, 'abgesendet')
    assert.equal(da.length, 1)
    assert.deepEqual([da[0].an, da[0].betreff, da[0].anhaenge.length], ['a@firma.example', 'Re: Ihre Bewerbung', 0])
    assert.match(da[0].text, /Am 02\.01\.2027 schrieb a@firma\.example:\n> Passt Ihnen <Montag>\?/)
    assert.match(texte.join('|'), /Termin prüfen[^]*Passt Ihnen &lt;Montag&gt;\?[^]*Mein Entwurf[^]*Gern, Montag/)
    assert.equal((await w.lauf('melde', 'm3', '--firma', 'F', '--text', 'Eingang bestätigt')).code, 0)
    assert.equal((await w.lauf('melde', 'm3', '--firma', 'F', '--text', 'x')).code, 1)
    assert.deepEqual(JSON.parse((await w.lauf('postfach')).aus).gesehen, ['m1', 'm3'])
  })

  test('Kommentar stoppt, alte Freigabe gilt nicht für neue Fassung', async (tc) => {
    let modus = 'kommentar', alt
    const w = await welt(tc, (m, x, knopf) => {
      if (/Was soll ich ändern/.test(m.text) && m.reply_markup?.force_reply) return x.schreibe('Bitte früher anfangen')
      if (!knopf(/Ja, absenden/)) return
      if (modus === 'kommentar') { alt = knopf(/Ja/); x.druecke(knopf(/Kommentar/)) } else x.druecke(alt)
    })
    await w.lauf('vorbereiten', p.url + '/rahmen', '--land', 'DE', '--firma', 'Rahmen')
    const id = w.stand().id
    assert.equal(w.stand().bereit, true, JSON.stringify(w.stand().felder))
    await w.lauf('senden', id)
    const a = await w.lauf('warten', '--minuten', '0.5')
    assert.match(a.aus, /"ereignis":"kommentar".*Bitte früher anfangen/)
    modus = 'alt'
    const key = antwort(w.stand(), /sponsorship/).key
    await w.lauf('setze', id, key, 'Yes')
    await w.lauf('vorbereiten', id, '--senden')
    await w.lauf('warten', '--minuten', '0.05')
    assert.equal(w.stand().status, 'wartet')
    assert.equal(p.eingang['/rahmen/senden'], undefined)
  })

  test('mehrstufig: Listen, bedingtes Feld, Blöcke, Vorwahl', async (tc) => {
    const gefragt = []
    const w = await welt(tc, (m, x, knopf) => {
      if (/In welcher Abteilung/.test(m.text) && m.reply_markup?.force_reply) x.schreibe('Marketing')
      if (knopf(/✅ Ja/)) { gefragt.push(m.reply_markup.inline_keyboard[0][0].text); x.druecke(knopf(/✅ Ja/)) }
    })
    await w.lauf('vorbereiten', p.url + '/stufen', '--land', 'DE', '--firma', 'Muster GmbH', '--klick', '2:Berufserfahrung hinzufügen', '--klick', '2:Berufserfahrung hinzufügen', '--senden')
    const a = await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'abgesendet', a.aus + kurz(w.stand()))
    assert.deepEqual(gefragt, ['✅ Ja, weiter ausfüllen', '✅ Ja, absenden'])
    const d = p.eingang['/stufen/senden'][0]
    assert.equal(d.schon, 'Ja')
    assert.equal(d.vw, 'Deutschland (+49)')
    assert.deepEqual(d.tel, ['151 23456789'])
    assert.deepEqual(d.firma, ['Beispiel AG', 'Muster GmbH'])
    assert.deepEqual(d.von, ['03/2024', '01/2023'])
    assert.equal(d.eth, 'Ich möchte keine Angabe machen')
    assert.deepEqual(d.cv, ['lebenslauf.pdf'])
  })

  test('SAP-Art: erst Konto freigeben, dann Bewerbung freigeben', async (tc) => {
    const w = await welt(tc, (m, x, knopf) => { const k = knopf(/✅ Ja/); if (k) x.druecke(k) })
    await w.lauf('vorbereiten', p.url + '/sap', '--land', 'DE', '--firma', 'SAP-Firma', '--senden')
    assert.equal(w.stand().konto, true)
    assert.equal(p.eingang['/sap/konto'], undefined)
    const a = await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'konto_fertig', a.aus)
    const k = p.eingang['/sap/konto'][0]
    assert.equal(k.pw, k.pw2); assert.equal(k.job, undefined); assert.ok(k.pw.length >= 14)
    assert.ok(!w.t.gesendet.some((m) => m.text?.includes(k.pw)), 'Passwort darf nie in Telegram stehen')
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(w.home, 'zugaenge.json')).mode & 0o77, 0)
    const id = w.stand().id
    await w.lauf('vorbereiten', id, '--senden')
    await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'abgesendet', kurz(w.stand()))
    assert.deepEqual(p.eingang['/sap/senden'], [{ vor: 'Max', nach: 'Mustermann', nat: 'Deutschland', cv: 'C:\\fakepath\\lebenslauf.pdf' }].map((e) => ({ ...e, cv: p.eingang['/sap/senden'][0].cv })))
  })

  test('alte Nachrichten und unpassende Antworten zählen nicht', async (tc) => {
    let n = 0
    const w = await welt(tc, (m, x) => { if (/❓[^]*Neue Auswahl/.test(m.text)) x.schreibe(n++ ? 'blau' : 'Quatsch') }, ['/start', 'Hallo'])
    p.seiten['/auswahl'] = p.seiten['/fehler'].replace('<p id=m', '<label>Neue Auswahl* <select required><option value="">Bitte wählen</option><option>Rot</option><option>Blau</option></select></label><p id=m')
    await w.lauf('vorbereiten', p.url + '/auswahl', '--land', 'DE', '--firma', 'A', '--senden')
    await w.lauf('warten', '--minuten', '0.2')
    assert.equal(antwort(w.stand(), /Neue Auswahl/).wert, 'Blau', kurz(w.stand()))
    assert.equal(n, 2)
  })

  test('Captcha: Übergabe statt Umgehung', async (tc) => {
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/Selbst abgesendet/)) x.druecke(knopf(/Selbst/)) })
    await w.lauf('vorbereiten', p.url + '/captcha', '--land', 'DE', '--firma', 'C', '--senden')
    assert.equal(w.stand().status, 'uebergabe')
    assert.ok(!w.t.gesendet.some((m) => m.reply_markup?.inline_keyboard?.flat().some((k) => /absenden$/.test(k.text))))
    await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'abgesendet')
    assert.equal(w.stand().selbst, true)
    assert.equal(p.eingang['/captcha/senden'], undefined)
  })

  test('Formular lehnt ab: Status Fehler, nicht „abgesendet“', async (tc) => {
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/Ja, absenden/)) x.druecke(knopf(/Ja/)) })
    await w.lauf('vorbereiten', p.url + '/fehler', '--land', 'DE', '--firma', 'F', '--senden')
    await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'fehler')
    assert.match(w.stand().ergebnis, /ungültig/)
  })

  test('Formular ändert sich nach der Freigabe: Abbruch', async (tc) => {
    p.seiten['/wechsel'] = p.seiten['/fehler']
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/Ja, absenden/)) { p.seiten['/wechsel'] = p.seiten['/fehler'].replace('<p id=m', '<label>Neue Pflichtfrage* <input required></label><p id=m'); x.druecke(knopf(/Ja/)) } })
    await w.lauf('vorbereiten', p.url + '/wechsel', '--land', 'DE', '--firma', 'W', '--senden')
    await w.lauf('warten', '--minuten', '0.5')
    assert.equal(w.stand().status, 'fehler')
    assert.match(w.stand().ergebnis, /anders aus/)
  })

  test('Telegram verbinden: nur der richtige Code zählt, Token bleibt unsichtbar', async (tc) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-'))
    const t = await telegram({})
    tc.after(() => { t.zu(); fs.rmSync(home, { recursive: true, force: true }) })
    const TOKEN = '123456:' + 'x'.repeat(35)
    const env = { ...process.env, BEWERBUNG_HOME: home, TELEGRAM_API: t.url, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' }
    for (const k of ['BEWERBUNG_BOT_TOKEN', 'BEWERBUNG_CHAT_ID', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID']) delete env[k]
    const k = spawn(process.execPath, [CLI, 'telegram'], { env })
    let aus = ''
    k.stderr.on('data', (d) => (aus += d))
    k.stdout.on('data', (d) => { aus += d; const c = /Code: (\d{6})/.exec(aus)?.[1]; if (c && !t.fertig) { t.fertig = true; t.privat('000000', 999); t.privat(c, 4711) } })
    k.stdin.write(TOKEN + '\n')
    const code = await new Promise((r) => k.on('close', r))
    assert.equal(code, 0, aus)
    assert.ok(!aus.includes(TOKEN))
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'telegram-zugang.json'), 'utf8')), { token: TOKEN, chat: '4711' })
    assert.equal(t.gesendet.at(-1).chat_id, '4711')
  })

  test('freie Freigabe (E-Mail, PDF)', async (tc) => {
    const w = await welt(tc, (m, x, knopf) => { if (knopf(/^✅ Ja$/)) x.druecke(knopf(/Ja/)) })
    await w.lauf('freigabe', '--titel', 'E-Mail an Firma', '--text', 'Hallo <Team> & Co')
    const a = await w.lauf('warten', '--minuten', '0.5')
    assert.match(a.aus, /freigegeben/)
    assert.ok(w.t.gesendet.some((m) => /&lt;Team&gt; &amp; Co/.test(m.text || '')))
  })
})
