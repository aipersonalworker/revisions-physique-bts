// Vérifications complémentaires à controle_bts.py : labos, mise en page, recherche, clavier, contrôle, stockage, axe-core.
// Usage : npm i playwright axe-core, puis node tests/verifs_complementaires.js index.html
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const file = path.resolve(process.argv[2]);
const AXE = fs.readFileSync(process.env.AXE || require.resolve('axe-core/axe.min.js', { paths: [__dirname, path.join(__dirname, 'axe')] }), 'utf8');
const BASE = 'https://revision.test/revisions-physique-bts/';
const res = [];
const check = (name, ok, detail) => { res.push(ok); console.log((ok ? 'OK   ' : 'ÉCART') + '  ' + name + ' | ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))); };

(async () => {
  const browser = await chromium.launch();
  const mk = async (opts = {}) => {
    const ctx = await browser.newContext({ locale: 'fr-FR', viewport: { width: 390, height: 844 }, ...opts }); ctx.setDefaultTimeout(5000);
    await ctx.route('**/*', r => r.request().url().startsWith(BASE) ? r.fulfill({ path: file, contentType: 'text/html' }) : r.abort());
    return ctx;
  };
  const errs = [];
  const open = async (ctx, frag = '') => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errs.push(m.text()) });
    await p.goto(BASE + frag); await p.waitForSelector('.lf', { state: 'attached' }); return p;
  };
  const raf = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const setS = async (p, vals) => { for (const [k, v] of Object.entries(vals)) await p.$eval('#s_' + k, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })) }, String(v)); await raf(p); };
  const lab = async (p, id) => { await p.evaluate(id => location.hash = id, id); await p.click('#tLab'); await p.waitForSelector('.lab canvas'); await raf(p); };

  // 1. Tous les onglets et labos, sans erreur, avec et sans mouvement réduit
  for (const rm of ['reduce', 'no-preference']) {
    const ctx = await mk({ reducedMotion: rm }); const p = await open(ctx);
    const ids = await p.$$eval('.lf', l => l.map(e => e.dataset.c));
    for (const id of ids) { await p.evaluate(id => location.hash = id, id); for (const t of ['fiche', 'formules', 'docs', 'qcm']) await p.click(`[data-t="${t}"]`); if (await p.isVisible('#tLab')) { await p.click('#tLab'); await p.waitForTimeout(rm === 'reduce' ? 30 : 250) } }
    await p.click('#nExam'); await p.click('#exAll'); await p.click('#exGo'); await p.waitForTimeout(50);
    await ctx.close();
  }
  check('Aucune erreur JS (16 fiches, 4 onglets, 8 labos, 2 modes)', errs.length === 0, errs.slice(0, 3));

  // 2. Mutations au repos (b5, e1) et dessin réactif au curseur
  {
    const ctx = await mk({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce' }); const p = await open(ctx);
    for (const id of ['b5', 'e1', 'a2', 'b1', 'c2']) {
      await lab(p, id); await p.waitForTimeout(300);
      const n = await p.evaluate(() => new Promise(r => { let n = 0; const o = new MutationObserver(m => n += m.length); o.observe(document.querySelector('.ctl'), { childList: true, subtree: true, characterData: true }); setTimeout(() => { o.disconnect(); r(n) }, 1000) }));
      check(`Mutations au repos en ${id} (1 s, mouvement réduit)`, n === 0, n + ' mutations');
    }
    await lab(p, 'e1');
    const before = await p.$eval('.lab canvas', c => c.toDataURL()); const t0 = await p.innerText('#oR');
    await setS(p, { t: 150 }); await p.waitForTimeout(100);
    const after = await p.$eval('.lab canvas', c => c.toDataURL()); const t1 = await p.innerText('#oR');
    check('e1 : texte et dessin suivent le curseur', before !== after && t0 !== t1, `${t0} → ${t1}`);
    await ctx.close();
  }
  {
    const ctx = await mk({ reducedMotion: 'no-preference' }); const p = await open(ctx, '#a2');
    await p.evaluate(() => { const o = window.requestAnimationFrame.bind(window); window.__n = 0; window.requestAnimationFrame = f => { window.__n++; return o(f) } });
    for (let i = 0; i < 10; i++) { await p.click('#tLab'); await p.click('[data-t="fiche"]') } await p.click('#tLab');
    await p.waitForTimeout(500); const a = await p.evaluate(() => window.__n); await p.waitForTimeout(1000); const b = await p.evaluate(() => window.__n);
    const fps = b - a; // boucles du labo + oscilloscope + fond
    await p.click('[data-t="fiche"]'); await p.waitForTimeout(300); const c = await p.evaluate(() => window.__n); await p.waitForTimeout(1000); const d = await p.evaluate(() => window.__n);
    check('Une seule simulation active après 10 changements d\'onglet', fps - (d - c) < 75 && fps - (d - c) > 30, `rAF/s avec labo ${fps}, sans labo ${d - c}`);
    await ctx.close();
  }

  // 3. Valeurs numériques des labos
  {
    const ctx = await mk({ reducedMotion: 'reduce' }); const p = await open(ctx);
    await lab(p, 'a2');
    for (const [U, R, P] of [[0, 100, '0 W'], [12, 100, '1,44 W'], [0.5, 200, '1,25 mW']]) { await setS(p, { U, R }); const v = await p.innerText('#oP'); check(`a2 ${U} V, ${R} Ω`, v === P, v) }
    await lab(p, 'a3');
    await setS(p, { M: 10, m: -10, a: 0.5 }); let v = await p.innerText('#oF'); check('a3 ±10 V à 50 %', v === '1 · alternatif', v);
    await setS(p, { M: 5, m: -10, a: 0.65 }); v = await p.innerText('#oE'); check('a3 U efficace 7,16 V', v === '7,16 V', v);
    await lab(p, 'a4');
    for (const [N, txt] of [[1, '1'], [2, '1, 3'], [3, '1, 3, 5'], [15, '1, 3, 5 … 29']]) { await setS(p, { N }); v = await p.innerText('#oR'); check(`a4 N = ${N}`, v === txt, v) }
    await lab(p, 'c2'); await setS(p, { m: 73, v: 1.2, r: 0.3 });
    v = [await p.innerText('#oF'), await p.innerText('#oC'), await p.innerText('#oW'), await p.innerText('#oP')];
    check('c2 73 kg, 0,30 m, 1,2 m/s', v[0] === '715,4 N' && v[1] === '214,62 N·m' && v[2].startsWith('4 rad/s') && v[3] === '858,48 W', v);
    await lab(p, 'b5');
    for (const E of [100, 800, 1000]) {
      await setS(p, { E }); const max = +await p.$eval('#s_u', e => e.max); await setS(p, { u: max });
      const P = await p.innerText('#oP'), lbl = await p.innerText('#v_u'); await setS(p, { u: 0 }); const P0 = await p.innerText('#oP');
      check(`b5 ${E} W/m² : à vide et en court-circuit P = 0`, P === '0 W' && P0 === '0 W' && /à vide/.test(lbl), `${lbl}, P vide ${P}, P cc ${P0}, max curseur ${max}`);
    }
    // XP du défi b5 : une fois par éclairement, et seulement après une action sur U
    await setS(p, { E: 800 });
    const xp = async () => p.evaluate(() => JSON.parse(localStorage.getItem('pa-bts-v1') || '{}').xp || 0);
    const um = await p.evaluate(() => { const a = 1.9, I0 = 9 / (Math.exp(37 / a) - 1), I = u => Math.max(0, 9 * .8 - I0 * (Math.exp(u / a) - 1)); let b = 0, U = 0; for (let q = 0; q < 37; q += .1) { const x = q * I(q); if (x > b) { b = x; U = q } } return Math.round(U * 10) / 10 });
    const x0 = await xp(); await setS(p, { u: um }); await p.waitForTimeout(50); const x1 = await xp();
    for (const E of [850, 800, 850, 800]) { await setS(p, { E }); await p.waitForTimeout(1100) }
    const x2 = await xp();
    check('b5 : XP au MPP puis aucun gain sans toucher U', x1 - x0 === 10 && x2 === x1, `${x0} → ${x1} → ${x2}`);
    await ctx.close();
  }

  // 4. Mise en page : débordement des titres de la carte avec et sans 100 %
  for (const best of [false, true]) {
    const ctx = await mk(); const p = await open(ctx);
    if (best) { await p.evaluate(() => { const b = {}; document.querySelectorAll('.lf').forEach(e => b[e.dataset.c] = 100); localStorage.setItem('pa-bts-v1', JSON.stringify({ xp: 0, best: b })) }); await p.reload(); await p.waitForSelector('.lf') }
    for (const w of [320, 390, 941, 1024, 1199, 1200, 1280, 1440]) {
      await p.setViewportSize({ width: w, height: 900 }); await raf(p);
      const o = await p.evaluate(() => [[...document.querySelectorAll('.lf .t')].filter(e => e.scrollWidth > e.clientWidth + 1).length, document.documentElement.scrollWidth > innerWidth + 1]);
      check(`Carte ${w} px ${best ? 'records à 100 %' : 'profil vierge'}`, o[0] === 0 && !o[1], `${o[0]} débordements, défilement horizontal ${o[1]}`);
    }
    await ctx.close();
  }
  {
    const ctx = await mk(); const p = await open(ctx, '#a2');
    const o = await p.evaluate(() => { const t = document.querySelector('.tabs'); const b = [...t.querySelectorAll('[role=tab]')].filter(x => !x.hidden); return { over: b.some(x => x.getBoundingClientRect().right > t.getBoundingClientRect().right + 1), rows: new Set(b.map(x => Math.round(x.getBoundingClientRect().top))).size, header: Math.round(document.querySelector('#top').getBoundingClientRect().height) } });
    check('Onglets à 390 px visibles sans défilement', !o.over && o.rows <= 2, o);
    check('En-tête compact à 390 px', o.header <= 190, o.header + ' px');
    const order = await p.evaluate(() => { location.hash = ''; return new Promise(r => setTimeout(() => r([...document.querySelectorAll('.lf')].map(e => e.dataset.c).join(' ')), 50)) });
    check('Ordre de lecture de la carte = ordre du bouton suivant', order.startsWith('a1 a2 a3 a4 a5 b1'), order);
    await p.evaluate(() => location.hash = 'a5'); await p.waitForTimeout(50); check('Chapitre suivant après a5', await p.$eval('#cNext', e => e.dataset.c) === 'b1', await p.innerText('#cNext'));
    // Clavier sur les onglets
    await p.focus('#tFiche'); await p.keyboard.press('ArrowRight'); let s = await p.evaluate(() => [document.activeElement.id, document.activeElement.getAttribute('aria-selected')]);
    await p.keyboard.press('End'); const e = await p.evaluate(() => document.activeElement.id); await p.keyboard.press('Home'); const h = await p.evaluate(() => document.activeElement.id);
    const stops = await p.$$eval('.tabs [role=tab]', l => l.filter(x => x.tabIndex === 0).length);
    check('Onglets : flèches, Début, Fin, un seul arrêt de tabulation', s[0] === 'tForm' && s[1] === 'true' && e === 'tQcm' && h === 'tFiche' && stops === 1, { s, e, h, stops });
    // Recherche
    const q = async t => { await p.fill('#q', t); return p.evaluate(() => [document.querySelector('#sresN').textContent, document.querySelectorAll('#sresL a').length]) };
    const pairs = [['electricite', 'électricité'], ['énergie', 'energie'], ["loi d’Ohm", "loi d'ohm"]];
    for (const [a, b] of pairs) { const x = await q(a), y = await q(b); check(`Recherche « ${a} » = « ${b} »`, x[1] === y[1] && x[1] > 0, `${x[0]} / ${y[0]}`) }
    let r = await q('Pt100'); const vis = await p.evaluate(() => { const a = document.querySelector('#sresL a'); return a && a.getBoundingClientRect().bottom < innerHeight });
    check('Recherche « Pt100 » visible sans défiler, sans quitter le chapitre', r[1] === 1 && vis && await p.isVisible('#vChap'), r[0]);
    r = await q('zzzz'); check('Recherche « zzzz » : aucun résultat annoncé', r[0] === 'Aucun résultat', r[0]);
    await p.fill('#q', 'Pt100'); await p.press('#q', 'Enter'); await p.waitForTimeout(50);
    check('Entrée ouvre le résultat unique', await p.evaluate(() => location.hash) === '#e1' && await p.inputValue('#q') === '', await p.evaluate(() => location.hash));
    await p.fill('#q', 'ohm'); await p.press('#q', 'Escape'); check('Échap efface la recherche', await p.inputValue('#q') === '' && await p.isHidden('#sres'), '');
    await ctx.close();
  }

  // 5. Contrôle équilibré, chapitres faibles, contrôle en cours conservé
  {
    const ctx = await mk({ reducedMotion: 'reduce' }); const p = await open(ctx, '#controle');
    let all = 0;
    for (let k = 0; k < 20; k++) {
      await p.evaluate(() => { const b = document.querySelectorAll('#pick input'); b.forEach(x => x.checked = true); document.querySelector('#exN').value = '20'; document.querySelector('#exPick').dispatchEvent(new Event('change')) });
      await p.click('#exGo');
      // lit les chapitres tirés via la question affichée et l'état interne exposé par le texte « Question i / n · titre »
      const titles = await p.evaluate(async () => { const run = document.querySelector('#exRun'), seen = new Set(); for (let i = 0; i < 20; i++) { seen.add(run.querySelector('.qn').textContent.split(' · ')[1]); run.querySelector('.ch button').click(); run.querySelector('#qNext').click() } return seen.size });
      if (titles === 16) all++;
      await p.click('#qNew');
    }
    check('Tirage équilibré : 20 questions couvrent les 16 chapitres', all === 20, `${all} / 20 tirages`);
    await p.evaluate(() => { document.querySelectorAll('#pick input').forEach(x => x.checked = x.value === 'a1'); document.querySelector('#exPick').dispatchEvent(new Event('change')) });
    check('Effectif annoncé avant le départ', /7 questions disponibles/.test(await p.innerText('#exInfo')), await p.innerText('#exInfo'));
    await p.evaluate(() => { document.querySelector('#exN').value = '10'; document.querySelectorAll('#pick input').forEach(x => x.checked = true); document.querySelector('#exPick').dispatchEvent(new Event('change')) });
    check('Couverture partielle annoncée (10 pour 16)', /6 chapitres ne seront pas évalués/.test(await p.innerText('#exInfo')), await p.innerText('#exInfo'));
    // a1 seul à 7/7 → plus coché dans « Mes chapitres faibles »
    await p.evaluate(() => localStorage.removeItem('pa-bts-v1')); await p.reload(); await p.waitForSelector('#pick input');
    await p.evaluate(() => { document.querySelectorAll('#pick input').forEach(x => x.checked = x.value === 'a1'); document.querySelector('#exN').value = '0' });
    await p.click('#exGo');
    const data = await p.evaluate(() => JSON.parse(document.querySelector('#seed').textContent).chapitres);
    const ans = {}; for (const c of Object.values(data)) for (const q of c.qcm) ans[q.q] = q.b;
    for (let i = 0; i < 7; i++) { const q = await p.$eval('#exRun .qq', e => e.textContent); await p.click(`#exRun [data-k="${ans[q]}"]`); await p.click('#exRun #qNext') }
    const rows = await p.innerText('#exRun .rows'); await p.click('#qNew'); await p.click('#exWeak');
    const a1 = await p.$eval('#pick input[value=a1]', e => e.checked), n = await p.$$eval('#pick input:checked', l => l.length);
    check('Contrôle a1 à 7/7 : a1 n\'est plus « faible »', !a1 && n === 15, `a1 coché ${a1}, ${n} cochés ; bilan « ${rows.replace(/\n/g, ' ')} »`);
    // Contrôle en cours conservé quand on revient par le bouton Contrôle
    await p.click('#exAll'); await p.click('#exGo'); await p.click('#exRun .ch button'); await p.click('#exRun #qNext');
    const q2 = await p.$eval('#exRun .qn', e => e.textContent); await p.click('#nMap'); await p.click('#nExam');
    check('Contrôle en cours conservé après un aller-retour', await p.$eval('#exRun .qn', e => e.textContent) === q2, q2);
    await ctx.close();
  }

  // 6. QCM : reprise après consultation de la fiche, pas de recrédit
  {
    const ctx = await mk({ reducedMotion: 'reduce' }); const p = await open(ctx, '#a1');
    await p.click('#cQuiz'); await p.click('.ch button'); const x0 = await p.evaluate(() => JSON.parse(localStorage.getItem('pa-bts-v1') || '{}').xp || 0);
    await p.click('[data-t="fiche"]'); await p.click('[data-t="qcm"]'); await p.click('#cQuiz');
    const st = await p.evaluate(() => [document.querySelector('.qn').textContent, document.querySelectorAll('.ch button:disabled').length, !!document.querySelector('#qNext')]);
    const x1 = await p.evaluate(() => JSON.parse(localStorage.getItem('pa-bts-v1') || '{}').xp || 0);
    check('QCM repris après la fiche, réponse conservée, aucun recrédit', st[0] === 'Question 1 / 7' && st[1] === 4 && st[2] && x0 === x1, { st, x0, x1 });
    // QCM parfait : +50 annoncé et crédité ; imparfait : pas de bonus
    await p.click('[data-restart]'); await p.click('[data-restart]');
    const data = await p.evaluate(() => JSON.parse(document.querySelector('#seed').textContent).chapitres.a1.qcm);
    const ans = Object.fromEntries(data.map(q => [q.q, q.b]));
    const before = await p.evaluate(() => JSON.parse(localStorage.getItem('pa-bts-v1') || '{}').xp || 0);
    for (let i = 0; i < 7; i++) { const q = await p.$eval('.qq', e => e.textContent); await p.click(`[data-k="${ans[q]}"]`); await p.click('#qNext') }
    const txt = await p.innerText('.quiz'), after = await p.evaluate(() => JSON.parse(localStorage.getItem('pa-bts-v1')).xp);
    const exp = 7 * 10 + 5 * 5 + 50; // série ≥ 3 : +5 à partir de la 3e
    check('QCM parfait : bonus de 50 crédité et affiché', after - before === exp && /\+50 XP bonus/.test(txt) && txt.includes(`+${exp} XP gagnés`), `gain ${after - before}, attendu ${exp}`);
    check('Focus sur le titre du bilan', await p.evaluate(() => document.activeElement.textContent) === 'Résultat', '');
    // Contrôle : « Refaire mes erreurs » puis « Recommencer ce contrôle » redonne un contrôle normal, avec bonus
    const play = async (bad) => { for (let i = 0; await p.$('#exRun .qq'); i++) { const q = await p.$eval('#exRun .qq', e => e.textContent); await p.click(`#exRun [data-k="${i === 0 && bad ? (ans[q] + 1) % 4 : ans[q]}"]`); await p.click('#exRun #qNext') } };
    await p.click('#nExam'); await p.check('#pick input[value="a1"]'); await p.selectOption('#exN', '0'); await p.click('#exGo');
    await play(true); await p.click('#exRun #qErr'); await play(false); await p.click('#exRun #qAgain'); await play(false);
    const t2 = await p.innerText('#exRun');
    check('Contrôle recommencé après une reprise d\'erreurs : bonus et record', /\+50 XP bonus/.test(t2) && !/reprise d'erreurs/.test(t2), t2.split('\n').slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 7. Stockage indisponible, retour navigateur, rechargement direct
  {
    const ctx = await mk(); await ctx.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('refusé', 'SecurityError') } }) });
    const p = await open(ctx, '#a2');
    const m = await p.innerText('#msg'); await p.click('[data-t="qcm"]'); await p.click('.ch button'); await p.waitForTimeout(50);
    check('Stockage indisponible : cours chargés, avertissement, jeu en mémoire', await p.isVisible('#vChap') && /temporaires/.test(m), m);
    await ctx.close();
    const c2 = await mk(); const q = await open(c2, '#a2'); await q.evaluate(() => location.hash = 'controle'); await q.waitForTimeout(50); await q.goBack(); await q.waitForTimeout(50);
    const t = await q.innerText('#cTitle'); await q.reload(); await q.waitForSelector('#vChap:not([hidden])');
    check('#a2, #controle, retour et rechargement', t === 'Lois générales en courant continu' && await q.innerText('#cTitle') === t, t);
    await q.goto(BASE + '#inconnu'); await q.waitForTimeout(300);
    check('Fragment inconnu : retour à la carte', await q.isVisible('#vMap') && await q.evaluate(() => location.hash) === '', await q.evaluate(() => location.hash));
    await c2.close();
  }

  // 8. axe-core : contraste et ARIA sur la carte, une fiche, les formules, un QCM, un labo, le contrôle
  {
    const ctx = await mk({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }); const p = await open(ctx);
    const views = [['carte', async () => { }], ['b2 fiche', async () => { await p.evaluate(() => location.hash = 'b2') }], ['a2 formules cartes', async () => { await p.evaluate(() => location.hash = 'a2'); await p.click('[data-t=formules]'); await p.click('#fHide') }],
    ['a2 labo', async () => { await p.click('#tLab') }], ['a2 QCM répondu', async () => { await p.click('[data-t=qcm]'); await p.click('.ch button') }], ['b5 documents', async () => { await p.evaluate(() => location.hash = 'b5'); await p.click('[data-t=docs]') }],
    ['contrôle', async () => { await p.click('#nExam') }]];
    for (const [n, go] of views) {
      await go(); await p.waitForTimeout(100); await p.addScriptTag({ content: AXE });
      const v = await p.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map(x => `${x.id} ×${x.nodes.length}: ${x.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ')}`));
      check(`axe ${n}`, v.length === 0, v);
    }
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${res.filter(Boolean).length} réussites, ${res.filter(x => !x).length} écarts sur ${res.length}.`);
  process.exit(res.every(Boolean) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2) });
