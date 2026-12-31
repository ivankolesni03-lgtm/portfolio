// Ordnet Formularfeldern Werte aus Profil, Antwort-Bibliothek und Bewerbung zu.
// Grundsatz: Nichts erfinden. Was nicht sicher bekannt ist, bleibt `offen` und wird gefragt.

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFC')
  .replace(/\(?\b(required|pflichtfeld|pflichtangabe|erforderlich|optional)\b\.?\)?/g, ' ')
  .replace(/[*✱＊:]/g, ' ').replace(/\s+/g, ' ').trim()
const kern = (s) => norm(s).replace(/[^\p{L}\p{N}+]+/gu, ' ').trim()

const LEER = /^(-+ ?)?(bitte |please )?(aus)?(w[äa]hlen|select|choose|ausw[äa]hlen|keine auswahl|none selected|click here).*|^[-–—\s.]*$|^(select an option|please choose|bitte ausw[äa]hlen).*$/i
export const istPlatzhalter = (o) => LEER.test(norm(o))
export const JA = /^(ja|yes|oui|i agree|ich stimme zu|agree|true|yes,? i (agree|consent).*|ja, .*)$/i
export const NEIN = /^(nein|no|non|no,? i do not.*|nein, .*|false|disagree)$/i
const KEINE_ANGABE = /keine angabe|m[öo]chte.*nicht (an|be)|prefer not|(don.?t|do not) (wish|want) to|decline|no answer|rather not|nicht angeben|not disclose/i

/** Sucht die passende Option. Gibt den Originaltext zurück oder null, wenn es nicht eindeutig ist. */
export function passendeOption(optionen, kandidaten) {
  const o = (optionen || []).filter((x) => !istPlatzhalter(x))
  for (const k of kandidaten.filter((x) => x !== null && x !== undefined && x !== '').map(kern)) {
    if (!k) continue
    const gleich = o.find((x) => kern(x) === k)
    if (gleich) return gleich
    const anfang = o.filter((x) => kern(x).startsWith(k + ' '))
    if (anfang.length === 1) return anfang[0]
    if (k.length >= 3) {
      const drin = o.filter((x) => ` ${kern(x)} `.includes(` ${k} `))
      if (drin.length === 1) return drin[0]
    }
  }
  return null
}

const LAENDER = {
  DE: ['Deutschland', 'Germany', 'Allemagne', 'Germany (Deutschland)', 'Bundesrepublik Deutschland', 'DE', 'DEU', 'deutsch', 'German'],
  CH: ['Schweiz', 'Switzerland', 'Suisse', 'CH', 'CHE', 'schweizerisch', 'Swiss'],
  AT: ['Österreich', 'Austria', 'Autriche', 'AT', 'AUT', 'österreichisch', 'Austrian'],
  RU: ['Russland', 'Russische Föderation', 'Russia', 'Russian Federation', 'RU', 'RUS', 'russisch', 'Russian'],
}
const land = (code) => LAENDER[code] || (code ? [code] : [])

// Nennt eine Frage selbst ein Land, zählt dieses und nicht das Land der Stelle. '??' = Land erkannt, aber unbekannt.
const NENNT = { DE: /\b(deutschland|germany)\b/, CH: /\b(schweiz|switzerland|swiss)\b/, AT: /\b([öo]sterreich|austria)\b/, DE_EU: /\b(eu|europ[äa]ische[nr]? union|european union|eea|ewr)\b/ }
export function landDerFrage(label, sonst) {
  const l = norm(label)
  const t = Object.keys(NENNT).filter((k) => NENNT[k].test(l))
  if (t.length === 1) return t[0] === 'DE_EU' ? 'DE' : t[0]
  if (t.length > 1) return '??'
  // „work in the United States“, „arbeiten in Kanada“: großgeschriebener Name nach in/for/für
  const m = /\b(?:in|for|f[üu]r)\s+(?:the\s+|den\s+|die\s+|der\s+)?([A-ZÄÖÜ][\p{L}.]+)/u.exec(label.replace(/\b(Country|Land|Position|Location|Role|Job|Stelle|Zukunft|Future|Order|Arbeits\p{L}*|Visa|Visum|H-?1B|Employment|Besch\p{L}*|Praktik\p{L}*)\b/gu, (x) => x.toLowerCase()))
  if (m || /\b(u\.?s\.?a?|u\.?k)\b/i.test(l.replace(/\b(contact|let|with|for|join|about|to) us\b/g, ''))) return '??'
  return sonst
}
const NIVEAU = {
  muttersprache: ['Muttersprache', 'Native', 'Native speaker', 'Native or bilingual', 'C2', 'Verhandlungssicher', 'Fluent', 'Fließend', 'Advanced'],
  C2: ['C2', 'Verhandlungssicher', 'Fluent', 'Fließend', 'Proficient', 'Advanced'],
  C1: ['C1', 'Verhandlungssicher', 'Business fluent', 'Fließend', 'Fluent', 'Advanced', 'Sehr gut'],
  B2: ['B2', 'Upper Intermediate', 'Gut', 'Good', 'Gute Kenntnisse', 'Intermediate'],
  B1: ['B1', 'Intermediate', 'Mittel', 'Grundkenntnisse', 'Basic'],
  A2: ['A2', 'Grundkenntnisse', 'Basic', 'Beginner', 'Elementary'],
  A1: ['A1', 'Grundkenntnisse', 'Basic', 'Beginner', 'Elementary'],
}
const SPRACHEN = { deutsch: /\b(deutsch|german)/, englisch: /\b(englisch|english)/, franzoesisch: /\b(franz[öo]sisch|french)/, russisch: /\b(russisch|russian)/, spanisch: /\b(spanisch|spanish)/, italienisch: /\b(italienisch|italian)/ }

export function datumFuer(iso, f, sprache = 'de') {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(iso || '')) return iso
  if (f.typ === 'date') return iso.length === 7 ? `${iso}-01` : iso
  const [j, m, t = '01'] = iso.split('-')
  const muster = `${f.platzhalter} ${f.hinweis} ${f.label}`.toLowerCase()
  if (/(mm|monat)\s*[/.]\s*(jjjj|yyyy)/.test(muster) && !/(tt|dd)\s*[/.]/.test(muster)) return `${m}/${j}`
  if (/\bm{1,2}\/d{1,2}\/yy/.test(muster)) return `${m}/${t}/${j}`
  if (/\bd{1,2}\/m{1,2}\/yy/.test(muster)) return `${t}/${m}/${j}`
  if (/yyyy-mm-dd|jjjj-mm-tt/.test(muster)) return `${j}-${m}-${t}`
  if (/(tt|dd)\.mm\.(jj|yy)/.test(muster) || sprache === 'de') return `${t}.${m}.${j}`
  return `${j}-${m}-${t}` // auf Englisch ohne Muster: nur ISO ist eindeutig
}
const alter = (iso) => { const g = new Date(iso), h = new Date(); return h.getFullYear() - g.getFullYear() - (h < new Date(h.getFullYear(), g.getMonth(), g.getDate()) ? 1 : 0) }

// Themen, bei denen nie ein Wert aus Vermutung entsteht: „keine Angabe“, sonst leer, sonst fragen.
const HEIKEL = /behinder|disabilit|gleichgestellt|gleichstellung|ethni|\brace\b|religio|konfession|church|sexual|sexuell|orientation|transgender|gender identity|geschlechtsidentit|identify (your|as)|veteran|neurodiv|vorstrafe|criminal|convict|strafverfahren|schwanger|pregnan|krankheit|gesundheit|health condition|gewerkschaft|union member|familienstand|marital|kinder|refugee|your (current )?age\b|communities|pronouns|pronomen/i
const POOL = /newsletter|talent ?pool|talent ?community|bewerberpool|applicant pool|zuk[üu]nftige|future (job|vacan|opportun|position|opening)|weitere (stellen|vakanz)|konkrete stellen|specific job|other (position|vacanc|opening)|on file|two years|marketing(zweck| purposes|-?mails)|campaign|\bsms\b|whatsapp|benachrichtigung|karrierechancen|job ?(alert|abo)|kontaktier.*(k[üu]nftig|weiter)/i
const DATENSCHUTZ = /datenschutz|privacy|data protection|data consent|personenbezogen|personal data|nutzungsbedingung|terms (of|and)|\bagb\b|verarbeitung meiner|processing of my|have read and accept|einwilligung/i
const EINWILLIGUNG = /einwillig|einverstanden|consent|agree|zustimm|contact|kontakt|include me|aufnehm|aufgenommen|keep|speicher|stored|benachrichtig|newsletter|pool|\bsms\b|whatsapp|campaign|karrierechancen|alert|abo\b/i
const WAHRHEIT = /(richtig|vollst[äa]ndig|wahrheitsgem[äa][ßs]|true|accurate|correct|complete).*(angaben|information|provided)|(angaben|information).*(richtig|vollst[äa]ndig|wahrheitsgem|true|accurate|correct)|confirm the information/i

const w = (pfad) => ({ p }) => pfad.split('.').reduce((o, k) => (o == null ? undefined : o[k]), p)

// Portfolio: Link in Link-Felder, Link samt Passwort überall dort, wo Text erlaubt ist.
const PORTFOLIO = /portfolio|arbeitsprobe|work ?samples?|showreel/
const KEIN_PORTFOLIO = /(product|produkt|brand|marken|projekt|project|invest\p{L}*|kunden|client)[- ]?portfolio|portfolio[- ]?(manage|analy|compan|unternehmen|strateg)/iu
const NACHRICHT = /^(((ihre|deine|eine|your) )?(nachricht|mitteilung|bemerkung(en)?|anmerkung(en)?|kommentar(e)?|message|comments?|notes?)( (an uns|to (us|the hiring (team|manager)))?)?|(weitere|zus[äa]tzliche|sonstige|additional|further|other) (informationen|angaben|infos?|information|details|links?|websites?|anmerkungen|bemerkungen|comments|notes)|(gibt es|m[öo]chte(n|st)).{0,40}(noch|sonst).{0,60}(mitteilen|sagen|wissen|erg[äa]nzen).*|(is there )?anything else.*|links?)\??$/
export function portfolioText(p, sprache = 'de', mitSatz = false) {
  const { portfolio: url, portfolioPasswort: pw } = p.links || {}
  if (!url) return undefined
  const t = pw ? `${url} (${sprache === 'de' ? 'Passwort' : 'Password'}: ${pw})` : url
  return mitSatz ? `${sprache === 'de' ? 'Mein Portfolio' : 'My portfolio'}: ${t}` : t
}
function portfolioFeld(f, l, ctx) {
  const p = ctx.profil, url = p.links?.portfolio
  if (!url || !['text', 'langtext', 'auswahl'].includes(f.art)) return null
  const meint = PORTFOLIO.test(l) && !KEIN_PORTFOLIO.test(l)
  const passt = (t) => t && !(f.maxLaenge && t.length > f.maxLaenge)
  const gut = (t) => ok(t, 'profil', { regel: 'portfolio' })
  if (f.art === 'auswahl') {
    if (!meint || !/^(haben sie|hast du|besitz\p{L}* |do you have|verf[üu]g\p{L}* )/u.test(l)) return null
    const v = form(f, true, ctx)
    return v === undefined ? null : gut(v)
  }
  const nurLink = f.typ === 'url'
  if (meint && /passwor[dt]|zugangscode|access code/.test(l) && !nurLink && !/link|url|website|\b(inkl\p{L}*|incl\p{L}*|und|and|mit|with|ggf)\b|[&+]/u.test(l)) return p.links.portfolioPasswort ? gut(p.links.portfolioPasswort) : null
  if (meint && (l.length <= 70 || /\b(link|url)\b/.test(l)) && !/\b(warum|why|wie|how|beschreib\p{L}*|describe|erz[äa]hl\p{L}*|tell)\b/u.test(l)) {
    const lang = portfolioText(p, ctx.sprache)
    return gut(!nurLink && (f.art === 'langtext' || /passwor[dt]/.test(`${l} ${f.hinweis || ''}`.toLowerCase())) && passt(lang) ? lang : url)
  }
  // Freiwilliges Nachrichtenfeld: Portfolio vorschlagen. Pflichttexte brauchen einen eigenen Entwurf.
  if (!f.pflicht && !f.wert && NACHRICHT.test(l)) {
    if (nurLink) return gut(url)
    const t = portfolioText(p, ctx.sprache, true)
    return passt(t) ? ok(t, 'profil', { regel: 'portfolio', grund: 'Vorschlag: Portfolio mit Passwort' }) : null
  }
  return null
}
const station = (liste, feld) => ({ p, f }) => p[liste]?.[f.nr || 0]?.[feld]
const IN_ARBEIT = /berufserfahrung|arbeitserfahrung|work experience|employment|besch[äa]ftigung|experience/i
const IN_BILDUNG = /ausbildung|bildung|education|studium|schule/i

// Kurze Feldnamen: `re` prüft das Label (max. 70 Zeichen), `name` das technische Attribut, `ac` das autocomplete.
// `fehlt` ist der Profilpfad, der im Fehlerfall genannt wird. `sparsam` = nur ausfüllen, wenn Pflicht (Datensparsamkeit).
const FELDER = [
  { id: 'vorname', ac: 'given-name', re: /^(vorname(\(n\)|n)?|first|first name.*|given name.*|legal first name|pr[ée]nom)$/, name: /^(candidate\[)?(first_?name|vorname|firstname|given_?name|fname)\]?$/i, wert: w('person.vorname'), fehlt: 'person.vorname' },
  { id: 'nachname', ac: 'family-name', re: /^(nachname|familienname|zuname|last|last name.*|surname|family name.*|legal last name|nom)$/, name: /^(candidate\[)?(last_?name|nachname|surname|lastname|family_?name|lname)\]?$/i, wert: w('person.nachname'), fehlt: 'person.nachname' },
  { id: 'name', ac: 'name', re: /^((full|your|dein|ihr|complete)? ?(name)|(vor- ?und nachname)|vollst[äa]ndiger name|what is your (full )?name\??|name, vorname)$/, wert: ({ p }) => p.person?.vorname && p.person?.nachname && `${p.person.vorname} ${p.person.nachname}`, fehlt: 'person.vorname' },
  { id: 'rufname', re: /^(rufname|preferred (first )?name.*)$/, wert: w('person.rufname') },
  { id: 'email', ac: 'email', re: /^(what is your |ihre |deine )?e-? ?mail.*$|^email address.*|^(prim[äa]re|best[äa]tig|confirm|repeat|wiederhol).*e-?mail.*$/, typ: 'email', wert: w('person.email'), fehlt: 'person.email' },
  { id: 'vorwahl', ac: 'tel-country-code', re: /country (phone )?code|l[äa]ndervorwahl|landesvorwahl|telefonvorwahl/, wert: () => ['+49', 'Germany (+49)', 'Deutschland (+49)', 'Deutschland', 'Germany'] },
  { id: 'telefonart', re: /^(phone (device )?type|telefon(ger[äa]te)?typ|art des telefons)$/, wert: () => ['Mobil', 'Mobile', 'Mobiltelefon', 'Cell'] },
  { id: 'telefon', ac: 'tel', re: /^(what is your )?(tele(fon|phone)|phone|mobil|mobile|handy|rufnummer)( ?-?(nummer|number|telefon|phone|nr\.?))*( \(.*\))?\??$/, typ: 'tel',
    wert: ({ p, vorwahlFeld }) => (vorwahlFeld ? p.person?.telefon?.replace(/^\+49\s*/, '') : p.person?.telefon), fehlt: 'person.telefon' },
  { id: 'anrede', ac: 'honorific-prefix', re: /^(anrede|salutation|form of address|title|geschlecht|gender|sex)$/, wert: ({ p }) => p.person?.anrede && ({ Herr: ['Herr', 'Mr', 'Mr.', 'männlich', 'male', 'man'], Frau: ['Frau', 'Ms', 'Ms.', 'Mrs', 'weiblich', 'female', 'woman'] }[p.person.anrede] || [p.person.anrede, 'divers', 'keine Angabe', 'Mx']), fehlt: 'person.anrede' },
  { id: 'titel', re: /^(akademischer (titel|grad)|titel|academic title)$/, wert: w('person.titel') },
  { id: 'hausnummer', re: /^(hausnummer|haus-?nr\.?|house number|nr\.?)$/, wert: w('adresse.hausnummer'), fehlt: 'adresse.hausnummer' },
  { id: 'strasse', ac: /^(street-address|address-line1)$/, re: /^(stra(ß|ss)e.*|street.*|anschrift|adresse|address( line 1)?|adresszeile 1)$/, wert: ({ p, hausnummerFeld }) => p.adresse?.strasse && (hausnummerFeld ? p.adresse.strasse : `${p.adresse.strasse} ${p.adresse.hausnummer || ''}`.trim()), fehlt: 'adresse.strasse' },
  { id: 'plzort', re: /^plz ?[/,&+]? ?(und )?(wohn)?ort$/, wert: ({ p }) => p.adresse?.plz && `${p.adresse.plz} ${p.adresse.ort}`, fehlt: 'adresse.plz' },
  { id: 'plz', ac: 'postal-code', re: /^(plz|postleitzahl|zip.*|post(al)? ?code)$/, wert: w('adresse.plz'), fehlt: 'adresse.plz' },
  { id: 'ortland', re: /city and country|(current )?location|wohnort und land|stadt und land|where are you (currently )?(based|located)/, wert: ({ p }) => p.adresse?.ort && [`${p.adresse.ort}, Germany`, `${p.adresse.ort}, Deutschland`, p.adresse.ort], fehlt: 'adresse.ort' },
  { id: 'ort', ac: 'address-level2', re: /^((wohn)?ort|stadt|city|town|city of residence)$/, wert: w('adresse.ort'), fehlt: 'adresse.ort' },
  { id: 'bundesland', ac: 'address-level1', re: /^(bundesland|state|region|province|kanton|state \/ province)$/, wert: ({ p }) => p.adresse?.bundesland && [p.adresse.bundesland, 'Lower Saxony'].slice(0, p.adresse.bundesland === 'Niedersachsen' ? 2 : 1), fehlt: 'adresse.bundesland' },
  { id: 'land', ac: /^country(-name)?$/, re: /^(land|country|land\/region.*|country\/region.*|wohnsitzland|country of residence|what country do you currently live in\??)$/, wert: ({ p }) => p.adresse?.land && land(p.adresse.land), fehlt: 'adresse.land' },
  { id: 'geburtsdatum', ac: 'bday', re: /^(geburtsdatum|geburtstag|date of birth|birth ?date|birthday)( .{0,20})?$/, wert: w('person.geburtsdatum'), datum: true, sparsam: true, fehlt: 'person.geburtsdatum' },
  { id: 'geburtsort', re: /^(geburtsort|place of birth)$/, wert: w('person.geburtsort'), sparsam: true, fehlt: 'person.geburtsort' },
  { id: 'nationalitaet', re: /^(\d\. ?)?(staatsangeh[öo]rigkeit(en)?|nationalit(y|[äa]t)|citizenship)$/, wert: ({ p }) => p.person?.staatsangehoerigkeit && land(p.person.staatsangehoerigkeit), sparsam: true, fehlt: 'person.staatsangehoerigkeit' },
  { id: 'linkedin', re: /linked ?in/, wert: w('links.linkedin') },
  { id: 'xing', re: /^xing/, wert: w('links.xing') },
  { id: 'github', re: /git ?hub/, wert: w('links.github') },
  { id: 'instagram', re: /^instagram/, wert: w('links.instagram') },
  { id: 'portfolio', ac: 'url', re: /^(link zu(m| deinem| ihrem) )?(portfolio|website|webseite|homepage|personal (web)?site|web ?site url|arbeitsproben)( ?-?(url|link|website))*( .{0,25})?$/, wert: w('links.portfolio') },
  { id: 'netzwerk', re: /professional network|berufliches netzwerk|social (media )?profil/, wert: w('links.linkedin') },
  { id: 'hochschule', re: /^(hochschule|universit[äa]t|university|school( or university)?|college|institution|bildungseinrichtung|name der (hoch)?schule)$/, wert: station('ausbildung', 'hochschule'), fehlt: 'ausbildung[0].hochschule' },
  { id: 'studiengang', re: /^(studiengang|studienfach|fachrichtung|studienrichtung|field of study|course of study|major|discipline|hauptfach)$/, wert: station('ausbildung', 'studiengang'), fehlt: 'ausbildung[0].studiengang' },
  { id: 'abschluss', re: /^((angestrebter|h[öo]chster) )?(abschluss|bildungsabschluss|degree)$/, wert: station('ausbildung', 'abschluss'), fehlt: 'ausbildung[0].abschluss' },
  { id: 'semester', re: /^(aktuelles )?(fach)?semester$|^current semester$/, wert: ({ p }) => p.ausbildung?.[0]?.semester, fehlt: 'ausbildung[0].semester' },
  { id: 'note', re: /^(abschluss|durchschnitts)?note$|^(gpa|grade)$/, wert: station('ausbildung', 'note'), sparsam: true, fehlt: 'ausbildung[0].note' },
  { id: 'studienende', re: /(expected )?graduation( date)?|voraussichtliches (studienende|abschlussdatum)|abschlussdatum/, wert: ({ p }) => p.ausbildung?.[0]?.bis, datum: true, fehlt: 'ausbildung[0].bis' },
  { id: 'arbeitgeber', re: /^((most recent|current|aktueller|letzter|derzeitiger) )?(employer|company|arbeitgeber|unternehmen|firma|firmenname|company name)( name)?$/, wert: station('berufserfahrung', 'firma'), fehlt: 'berufserfahrung[0].firma' },
  { id: 'position', re: /^((most recent|current|aktuelle|letzte|derzeitige) )?(job title|position|berufsbezeichnung|stellenbezeichnung|jobtitel|t[äa]tigkeit)$/, wert: station('berufserfahrung', 'position'), fehlt: 'berufserfahrung[0].position' },
  { id: 'von', re: /^(von|from|start(datum| date)?|beginn)$/, wo: true, datum: true, wert: ({ p, f }) => (IN_ARBEIT.test(f.abschnitt) ? p.berufserfahrung : p.ausbildung)?.[f.nr || 0]?.von },
  { id: 'bis', re: /^(bis|to|end(datum|e| date)?)$/, wo: true, datum: true, wert: ({ p, f }) => (IN_ARBEIT.test(f.abschnitt) ? p.berufserfahrung : p.ausbildung)?.[f.nr || 0]?.bis },
]

// Fragen: dürfen lang sein und werden inhaltlich erkannt.
const FRAGEN = [
  { id: 'eintritt', re: /(fr[üu]he?ste|earliest|n[äa]chstm[öo]gliche).*(eintritt|einstieg|start|beginn|date)|eintrittsdatum|eintrittstermin|einstiegsdatum|verf[üu]gbar (ab|von)|available from|verf[üu]gbarkeit|availability|wann k[öo]nn(t)?en? sie (an|be)|when (could|can) you.*start|start ?date|starttermin|gew[üu]nschter (start|beginn)/, wert: w('bewerbung.eintritt'), datum: true, fehlt: 'bewerbung.eintritt' },
  { id: 'verfuegbarBis', re: /verf[üu]gbar bis|available until|enddatum|end date/, wert: w('bewerbung.bis'), datum: true, fehlt: 'bewerbung.bis' },
  { id: 'dauer', re: /(dauer|duration|how long|wie lange|wie viele monate).*(praktik|internship|month|monat|available|verf[üu]gbar)|(praktikums)dauer/, wert: w('bewerbung.dauerMonate'), fehlt: 'bewerbung.dauerMonate' },
  { id: 'gehalt', re: /gehalt|salary|lohnvorstellung|verg[üu]tungs|compensation expect|gage/, wert: w('bewerbung.gehalt'), sparsam: true, fehlt: 'bewerbung.gehalt' },
  { id: 'kuendigungsfrist', re: /k[üu]ndigungsfrist|notice period/, wert: w('bewerbung.kuendigungsfrist'), fehlt: 'bewerbung.kuendigungsfrist' },
  { id: 'pflichtpraktikum', re: /pflichtpraktikum|mandatory.*internship|internship.*(mandatory|compulsory)|freiwillig.*praktikum/, wert: ({ p, f }) => { const x = p.bewerbung?.pflichtpraktikum; return typeof x !== 'boolean' ? undefined : f.optionen ? (x ? ['Pflichtpraktikum', 'Mandatory', 'Compulsory', 'Ja', 'Yes'] : ['Freiwilliges Praktikum', 'Voluntary', 'Nein', 'No']) : x ? 'Pflichtpraktikum' : 'Freiwilliges Praktikum' }, fehlt: 'bewerbung.pflichtpraktikum' },
  { id: 'visum', re: /sponsorship|visa support|require.*(visa|work permit)|support.*(visa|work permit)|ben[öo]tig.*(visum|arbeitserlaubnis|aufenthalt)/, nurOhne: /authori[sz]ed|eligible|berechtigt/, wert: ({ p, f, land: s }) => p.bewerbung?.brauchtVisum?.[landDerFrage(f.label, s)], fehlt: 'bewerbung.brauchtVisum' },
  { id: 'arbeitserlaubnis', re: /(authori[sz]ed|eligible|entitled|right|permitted|allowed) to work|arbeitserlaubnis|arbeitsberechtig|g[üu]ltige.*(aufenthalt|arbeits)/, wert: ({ p, f, land: s, l = landDerFrage(f.label, s) }) => (p.bewerbung?.brauchtVisum?.[l] === false && f.optionen?.find((o) => /(do not|don.?t) (require|need).*(visa|sponsor)|kein(e)? (visum|arbeitserlaubnis) n[öo]tig/i.test(o))) || p.bewerbung?.arbeitserlaubnis?.[l], fehlt: 'bewerbung.arbeitserlaubnis' },
  { id: 'nichtEU', re: /non-?eu|nicht-?eu|drittstaat/, nurOhne: /how many|wie viele|please let|bitte/, wert: ({ p }) => (['DE', 'AT'].includes(p.person?.staatsangehoerigkeit) ? false : undefined) },
  { id: 'schonGearbeitet', re: /(previously|already|ever) (been )?(worked|employed)|(bereits|schon|fr[üu]her).*(bei|f[üu]r|in).*(gearbeitet|besch[äa]ftigt|t[äa]tig|angestellt)|former employee|ehemalige[rn]? mitarbeit/, wert: ({ p, firma }) => (firma && p.berufserfahrung ? p.berufserfahrung.some((s) => s.firma && (kern(firma).includes(kern(s.firma)) || kern(s.firma).includes(kern(firma)))) : undefined) },
  { id: 'quelle', re: /wie (haben|hast|sind|bist|wurden).*(erfahren|aufmerksam|gefunden|gesto(ß|ss)en)|how did you.*(hear|find|learn)|hear(d)? about (us|this)|aufmerksam geworden|^(bewerbungs)?quelle$/, wert: ({ quelle }) => [quelle, 'Karriereseite', 'Karrierewebsite', 'Unternehmenswebsite', 'Company website', 'Career site', 'Careers page', 'Career page', 'Website', 'Homepage', 'Internet', 'Internetrecherche', 'Sonstiges', 'Sonstige', 'Others', 'Other', 'Andere'] },
  { id: 'volljaehrig', re: /(18|eighteen) (jahre|years)|vollj[äa]hrig|legal age/, wert: ({ p }) => (p.person?.geburtsdatum ? alter(p.person.geburtsdatum) >= 18 : undefined), fehlt: 'person.geburtsdatum' },
  { id: 'fuehrerschein', re: /f[üu]hrerschein|driver.?s? licen[cs]e|driving licen[cs]e/, wert: w('bewerbung.fuehrerschein'), fehlt: 'bewerbung.fuehrerschein' },
  { id: 'umzug', re: /relocat|umzugsbereit|umzuziehen/, wert: w('bewerbung.umzugsbereit'), fehlt: 'bewerbung.umzugsbereit' },
]

const DOKUMENTE = [
  { id: 'foto', re: /foto|photo|bewerbungsbild|profilbild|picture/, optional: true },
  { id: 'anschreiben', re: /anschreiben|motivation|cover ?letter|bewerbungsschreiben/, optional: true },
  { id: 'gesamt', re: /vollst[äa]ndige bewerbung|bewerbungsunterlagen|complete application|application documents|bewerbungsmappe/ },
  { id: 'lebenslauf', re: /lebenslauf|\bcv\b|resume|résumé|curriculum/ },
  { id: 'immatrikulation', re: /immatrikulation|enrol?ment|studienbescheinigung/ },
  { id: 'notenspiegel', re: /notenspiegel|transcript|leistungs[üu]bersicht/ },
  { id: 'portfolio', re: /portfolio|arbeitsprobe|work sample/ },
  { id: 'zeugnisse', re: /zeugnis|certificate|referenz|reference|diplom/ },
]

const bool = (x) => (x === true ? ['Ja', 'Yes'] : x === false ? ['Nein', 'No'] : null)
const ok = (wert, quelle, extra = {}) => ({ wert, quelle, status: 'ok', ...extra })
const offen = (grund, extra = {}) => ({ wert: null, quelle: null, status: 'offen', grund, ...extra })
const leer = (grund, extra = {}) => ({ wert: null, quelle: null, status: 'leer', grund, ...extra })

/** Bringt einen Rohwert in die Form, die das Feld verlangt. undefined = passt nicht. */
export function form(f, roh, ctx, istDatum) {
  if (roh === undefined || roh === null || roh === '') return undefined
  let liste = Array.isArray(roh) ? roh : typeof roh === 'boolean' ? bool(roh) : [String(roh)]
  if (f.art === 'haken') return typeof roh === 'boolean' ? roh : /^(ja|yes|true|x)$/i.test(liste[0]) ? true : /^(nein|no|false)$/i.test(liste[0]) ? false : undefined
  if (f.art === 'mehrfach') {
    const t = liste.map((x) => passendeOption(f.optionen, [x])).filter(Boolean)
    return t.length ? t : undefined
  }
  if (f.art === 'auswahl') {
    if (istDatum) liste = [...liste, datumFuer(liste[0], f, ctx.sprache)]
    if (!f.optionen?.length) return liste.filter(Boolean)[0] // Such-Liste ohne auslesbare Optionen
    return passendeOption(f.optionen, liste) ?? undefined
  }
  let t = liste.filter(Boolean)[0]
  if (istDatum) t = datumFuer(t, f, ctx.sprache)
  if (typeof roh === 'boolean') return undefined // „Ja“ nie in ein Freitextfeld schreiben
  if (f.typ === 'number') { const z = String(t).replace(/[.\s](?=\d{3}\b)/g, '').match(/\d+([.,]\d+)?/); t = z ? z[0].replace(',', '.') : undefined }
  if (t && f.maxLaenge && t.length > f.maxLaenge) return undefined
  return t
}

function zustimmung(f, ctx) {
  if (/notetaker|note-taker|transcri|transkri|\brecord(ing|ed)?\b|aufzeichn|aufnahme|video|biometr/i.test(f.label) && (EINWILLIGUNG.test(f.label) || f.optionen?.some((o) => EINWILLIGUNG.test(o)))) return f.pflicht ? offen('Einwilligung zur Aufzeichnung: bitte selbst entscheiden') : leer('Freiwillige Einwilligung zur Aufzeichnung')
  const eindeutig = DATENSCHUTZ.test(f.label) || EINWILLIGUNG.test(f.label) || WAHRHEIT.test(f.label) || !kern(f.label) || /daten|data/i.test(f.label)
  if (!eindeutig && f.name !== 'privacy') return null
  const l = `${f.label} ${f.optionen ? f.optionen.join(' ') : ''}`
  const haken = f.art === 'haken'
  const janein = f.optionen?.some((o) => JA.test(o)) && f.optionen?.some((o) => NEIN.test(o))
  const setze = (x) => (haken ? x : f.optionen?.find((o) => (x ? JA : NEIN).test(o)))
  if (POOL.test(l) && EINWILLIGUNG.test(l) && (haken || janein || DATENSCHUTZ.test(l) || f.optionen)) {
    const will = ctx.profil.einwilligungen?.talentpool === true
    // „nur für diese Stelle“ statt „auch für andere“
    const nur = f.optionen?.find((o) => /\b(nur|only|solely|ausschlie(ß|ss)lich|gel[öo]scht|deleted)\b/i.test(o))
    const v = haken || janein ? setze(will) : will ? undefined : nur
    if (v !== undefined) return ok(v, 'regel', { zustimmung: v === true || will, grund: will ? 'Talentpool laut Profil' : 'Freiwillige Einwilligung: abgelehnt' })
    return offen('Einwilligung zu weiterer Speicherung oder Kontakt: bitte selbst entscheiden')
  }
  const erklaerung = DATENSCHUTZ.test(l) || WAHRHEIT.test(l) || f.name === 'privacy'
  if (!erklaerung || !(haken || janein || f.optionen?.length <= 2 || f.bauart === 'combobox')) return null
  if (haken && !f.pflicht && !/gelesen|read|accept|akzept|einverstanden|agree|stimme|confirm|best[äa]tig/i.test(l)) return null
  const v = haken || janein ? setze(true) : f.optionen?.filter((o) => !istPlatzhalter(o)).find((o, _, a) => a.length === 1 || /einverstanden|agree|confirm|accept|acknowledge|best[äa]tig|zustimm/i.test(o) && !/nicht|not/i.test(o))
  return v === undefined || v === null ? offen('Einwilligung: Option nicht eindeutig') : ok(v, 'regel', { zustimmung: true })
}

/** Kernfunktion: Feld → { wert, quelle, status: ok | offen | leer, grund } */
export function loeseFeld(f, ctx) {
  const p = ctx.profil
  const l = norm(f.label)
  const eigene = ctx.eigene?.[f.key]
  if (eigene !== undefined) {
    if (eigene.wert === null) return leer('Bewusst leer gelassen', { quelle: eigene.quelle })
    const v = f.art === 'datei' ? [].concat(eigene.wert) : form(f, eigene.wert, ctx)
    return v === undefined ? offen(`Antwort „${eigene.wert}“ passt zu keiner Option`) : ok(v, eigene.quelle || 'entwurf')
  }
  if (/captcha|characters from the image|zeichen aus dem bild|sicherheitscode/i.test(`${l} ${f.name}`)) return { ...offen('Captcha: nur ein Mensch darf das lösen'), captcha: true }
  if (f.art === 'passwort') return PORTFOLIO.test(l) ? (p.links?.portfolioPasswort ? ok(p.links.portfolioPasswort, 'profil', { regel: 'portfolio' }) : offen('Profil: links.portfolioPasswort fehlt')) : ok('(passwort)', 'zugang')

  if (f.art === 'datei') {
    if (/autofill|parse|automatisch (aus)?f[üu]llen|import/i.test(l)) return leer('Auto-Ausfüllen nicht nötig')
    const typ = `${l} ${f.name} ${f.id} ${f.technik || ''}`.toLowerCase().replace(/[_.\-[\]]+/g, ' ')
    const d = DOKUMENTE.find((x) => x.re.test(l)) || DOKUMENTE.find((x) => x.re.test(typ))
    const n = p.dokumente || {}
    const datei = d && ctx.dokumente?.[d.id] || (d && n[d.id])
    if (d?.id === 'gesamt' && !datei) {
      const alle = [ctx.dokumente?.anschreiben || n.anschreiben, n.lebenslauf, n.zeugnisse].filter(Boolean)
      if (alle.length && (f.mehrere || alle.length === 1)) return ok(alle, 'profil')
      if (n.lebenslauf) return ok([n.lebenslauf], 'profil', { grund: 'Nur eine Datei möglich: Lebenslauf. Besser eine Gesamt-PDF als dokumente.gesamt hinterlegen.' })
    }
    if (datei) return ok([].concat(datei), 'profil')
    if (!f.pflicht) return leer(d ? `Kein Dokument „${d.id}“ hinterlegt` : 'Optionaler Upload')
    return offen(d ? `Dokument fehlt: dokumente.${d.id}` : 'Unklar, welches Dokument hier erwartet wird')
  }

  // Einfache Angaben zuerst, damit z. B. „Geschlecht“ mit Herr/Frau aus dem Profil kommt.
  const kurz = l.length <= 70
  const technisch = `${f.name}`
  const text = ['text', 'langtext', 'datum', 'auswahl'].includes(f.art)
  const pf = portfolioFeld(f, l, ctx)
  if (pf) return pf
  if (text) {
    const passt = (r) => (r.wo ? IN_ARBEIT.test(f.abschnitt) || IN_BILDUNG.test(f.abschnitt) : true)
    const r = FELDER.find((r) => r.ac && f.autocomplete && (r.ac instanceof RegExp ? r.ac.test(f.autocomplete) : r.ac === f.autocomplete) && !HEIKEL.test(l))
      || (kurz && FELDER.find((r) => r.re.test(l) && passt(r)))
      || FELDER.find((r) => r.name?.test(technisch))
      || (kurz && f.typ && FELDER.find((r) => r.typ === f.typ))
    if (r) {
      if (r.sparsam && !f.pflicht) return leer('Freiwillig, deshalb nicht angegeben')
      const v = form(f, r.wert({ ...ctx, p, f }), ctx, r.datum)
      if (v !== undefined) return ok(v, 'profil', { regel: r.id })
      const roh = r.wert({ ...ctx, p, f })
      if (!f.pflicht) return leer(r.fehlt ? `Profil: ${r.fehlt} fehlt oder passt nicht` : 'Nicht im Profil')
      return offen(roh === undefined || roh === null || roh === '' || roh === false ? `Profil: ${r.fehlt || r.id} fehlt` : 'Keine passende Option gefunden')
    }
  }
  if (HEIKEL.test(l)) {
    const ka = f.optionen?.find((o) => KEINE_ANGABE.test(o))
    if (ka) return ok(f.art === 'mehrfach' ? [ka] : ka, 'regel', { grund: 'Sensible Frage: keine Angabe' })
    return f.pflicht ? offen('Sensible Frage: nur du entscheidest das', { heikel: true }) : leer('Sensible Frage: freiwillig, leer gelassen', { heikel: true })
  }
  const q = FRAGEN.find((r) => r.re.test(l) && !(r.nurOhne && r.nurOhne.test(l)))
  const z = !q && zustimmung(f, ctx)
  if (z) return z
  if (q) {
    if (q.sparsam && !f.pflicht) return leer('Freiwillig, deshalb nicht angegeben')
    const roh = q.wert({ ...ctx, p, f })
    let v = form(f, roh, ctx, q.datum)
    if (v !== undefined && f.art === 'langtext' && typeof roh === 'boolean') v = undefined // Freitext verlangt mehr als Ja/Nein
    if (v !== undefined) return ok(v, 'profil', { regel: q.id })
    if (roh === undefined && f.pflicht && q.fehlt) {
      const bib = ctx.bibliothek?.[l]
      if (bib === undefined) { const c = landDerFrage(f.label, ctx.land); return offen(/Visum|erlaubnis/.test(q.fehlt) ? (c === '??' ? 'Arbeitserlaubnis für ein anderes Land: bitte selbst beantworten' : `Profil: ${q.fehlt}.${c} fehlt`) : `Profil: ${q.fehlt} fehlt`) }
    }
  }
  for (const [s, re] of Object.entries(SPRACHEN)) {
    if (!re.test(l) || !f.optionen || !(kurz || /kenntnis|skill|level|proficien|niveau|assess/.test(l))) continue
    const n = p.sprachen?.[s]
    const o = n && passendeOption(f.optionen, NIVEAU[n] || [n])
    if (o) return ok(o, 'profil', { regel: 'sprache' })
  }
  if (f.art === 'mehrfach' && /sprach|language/.test(l) && p.sprachen) {
    const o = f.optionen.filter((x) => Object.keys(p.sprachen).some((s) => SPRACHEN[s]?.test(x.toLowerCase())))
    if (o.length) return ok(o, 'profil', { regel: 'sprachen' })
  }

  const bib = ctx.bibliothek?.[l]
  if (bib !== undefined) { const v = form(f, bib.wert, ctx); if (v !== undefined) return ok(v, 'bibliothek') }

  if (f.wert && f.wert !== false && !istPlatzhalter(String(f.wert))) return ok(f.art === 'mehrfach' ? String(f.wert).split(' | ') : f.wert, 'vorbelegt', { grund: 'Vom Formular vorbelegt' })
  if (!f.pflicht) return leer(f.art === 'langtext' ? 'Freiwilliger Text: ein Entwurf könnte helfen' : 'Optional')
  return offen(f.art === 'langtext' ? 'Freitext: Entwurf nötig' : 'Frage noch nicht bekannt')
}

/** Vergibt stabile Schlüssel: Schritt, Label, Art und laufende Nummer bei gleichen Labels. */
export function vergibSchluessel(felder, schritt, zaehler) {
  return felder.map((f) => {
    const basis = `${schritt}|${kern(f.label).slice(0, 120) || kern(f.name || f.id)}|${f.art}`
    const nr = zaehler[basis] || 0
    zaehler[basis] = nr + 1
    return { ...f, schritt, nr, key: nr ? `${basis}|${nr}` : basis }
  })
}
/** Darf eine Antwort für andere Bewerbungen gemerkt werden? Nur kurze Sachfragen, nie Freitext oder Heikles. */
export const merkbar = (f, firma = '') => !/authori[sz]ed|sponsor|visum|visa|arbeitserlaubnis|work permit/i.test(f.label) && ['auswahl', 'text', 'datum'].includes(f.art) && !HEIKEL.test(f.label) && !/warum|motivation|why|wieso|gehalt|salary/i.test(f.label) && !(firma && norm(f.label).includes(norm(firma)))
