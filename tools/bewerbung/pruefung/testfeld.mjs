// Nachgebaute Portale und ein falscher Telegram-Server. Alle Angaben sind erfunden.
import http from 'node:http'

const kopf = (t, l = 'de') => `<!doctype html><html lang="${l}"><meta charset="utf-8"><title>${t}</title><style>body{font:16px sans-serif;max-width:640px;margin:24px auto}label,legend{display:block;margin-top:12px}[hidden]{display:none}li{cursor:pointer}</style><body><h1>${t}</h1>`
const DANKE = kopf('Fertig') + '<p>Vielen Dank für Ihre Bewerbung!</p>'

const seiten = {
  '/klassisch': kopf('Praktikum Marketing') + '<div id=c><button onclick="c.remove()">Alle ablehnen</button></div><p>Text</p><a href="/klassisch/form">Jetzt bewerben</a>',
  '/klassisch/form': kopf('Bewerbungsformular') + `<form method=post action=/klassisch/senden enctype=multipart/form-data>
    <label for=a>Anrede *</label><select id=a name=anrede required><option value="">Bitte wählen</option><option>Frau</option><option>Herr</option><option>Keine Angabe</option></select>
    <label>Vorname* <input name=vorname required></label><label>Nachname* <input name=nachname required></label>
    <label>E-Mail* <input name=email type=email required></label><label>Telefon <input name=tel type=tel></label>
    <div style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)" aria-hidden=true><label>Website<input name=website tabindex=-1 autocomplete=off></label></div>
    <label>Geburtsdatum <input name=geb placeholder="TT.MM.JJJJ"></label>
    <label>Frühester Eintrittstermin* <input name=start placeholder="TT.MM.JJJJ" required></label>
    <label>Gehaltsvorstellung* <input name=gehalt type=number required></label>
    <fieldset><legend>Haben Sie einen Führerschein? *</legend><label><input type=radio name=fs value=j required> Ja</label><label><input type=radio name=fs value=n> Nein</label></fieldset>
    <fieldset><legend>Liegt eine Schwerbehinderung vor?</legend><label><input type=radio name=sb value=j> Ja</label><label><input type=radio name=sb value=n> Nein</label><label><input type=radio name=sb value=k> Keine Angabe</label></fieldset>
    <label for=q>Wie sind Sie auf uns aufmerksam geworden?*</label><select id=q name=quelle required><option value="">---</option><option>Messe</option><option>Karriereseite</option><option>LinkedIn</option></select>
    <label>Warum möchten Sie zu uns?* <textarea name=warum required maxlength=300></textarea></label>
    <label>Lebenslauf* <input type=file name=cv required accept=.pdf></label><label>Anschreiben <input type=file name=an></label>
    <label><input type=checkbox name=ds required> Ich habe die Datenschutzerklärung gelesen und stimme zu. *</label>
    <label><input type=checkbox name=pool> Ich möchte in den Talentpool aufgenommen werden.</label>
    <button>Bewerbung absenden</button></form>`,
  '/captcha': kopf('Captcha-Formular') + `<form method=post action=/captcha/senden><label>Vorname* <input name=v required></label><label>Nachname* <input name=n required></label><label>E-Mail* <input name=e required></label><label>Zeichen aus dem Bild* <input name=captcha required></label><button>Absenden</button></form>`,
  '/rahmen': kopf('Stelle im iframe') + '<iframe src="/rahmen/innen" width=600 height=700></iframe>',
  '/rahmen/innen': kopf('Apply', 'en') + `<div id=h></div><script>
    const s=h.attachShadow({mode:'open'});s.innerHTML='<form><label for=f>First name*</label><input id=f required><label for=l>Last name*</label><input id=l required><label for=e>Email*</label><input id=e type=email required><div role=group aria-label="Will you require visa sponsorship?*"><button type=button aria-pressed=false>Yes</button><button type=button aria-pressed=false>No</button></div><button>Submit application</button></form>';
    s.querySelectorAll('[aria-pressed]').forEach(b=>b.onclick=()=>{s.querySelectorAll('[aria-pressed]').forEach(x=>x.setAttribute('aria-pressed',x===b))});
    s.querySelector('form').onsubmit=async e=>{e.preventDefault();await fetch('/rahmen/senden',{method:'POST',body:JSON.stringify({f:s.getElementById('f').value,visum:[...s.querySelectorAll('[aria-pressed=true]')].map(x=>x.textContent)})});document.body.innerHTML='<p>Thank you for applying</p>'}</script>`,
  '/fehler': kopf('Zickiges Formular') + `<form onsubmit="event.preventDefault();m.hidden=false"><label>Vorname* <input required></label><label>Nachname* <input required></label><label>E-Mail* <input required></label><p id=m class=error role=alert hidden>Diese E-Mail ist ungültig</p><button>Bewerbung absenden</button></form>`,
  // Mehrstufig mit eigenen Listen, bedingtem Feld, Vorwahl und Zwischenspeichern (Art „Workday“)
  '/stufen': kopf('Mein Formular') + `<div id=app></div><script>
    const daten={};let n=0;
    const liste=(id,label,opts)=>\`<span id=\${id}L>\${label}*</span><button type=button id=\${id} aria-haspopup=listbox aria-required=true aria-labelledby=\${id}L onclick="auf(this,\${JSON.stringify(opts).replace(/"/g,"'")})">Auswählen</button>\`;
    window.auf=(b,o)=>{document.querySelector('[role=listbox]')?.remove();const u=document.createElement('ul');u.setAttribute('role','listbox');o.forEach(t=>{const l=document.createElement('li');l.setAttribute('role','option');l.textContent=t;l.onclick=()=>{b.textContent=t;daten[b.id]=t;u.remove();b.dispatchEvent(new Event('gewaehlt',{bubbles:true}))};u.append(l)});b.after(u)};
    addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelector('[role=listbox]')?.remove()});
    addEventListener('gewaehlt',e=>{if(e.target.id==='schon'&&daten.schon==='Ja')wo.hidden=false});
    const s=[()=>\`<h2>Meine Informationen</h2>\${liste('schon','Haben Sie bereits für uns gearbeitet?',['Ja','Nein'])}<label id=wo hidden>In welcher Abteilung?* <input name=abt required></label><label>Vorname* <input name=vor required></label><label>Nachname* <input name=nach required></label>\${liste('vw','Landesvorwahl',['Österreich (+43)','Deutschland (+49)'])}<label>Telefonnummer* <input name=tel required></label>\`,
      ()=>\`<h2>Meine Erfahrung</h2><button type=button onclick="exp.insertAdjacentHTML('beforeend',document.getElementById('v').innerHTML)">Berufserfahrung hinzufügen</button><section><h3>Berufserfahrung</h3><div id=exp></div></section><template id=v><label>Unternehmen* <input name=firma required></label><label>Berufsbezeichnung* <input name=pos required></label><label>Von* <input name=von placeholder="MM/JJJJ" required></label></template><label>Lebenslauf* <input type=file name=cv required></label>\`,
      ()=>\`<h2>Freiwillige Angaben</h2>\${liste('eth','Ethnische Herkunft',['Gruppe A','Ich möchte keine Angabe machen'])}<label><input type=checkbox required name=agb> Ich stimme den Nutzungsbedingungen zu*</label>\`];
    const zeig=()=>{app.innerHTML='<form>'+s[n]()+'<br><button>'+(n<2?'Speichern und fortfahren':'Absenden')+'</button></form>';app.firstChild.onsubmit=async e=>{e.preventDefault();for(const i of e.target.querySelectorAll('input'))(daten[i.name]??=[]).push?.(i.type==='file'?i.files[0]?.name:i.type==='checkbox'?i.checked:i.value);if(n<2){n++;zeig()}else{await fetch('/stufen/senden',{method:'POST',body:JSON.stringify(daten)});app.innerHTML='<p>Ihre Bewerbung wurde erfolgreich übermittelt.</p>'}}};zeig()</script>`,
  // Konto zuerst (Art „SAP SuccessFactors“)
  '/sap': kopf('SAP-Stelle') + '<a href="/sap/login">Jetzt bewerben</a>',
  '/sap/login': kopf('Karrierechancen: Anmelden') + '<form method=post action=/sap/login><label>E-Mail-Adresse:* <input name=mail required></label><label>Kennwort:* <input type=password name=pw required></label><button>Anmelden</button></form><a href="/sap/konto">Erstellen Sie ein Konto,</a>',
  '/sap/konto': kopf('Konto erstellen') + `<form method=post action=/sap/konto><label>E-Mail-Adresse: * <input name=mail required></label><label>E-Mail-Adresse erneut eingeben: * <input name=mail2 required></label><label>Wählen Sie ein Kennwort: * <input type=password name=pw required></label><label>Kennwort erneut eingeben: * <input type=password name=pw2 required></label><label>Vorname: * <input name=vor required></label><label>Nachname: * <input name=nach required></label><label>Land/Region des Wohnorts:* <select name=land required><option value="">- Bitte auswählen -</option><option>Afghanistan</option><option>Deutschland</option></select></label><label><input type=checkbox name=job> Mehr über Karrierechancen erfahren</label><button>Konto anlegen</button></form>`,
  '/sap/form': kopf('Bewerbung bei SAP-Firma') + '<form method=post action=/sap/senden><label>Vorname: * <input name=vor required></label><label>Nachname: * <input name=nach required></label><label>Staatsangehörigkeit: * <select name=nat required><option>Keine Auswahl</option><option>Deutschland</option><option>Schweiz</option></select></label><label>Lebenslauf* <input type=file name=cv required></label><a href="#">Abbrechen</a><button>Bewerben</button></form>',
}

export async function portale() {
  const eingang = {}
  const konten = {}
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x')
    const html = (t, code = 200, h = {}) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', ...h }); res.end(t) }
    if (req.method === 'POST') {
      const teile = []; for await (const c of req) teile.push(c)
      const roh = Buffer.concat(teile)
      const typ = req.headers['content-type'] || ''
      let d
      if (typ.includes('multipart')) { const f = await new Response(roh, { headers: { 'content-type': typ } }).formData(); d = {}; for (const [k, v] of f) d[k] = typeof v === 'string' ? v : v.name } else if (typ.includes('urlencoded')) d = Object.fromEntries(new URLSearchParams(roh.toString())); else d = JSON.parse(roh.toString() || '{}')
      ;(eingang[u.pathname] ||= []).push(d)
      if (u.pathname === '/sap/konto') { konten[d.mail] = d.pw; return html(kopf('Fertig') + '<p>Ihr Konto wurde erfolgreich erstellt.</p>') }
      if (u.pathname === '/sap/login') return konten[d.mail] && konten[d.mail] === d.pw ? html('', 302, { location: '/sap/form' }) : html(seiten['/sap/login'])
      return html(DANKE)
    }
    return seiten[u.pathname] ? html(seiten[u.pathname]) : html('weg', 404)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${srv.address().port}`, eingang, seiten, zu: () => { srv.close(); srv.closeAllConnections() } }
}

export async function telegram({ chat = 4711, reagiere, alt = [] }) {
  const gesendet = []; let updates = []; let id = 100; let uid = 1
  const jetzt = () => Math.floor(Date.now() / 1000)
  for (const text of alt) updates.push({ update_id: uid++, message: { message_id: ++id, date: jetzt() - 3600, from: { id: chat }, chat: { id: chat }, text } })
  const srv = http.createServer(async (req, res) => {
    const teile = []; for await (const c of req) teile.push(c)
    const typ = req.headers['content-type'] || '', methode = req.url.split('/').pop()
    const d = typ.includes('json') ? JSON.parse(Buffer.concat(teile).toString()) : { datei: true }
    const antworte = (result) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result })) }
    if (methode === 'getMe') return antworte({ username: 'test_bot' })
    if (methode === 'getUpdates') { updates = updates.filter((u) => u.update_id >= d.offset); if (!updates.length) await new Promise((r) => setTimeout(r, 100)); return antworte(updates) }
    if (methode.startsWith('send')) {
      const m = { message_id: ++id, date: jetzt(), chat: { id: chat }, ...d }
      gesendet.push({ methode, ...m })
      const welt = {
        druecke: (daten, von = chat) => updates.push({ update_id: uid++, callback_query: { id: 'q', from: { id: von }, data: daten, message: { message_id: m.message_id, chat: { id: von } } } }),
        schreibe: (text, auf = m.message_id, von = chat) => updates.push({ update_id: uid++, message: { message_id: ++id, date: jetzt(), from: { id: von }, chat: { id: von }, text, reply_to_message: auf ? { message_id: auf } : undefined } }),
      }
      const knopf = (re) => d.reply_markup?.inline_keyboard?.flat().find((k) => re.test(k.text))?.callback_data
      reagiere?.(m, welt, knopf)
      return antworte(m)
    }
    gesendet.push({ methode, ...d }); antworte(true)
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const privat = (text, von) => updates.push({ update_id: uid++, message: { message_id: ++id, from: { id: von }, chat: { id: von, type: 'private' }, text } })
  return { url: `http://127.0.0.1:${srv.address().port}`, privat, gesendet, zu: () => { srv.close(); srv.closeAllConnections() } }
}
