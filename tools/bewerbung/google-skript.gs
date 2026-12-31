// Versendet freigegebene Bewerbungsmails aus deinem Google-Konto, auch wenn kein Rechner läuft.
// Das Skript darf nur senden. Es kann deine Mails nicht lesen.
const SCHLUESSEL = '__SCHLUESSEL__'
const MAX_PRO_TAG = 20

// Einmal von Hand ausführen: Google fragt nach der Erlaubnis und du bekommst eine Testmail.
function start() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[TEST] Bewerbungs-Skript', 'Das Skript darf jetzt für dich senden.')
}

function doPost(e) {
  const antwort = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)
  let d
  try { d = JSON.parse(e.postData.contents) } catch (x) { return antwort({ ok: false, fehler: 'Anfrage nicht lesbar' }) }
  if (SCHLUESSEL.length < 32 || d.schluessel !== SCHLUESSEL) return antwort({ ok: false, fehler: 'Schlüssel falsch' })
  if (d.ping) return antwort({ ok: true, rest: MailApp.getRemainingDailyQuota() })
  if (!d.id || !/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(d.an || '')) return antwort({ ok: false, fehler: 'Angaben fehlen' })
  const sperre = LockService.getScriptLock()
  sperre.waitLock(20000)
  try {
    const p = PropertiesService.getScriptProperties()
    if (p.getProperty('mail_' + d.id)) return antwort({ ok: true, doppelt: true })
    const tag = 'tag_' + Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd')
    const n = Number(p.getProperty(tag) || 0)
    if (n >= MAX_PRO_TAG) return antwort({ ok: false, fehler: 'Tageslimit erreicht' })
    const blob = (x) => Utilities.newBlob(Utilities.base64Decode(x.daten), x.typ, x.name)
    const bilder = {}
    ;(d.bilder || []).forEach((b) => { bilder[b.cid] = blob(b) })
    const optionen = { name: d.name, attachments: (d.anhaenge || []).map(blob) }
    if (d.html) { optionen.htmlBody = d.html; optionen.inlineImages = bilder }
    p.setProperty('mail_' + d.id, new Date().toISOString()) // vorher merken: lieber einmal zu wenig als doppelt
    MailApp.sendEmail(d.an, d.betreff, d.text, optionen)
    p.setProperty(tag, String(n + 1))
    return antwort({ ok: true })
  } finally { sperre.releaseLock() }
}
