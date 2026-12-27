// Katalog der Bewerbungssysteme. `live` sagt ehrlich, was an echten Formularen geprüft wurde (Stand 27.12.2026):
//   formular = Bewerbungsformular live ausgelesen, konto = nur Anmeldung/Registrierung live gesehen, nein = noch nicht gesehen.
// Alles Unbekannte läuft über die allgemeine Erkennung; der Katalog liefert nur Name, Kontopflicht und Eigenheiten.
export const SYSTEME = [
  { id: 'successfactors', name: 'SAP SuccessFactors', url: /successfactors\.(com|eu|cn)|sapsf\.(com|eu)|jobs\.sap\.com/i, konto: true, live: 'konto',
    hinweis: 'Konto je Firma. Eine Firma hat oft eine eigene Karriereseite davor. Am Ende heißt der Knopf meist nur „Bewerben“. Berufserfahrung und Ausbildung sind Blöcke mit „Hinzufügen“ (--klick).' },
  { id: 'workday', name: 'Workday', url: /myworkday(jobs|site)\.com/i, konto: true, live: 'konto',
    hinweis: 'Konto je Firma, 5–7 Schritte mit „Speichern und fortfahren“. Entwurf wird beim Weiterklicken beim Unternehmen gespeichert. „Manuell bewerben“ nehmen. Telefon ohne Vorwahl, die ist ein eigenes Feld.' },
  { id: 'oracle', name: 'Oracle Recruiting', url: /oraclecloud\.com.*(CandidateExperience|hcmUI)/i, konto: true, live: 'konto',
    hinweis: 'Start mit E-Mail und Code aus dem Postfach. Enthält eine Spam-Falle („honeypot“).' },
  { id: 'taleo', name: 'Oracle Taleo', url: /taleo\.net/i, konto: true, live: 'nein', hinweis: 'Konto je Firma, viele Schritte, oft in iframes.' },
  { id: 'icims', name: 'iCIMS', url: /icims\.com/i, konto: true, live: 'nein', hinweis: 'Formular steckt in einem iframe.' },
  { id: 'avature', name: 'Avature', url: /avature\.net/i, konto: true, live: 'nein' },
  { id: 'smartrecruiters', name: 'SmartRecruiters', url: /smartrecruiters\.com/i, live: 'nein', hinweis: 'Formular lud aus der Cloud nicht (Botschutz). Am eigenen Rechner ausfüllen.' },
  { id: 'greenhouse', name: 'Greenhouse', url: /greenhouse\.io|[?&]gh_jid=/i, live: 'formular', hinweis: 'Alle Auswahlfelder sind Such-Listen.' },
  { id: 'lever', name: 'Lever', url: /jobs(\.eu)?\.lever\.co/i, live: 'formular', hinweis: 'Fragen stehen in „cards“. Beim Ort muss evtl. ein Vorschlag gewählt werden.' },
  { id: 'ashby', name: 'Ashby', url: /ashbyhq\.com/i, live: 'formular', hinweis: 'Ja/Nein als Knöpfe. Oft freiwillige Diversity-Umfrage.' },
  { id: 'workable', name: 'Workable', url: /workable\.com/i, live: 'formular' },
  { id: 'teamtailor', name: 'Teamtailor', url: /teamtailor\.com/i, dom: 'a[href*="teamtailor.com"], [name^="candidate["]', live: 'formular', hinweis: 'Formular öffnet sich auf derselben Seite.' },
  { id: 'recruitee', name: 'Recruitee (Tellent)', url: /recruitee\.com/i, dom: '[id^="section-form-job-application"], [id^="job-application-honeypot"]', live: 'formular', hinweis: 'Spam-Falle „website“.' },
  { id: 'join', name: 'JOIN', url: /join\.com/i, konto: true, live: 'konto', hinweis: 'Fragt zuerst die E-Mail ab, dann mehrere Schritte.' },
  { id: 'personio', name: 'Personio', url: /personio\.(de|com)/i, live: 'formular', hinweis: 'Cloudflare-Captcha am Ende: meist Übergabe nötig.' },
  { id: 'softgarden', name: 'softgarden', url: /softgarden\.(io|de)/i, live: 'formular', hinweis: 'Erst Lebenslauf, dann persönliche Angaben. Der Upload geht schon im ersten Schritt an das Unternehmen.' },
  { id: 'dvinci', name: 'd.vinci', url: /dvinci(-hr|-easy)?\.(com|de)/i, dom: 'a[href*="dvinci"]', live: 'formular', hinweis: 'Teils mit Bild-Captcha: dann Übergabe.' },
  { id: 'umantis', name: 'Haufe Umantis', url: /umantis\.com/i, live: 'formular', hinweis: 'In der Schweiz häufig. Passwort fürs Bewerberkonto wird direkt im Formular vergeben.' },
  { id: 'onlyfy', name: 'onlyfy (XING/Prescreen)', url: /onlyfy\.jobs|prescreen\.io/i, live: 'nein' },
  { id: 'rexx', name: 'rexx systems', url: /rexx-systems\.com/i, dom: '[class*="rexx"], script[src*="rexx"]', live: 'nein' },
  { id: 'concludis', name: 'concludis', url: /concludis\.de/i, live: 'nein' },
  { id: 'hr4you', name: 'HR4YOU', url: /hr4you\.(org|de)/i, live: 'nein' },
  { id: 'bite', name: 'BITE', url: /b-ite\.com|b-ite\.io/i, live: 'nein' },
  { id: 'refline', name: 'Refline', url: /refline\.ch/i, live: 'nein' },
  { id: 'ostendis', name: 'Ostendis', url: /ostendis\.com/i, live: 'nein' },
  { id: 'dualoo', name: 'Dualoo', url: /dualoo\.com/i, live: 'nein' },
]
export const KLASSISCH = { id: 'klassisch', name: 'Eigenes Formular', live: 'formular', hinweis: 'Allgemeine Erkennung.' }

export async function erkenneSystem(page) {
  const urls = page.frames().map((f) => f.url()).join('\n')
  const perUrl = SYSTEME.find((s) => s.url.test(urls))
  if (perUrl) return perUrl
  for (const s of SYSTEME) if (s.dom && (await page.locator(s.dom).count().catch(() => 0))) return s
  return KLASSISCH
}
