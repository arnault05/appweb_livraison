#!/usr/bin/env python3
"""Publie la version TEST (v2-test/) vers la version officielle (v2/).

- retire les blocs <!--TEST-ONLY--> ... <!--/TEST-ONLY--> (bandeau orange, réglages séparés) ;
- remplace le bloc // ==CONFIG== ... // ==/CONFIG== par la config officielle (base de production) ;
- remet le nom « Sushi Drive » ; copie aussi sw.js et logos/ ;
- écrit version.txt (v2 et v2-test) pour la mise à jour automatique de l'app.
Usage : python3 outils/publier.py   (depuis la racine du dépôt)
"""
import hashlib, re, shutil, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, DST = ROOT / 'v2-test', ROOT / 'v2'

PROD_CONFIG = """const SUPABASE_URL = 'https://leqxkzbbnmgbvsehwxax.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxlcXhremJibm1nYnZzZWh3eGF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjY2NDQsImV4cCI6MjExMTYwMjY0NH0.l0tbnGSgR9H3I33MtTRu3-HOiN-T3CnPpEgnPlqxoWY'; // clé anon : publique par conception
const WEBHOOK = 'https://arnault.app.n8n.cloud/webhook/sushi-ticket';
"""

s = (SRC / 'index.html').read_text(encoding='utf-8')
s, n1 = re.subn(r'<!--TEST-ONLY-->.*?<!--/TEST-ONLY-->\n', '', s, flags=re.S)
s, n2 = re.subn(r'// ==CONFIG==.*?// ==/CONFIG==\n', lambda m: PROD_CONFIG, s, flags=re.S)
assert n1 == 1 and n2 == 1, 'marqueurs TEST-ONLY / CONFIG introuvables'
s = s.replace('content="SD Test"', 'content="Sushi Drive"').replace('<title>Sushi Drive TEST</title>', '<title>Sushi Drive</title>')
assert 'szurpjzerljdmljqogfz' not in s, 'la config de test est encore présente'
assert "localStorage.setItem('v2_code'" not in s, 'le code d\'équipe test est encore présent'
(DST / 'index.html').write_text(s, encoding='utf-8')
shutil.copy(SRC / 'sw.js', DST / 'sw.js')
shutil.copytree(SRC / 'logos', DST / 'logos', dirs_exist_ok=True)
# empreinte de la version : l'app la relit toutes les 2 min et se recharge quand elle change (sushidrive.be n'envoie pas d'ETag)
for d in (SRC, DST):
    (d / 'version.txt').write_text(hashlib.sha256((d / 'index.html').read_bytes()).hexdigest()[:16] + '\n', encoding='utf-8')
print('Publié : v2-test -> v2')
