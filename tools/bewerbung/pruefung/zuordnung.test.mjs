import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { loeseFeld, passendeOption, datumFuer } from '../lib/zuordnung.mjs'
import { starte, scanne } from '../lib/browser.mjs'
import { teile, esc } from '../lib/telegram.mjs'

const profil = { person: { vorname: 'Max', nachname: 'M', geburtsdatum: '2001-02-03', staatsangehoerigkeit: 'DE' }, adresse: { land: 'DE' }, bewerbung: { arbeitserlaubnis: { DE: true }, brauchtVisum: { DE: false }, umzugsbereit: true }, berufserfahrung: [{ firma: 'BMW Group' }], sprachen: { englisch: 'C1' }, dokumente: { lebenslauf: 'a.pdf' } }
const loese = (f, x = {}) => loeseFeld({ name: '', id: '', abschnitt: '', platzhalter: '', hinweis: '', autocomplete: '', pflicht: true, key: 'k', ...f }, { profil, land: 'DE', sprache: 'de', firma: 'X', ...x })
const janein = { art: 'auswahl', optionen: ['Yes', 'No'] }

test('nie raten: Ja/Nein landet nicht in Freitext', () => {
  assert.equal(loese({ art: 'text', label: 'Non EU-Citizens: Please let us know how many of the 140 days you are allowed to work' }).status, 'offen')
})
test('Visum und Arbeitserlaubnis je Land', () => {
  assert.equal(loese({ ...janein, label: 'Will you now or in the future require sponsorship for employment visa status?' }).wert, 'No')
  assert.equal(loese({ ...janein, label: 'Are you legally authorized to work in this country?' }).wert, 'Yes')
  assert.equal(loese({ ...janein, label: 'Are you legally authorized to work in this country?' }, { land: 'CH' }).status, 'offen')
  assert.equal(loese({ art: 'auswahl', label: 'Are you eligible to work, without requiring sponsorship?', optionen: ['I do not require visa sponsorship', 'I require visa sponsorship'] }).wert, 'I do not require visa sponsorship')
})
test('Land steht in der Frage', () => {
  for (const label of ['Are you authorized to work in the United States?', 'Are you legally authorized to work in the UK?', 'Haben Sie eine Arbeitserlaubnis für Kanada?', 'Are you authorized to work in Switzerland?']) assert.equal(loese({ ...janein, label }).status, 'offen', label)
  for (const label of ['Are you authorized to work in Germany?', 'Haben Sie eine gültige Arbeitserlaubnis für die EU?', 'Are you legally authorized to work in the country you are applying to?', 'Are you authorized to work in the Country of this Position?']) assert.equal(loese({ ...janein, label }).wert, 'Yes', label)
})
test('Heikles: keine Angabe, sonst leer oder fragen', () => {
  assert.equal(loese({ art: 'auswahl', label: 'What is your gender identity?', optionen: ['Man', 'I prefer not to answer'] }).wert, 'I prefer not to answer')
  assert.equal(loese({ ...janein, label: 'Haben Sie eine Schwerbehinderung?', pflicht: false }).status, 'leer')
  assert.equal(loese({ ...janein, label: 'Haben Sie eine Schwerbehinderung?' }).status, 'offen')
})
test('Einwilligungen: Datenschutz ja, Talentpool nein', () => {
  assert.deepEqual([loese({ art: 'haken', label: 'Ich habe die Datenschutzerklärung gelesen und akzeptiere sie' }).wert, loese({ art: 'haken', label: 'Ich habe die Datenschutzerklärung gelesen und akzeptiere sie' }).zustimmung], [true, true])
  assert.equal(loese({ art: 'auswahl', label: 'Also include me in the applicant pool', optionen: ['Yes', 'No'] }).wert, 'No')
  assert.equal(loese({ art: 'haken', label: 'I consent to being contacted about future vacancies', pflicht: false }).wert, false)
  assert.match(loese({ art: 'auswahl', label: 'Datenfreigabe', optionen: ['Ich bin einverstanden, dass meine Daten auch über eine konkrete Stellenbesetzung hinaus gespeichert werden', 'Meine Daten sollen nur für diese Stelle verwendet werden'] }).wert, /nur für diese/)
})
test('Aufzeichnung per KI wird nie automatisch erlaubt', () => {
  assert.equal(loese({ art: 'auswahl', label: 'We may use AI notetakers to transcribe conversations, see our privacy policy', optionen: ['Yes, I consent', 'No, I do not consent'] }).status, 'offen')
})
test('Marketing-Erfahrung ist keine Einwilligung', () => {
  assert.equal(loese({ art: 'auswahl', label: 'How many years of marketing experience do you have?', optionen: ['0', '1', '2+'] }).grund, 'Frage noch nicht bekannt')
})
test('Quelle, frühere Beschäftigung, Sprache', () => {
  assert.match(loese({ art: 'auswahl', label: 'How did you first hear about this role?', optionen: ["I found it myself on bunq's careers website", 'A recruiter contacted me'] }).wert || 'offen', /website|offen/)
  assert.equal(loese({ ...janein, label: 'Have you previously worked at BMW?' }, { firma: 'BMW' }).wert, 'Yes')
  assert.equal(loese({ art: 'auswahl', label: 'How do you assess your English skills?', optionen: ['Beginner', 'Intermediate', 'Upper Intermediate', 'Advanced', 'Native'] }).wert, 'Advanced')
})
test('Optionen, Daten, Dateien', () => {
  assert.equal(passendeOption(['Please select', 'Niger', 'Nigeria', 'Germany'], ['Deutschland', 'Germany']), 'Germany')
  assert.equal(passendeOption(['Not yet', 'No way'], ['No']), 'No way')
  assert.equal(datumFuer('2027-05-01', { label: 'Start (MM/DD/YYYY)', platzhalter: '', hinweis: '' }, 'en'), '05/01/2027')
  assert.equal(datumFuer('2027-05-01', { label: 'Start', platzhalter: '', hinweis: '' }, 'en'), '2027-05-01')
  assert.deepEqual(loese({ art: 'datei', label: 'Datei hochladen *', name: 'cv_file' }).wert, ['a.pdf'])
})
test('Portfolio: Link ins Link-Feld, Passwort wo Text erlaubt ist', () => {
  const p = { ...profil, links: { portfolio: 'https://p.example', portfolioPasswort: 'geheim1' } }
  const f = (x, c = {}) => loese({ art: 'text', pflicht: false, ...x }, { profil: p, ...c })
  for (const label of ['Portfolio', 'Portfolio URL', 'Link to your portfolio', 'Website', 'Bitte teile hier den Link zu deinem Portfolio']) assert.equal(f({ label }).wert, 'https://p.example', label)
  assert.equal(f({ label: 'Portfolio (Link und Passwort)' }).wert, 'https://p.example (Passwort: geheim1)')
  assert.equal(f({ label: 'Portfolio (inkl. Passwort)', typ: 'url' }).wert, 'https://p.example')
  assert.equal(f({ label: 'Portfolio (inkl. Passwort)' }).wert, 'https://p.example (Passwort: geheim1)')
  assert.equal(f({ label: 'Portfolio Passwort' }).wert, 'geheim1')
  assert.equal(f({ label: 'Portfolio-Passwort', art: 'passwort' }).wert, 'geheim1')
  assert.equal(f({ label: 'Passwort', art: 'passwort' }).wert, '(passwort)')
  assert.equal(f({ label: 'Nachricht an uns', art: 'langtext' }).wert, 'Mein Portfolio: https://p.example (Passwort: geheim1)')
  assert.equal(f({ label: 'Additional information', art: 'langtext' }, { sprache: 'en' }).wert, 'My portfolio: https://p.example (Password: geheim1)')
  assert.equal(f({ label: 'Nachricht', art: 'langtext', maxLaenge: 20 }).status, 'leer')
  assert.equal(f({ label: 'Nachricht', art: 'langtext', pflicht: true }).status, 'offen')
  assert.equal(f({ ...janein, label: 'Haben Sie ein Portfolio?' }).wert, 'Yes')
  for (const label of ['Do you have experience in portfolio management?', 'Haben Sie Erfahrung mit Produktportfolios?']) assert.notEqual(f({ ...janein, label, pflicht: true }).status, 'ok', label)
  assert.equal(f({ label: 'Warum passt dein Portfolio zu uns?', art: 'langtext', pflicht: true }).status, 'offen')
  assert.equal(loese({ art: 'langtext', label: 'Nachricht', pflicht: false }).status, 'leer')
})
test('Telegram: lange Texte teilen, HTML entschärfen', () => {
  const t = teile([esc('<b>&'.repeat(3000)), 'kurz'])
  assert.ok(t.length > 1 && t.every((x) => x.length <= 4096 && !/&[a-z]{0,3}$/.test(x)))
})
test('Beschriftung in Tabellenzellen, Pflicht-Stern daneben, Spam-Falle', async () => {
  const s = await starte()
  await s.page.setContent('<table><tr><td>Vorname <span>*</span></td><td><input name=a1></td></tr><tr><td>Anrede<span>*</span>:</td><td><label><input type=radio name=r>Frau</label><label><input type=radio name=r>Herr</label></td></tr><tr><td>Ort</td><td><input name=a2></td></tr></table><p style="opacity:0"><input name=url></p><input id=honey-pot>')
  const { felder } = await scanne(s.page)
  await s.browser.close()
  assert.deepEqual(felder.map((f) => [f.label.replace(/[ *:]+$/, ''), f.pflicht]), [['Vorname', true], ['Anrede', true], ['Ort', false]])
})
