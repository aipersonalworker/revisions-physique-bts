#!/usr/bin/env python3
"""Vérifications de régression du site Physique appliquée BTS ET.

Usage : python controle_bts.py chemin/vers/index.html
Dépendance : playwright pour Python et Chromium (fourni par Playwright ou local).
Un profil éphémère, sans requête vers le site public. Les vérifications ciblent
les sélecteurs et données du commit 5a43a06. Adapter si le DOM évolue.
Code 0 si tous les contrôles passent, 1 si un écart est observé.
"""
import argparse
import json
import mimetypes
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

BASE = "https://revision.test/revisions-physique-bts/"
KEY = "pa-bts-v1"


def run(browser, index):
    checks = []

    def check(code, name, ok, detail):
        print(f"{'OK' if ok else 'ÉCART':5}  {code}  {name} | {detail}")
        checks.append(bool(ok))

    def local(route):
        address = route.request.url
        if not address.startswith(BASE):
            route.abort()
            return
        relative = unquote(urlsplit(address).path[len(urlsplit(BASE).path):])
        target = (index.parent / relative).resolve() if relative else index
        if (target.is_relative_to(index.parent) and target.is_file()
                and target.suffix.lower() in {'.html', '.css', '.js', '.mjs', '.json', '.svg', '.woff2', '.png'}):
            route.fulfill(path=target, content_type=mimetypes.guess_type(str(target))[0])
        else:
            route.abort()

    ctx = browser.new_context(locale="fr-FR", viewport={"width": 390, "height": 844},
                              reduced_motion="reduce", service_workers="block")
    ctx.route("**/*", local)
    ctx.set_default_timeout(3500)

    def visit(fragment=""):
        page = ctx.new_page()
        page.goto(BASE + fragment)
        page.wait_for_selector(".lf", state="attached")
        return page

    def click(page, selector):
        page.locator(selector).evaluate("e => e.click()")

    def get_progress(page):
        return page.evaluate("k => JSON.parse(localStorage.getItem(k)) || {}", KEY)

    def reset():
        page = ctx.pages[0]
        page.evaluate("k => localStorage.removeItem(k)", KEY)
        for tab in list(ctx.pages):
            tab.close()

    def start_lab(name):
        lab = visit("#" + name)
        click(lab, "#tLab")
        lab.wait_for_selector(".lab canvas")
        return lab

    def adjust(page, **values):
        for key, value in values.items():
            page.locator("#s_" + key).evaluate("""(el,value) => {
                el.value = value;
                el.dispatchEvent(new Event('input',{bubbles:true}));
                el.dispatchEvent(new Event('change',{bubbles:true}));
            }""", str(value))
        page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")

    p = visit()
    data = json.loads(p.locator("#seed").text_content())["chapitres"]
    items = [q for c in data.values() for q in c["qcm"]]
    answers = {q["q"]: q["b"] for q in items}
    counts = (p.locator(".lf").count(), len(items),
              sum(len(c["formules"]) for c in data.values()),
              sum(len(c["docs"]) for c in data.values()),
              p.locator(".lf .lb").count())
    check("T01", "Chapitres, questions, cartes, références, labos",
          counts == (16, 130, 99, 72, 8), counts)
    valid = all(len(q["c"]) == len(set(q["c"])) == 4 and all(s.strip() for s in q["c"])
                and 0 <= q["b"] < 4 and q["e"].strip() for q in items)
    check("T02", "Structure des questions et clés uniques", valid and len(answers) == len(items),
          f"{len(answers)} énoncés distincts")
    refs = [f"{k}/Q{i}" for k, c in data.items() for i, q in enumerate(c["qcm"], 1)
            if re.search(r"^Même (charge|mobile|treuil)|cela prend", q["q"], re.I)]
    check("T03", "Cinq renvois connus à un énoncé antérieur retirés", not refs, refs)

    def hits(text):
        p.fill("#q", text)
        p.wait_for_timeout(350)
        return p.evaluate("""() => [...document.querySelectorAll('.lf.hit')]
                                 .map(e=>e.dataset.c).sort()""")

    a, b = hits("energie"), hits("énergie")
    check("T04", "Recherche avec et sans accent", a == b and len(a) >= 8, f"{a} / {b}")
    p.fill("#q", "")
    for w in [941, 1024]:
        p.set_viewport_size({"width": w, "height": 900})
        p.evaluate("document.fonts.ready.then(()=>true)")
        overflow = p.evaluate("""() => [...document.querySelectorAll('.lf .t')]
            .filter(e=>e.scrollWidth>e.clientWidth+1).length""")
        check("T05" if w == 941 else "T06", f"Titres à {w} px", overflow == 0,
              f"{overflow} blocs de texte débordent")
    p = visit("#a2")
    click(p, '[data-t="docs"]')
    message = p.locator("#cBody").inner_text()
    check("T07", "Consigne adaptée au site public", "mode Modifier" not in message, message.splitlines()[0])
    click(p, '[data-t="formules"]')
    click(p, '#fHide')
    snapshot = p.locator(".flip").first.aria_snapshot()
    formula = data["a2"]["formules"][0][1]
    check("T08", "Réponse masquée dans le nom accessible de la carte", formula not in snapshot, snapshot)

    def answer(page, correct=True):
        question = page.locator(".quiz:visible .qq").text_content()
        key = answers[question]
        if not correct:
            key = (key + 1) % 4
        click(page, f'.quiz:visible [data-k="{key}"]')
        click(page, ".quiz:visible #qNext")

    reset()
    p = visit("#a1")
    click(p, "#cQuiz")
    answer(p)
    focus = p.evaluate("document.activeElement.tagName")
    check("T09", "Focus après Question suivante", focus != "BODY", focus)
    prev = p.locator(".qq").inner_text()
    click(p, '[data-t="qcm"]')
    check("T10", "Second clic sur QCM sans perte", p.locator(".qq").inner_text() == prev,
          p.locator(".qn").first.inner_text())

    reset()
    p = visit("#a1")
    other = visit("#a2")
    click(p, "#cQuiz")
    for number in range(len(data["a1"]["qcm"])):
        answer(p, number != 0)
    click(p, "#qErr")
    xp0 = get_progress(p)["xp"]
    answer(p)
    s = p.locator(".quiz").inner_text()
    xp1 = get_progress(p)["xp"]
    check("T11", "Reprise parfaite sans bonus annoncé à tort", xp1 - xp0 == 10 and "+50 XP" not in s,
          f"gain réel {xp1-xp0} XP, mention +50 XP = {'+50 XP' in s}")
    click(other, "#cQuiz")
    answer(other)
    other.wait_for_timeout(200)
    state = get_progress(other)
    check("T12", "Conservation du record et des XP entre onglets",
          state.get("best", {}).get("a1") == 86 and state.get("xp") == xp1 + 10, state)

    reset()
    p = visit("#controle")
    click(p, "#exAll")
    p.select_option("#exN", "0")
    click(p, "#exGo")
    seen = p.evaluate("""answers => {
        const run = document.querySelector('#exRun'), seen = new Set();
        for (let i=0; i<Object.keys(answers).length; i++) {
            const q = run.querySelector('.qq')?.textContent;
            if (!(q in answers)) break;
            seen.add(q);
            run.querySelector('[data-k="'+answers[q]+'"]').click();
            run.querySelector('#qNext').click();
        }
        return seen.size;
    }""", answers)
    result = p.locator("#exRun .score").inner_text()
    check("T13", "Toutes les réponses du corrigé reconnues",
          seen == len(items) and result == f"{len(items)} / {len(items)}", result)
    reset()

    p = start_lab("a2")
    adjust(p, U=0.5, R=200)
    power = p.inner_text("#oP")
    check("T14", "Résistance sous 0,5 V et 200 Ω", bool(re.search(r"1[,.]25\s*mW|0[,.]00125\s*W", power)), power)
    p.close()
    p = start_lab("a3")
    adjust(p, M=5, m=-10, a=0.65)
    nature = p.inner_text("#oF")
    check("T15", "Moyenne non nulle", "non alternatif" in nature.lower(), p.inner_text("#oM")+" / "+nature)
    adjust(p, M=0, m=0)
    nature = p.inner_text("#oF")
    check("T16", "Facteur de crête du signal nul", bool(re.search("indéfini|non défini|non applicable", nature, re.I)), nature)
    p.close()
    p = start_lab("a4")
    adjust(p, N=1)
    ranks = p.inner_text("#oR")
    check("T17", "Fondamental seul", re.findall(r"\d+", ranks) == ["1"], ranks)
    p.close()
    p = start_lab("c2")
    adjust(p, m=73)
    mass = p.input_value("#s_m")
    check("T18", "Masse du treuil réglable sur 73 kg", float(mass) == 73, mass+" kg")
    p.close()
    p = start_lab("b1")
    adjust(p, mu=0.005)
    lo = p.inner_text("#v_mu")
    adjust(p, mu=0.010)
    hi = p.inner_text("#v_mu")
    check("T19", "Pas de frottement visible", lo != hi, f"{lo} / {hi}")

    reset()
    p = visit()
    p.evaluate("k => localStorage.setItem(k, JSON.stringify({xp:100}))", KEY)
    p.reload()
    p.wait_for_timeout(250)
    check("T20", "Ancienne progression sans best", p.locator(".lf").count() == 16 and "100 XP" in p.inner_text("#xpt"),
          f"{p.locator('.lf').count()} chapitres")
    reset()
    p = ctx.new_page()
    p.goto(BASE + "#%")
    p.wait_for_timeout(250)
    check("T21", "Fragment d’URL mal formé", p.locator(".lf").count() == 16, f"{p.locator('.lf').count()} chapitres")
    ctx.close()
    print(f"\n{sum(checks)} réussites, {len(checks)-sum(checks)} écarts sur {len(checks)} contrôles.")
    return int(not all(checks))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("index", type=Path)
    parser.add_argument("--chromium", help="Chemin facultatif de l’exécutable Chromium")
    args = parser.parse_args()
    if not args.index.is_file():
        parser.error("Indiquer le fichier index.html local.")
    with sync_playwright() as pw:
        exe = args.chromium or shutil.which("chromium") or shutil.which("google-chrome")
        browser = pw.chromium.launch(executable_path=exe)
        try:
            sys.exit(run(browser, args.index.resolve()))
        finally:
            browser.close()
