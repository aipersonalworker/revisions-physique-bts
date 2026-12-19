# Tests

Deux scripts vérifient le site avant une publication. Ils ouvrent `index.html` dans Chromium, sans toucher au site en ligne ni aux fichiers.

```sh
pip install playwright && python -m playwright install chromium
python tests/controle_bts.py index.html
```

```sh
npm i playwright axe-core
node tests/verifs_complementaires.js index.html
```

Lance `npm i` depuis la racine du dépôt (ou depuis `tests/`). Si axe-core est installé ailleurs, indique son chemin : `AXE=/chemin/vers/axe.min.js node tests/verifs_complementaires.js index.html`.

Les deux doivent finir sans « ÉCART ». Si une modification change volontairement un texte, un nombre de questions ou un identifiant, adapte le contrôle concerné en gardant son objectif.
