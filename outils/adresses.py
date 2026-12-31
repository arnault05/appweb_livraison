"""Construit les fichiers d'adresses officielles (registre public BeSt, opendata.bosa.be) utilisés par l'app.
Usage : python3 outils/adresses.py <dossier des zips> <dossier de sortie>
Zips : openaddress-bewal.zip, openaddress-bevlg.zip, openaddress-bebru.zip (https://opendata.bosa.be/download/best/…)
Sortie : <cp>.json par code postal livré + index.json (dans quels codes postaux existe chaque rue)."""
import csv, io, zipfile, sys, json, collections, re, unicodedata, math, os
Z = '1300 1301 1310 1325 1330 1331 1332 1340 1341 1342 1348 1390 1435 1457 1490 3040 3090'.split()
T = {'av':'avenue','ave':'avenue','bd':'boulevard','bld':'boulevard','boul':'boulevard','ch':'chaussee','chau':'chaussee','chee':'chaussee','chss':'chaussee','r':'rue','pl':'place','all':'allee','sq':'square','chem':'chemin','st':'saint','ste':'sainte','1er':'ier','premier':'ier','dr':'docteur',
     'deux':'2','trois':'3','quatre':'4','cinq':'5','six':'6','sept':'7','huit':'8','neuf':'9','dix':'10','douze':'12','quatorze':'14','quinze':'15'}
STOP = set('de du des la le les l d et a au aux en'.split())
TYPES = set('avenue rue boulevard chaussee place allee square chemin clos dreve impasse ruelle sentier venelle voie route parc cour quai residence champ passage tienne'.split())
def cle(s):   # même calcul que adrCle() dans l'app
    s = unicodedata.normalize('NFD', re.sub(r'\([^)]*\)', '', s).lower().replace('œ', 'oe'))
    s = ''.join(c for c in s if not '\u0300' <= c <= '\u036f')
    return ' '.join(x for x in (T.get(x, x) for x in re.findall(r'[a-z0-9]+', s)) if x not in STOP)
def nu(k):   # sans le type de voie : « Place Albert Ier » et « Avenue Albert Ier » se confondent aussi
    w = k.split(' '); return ' '.join(w[1:]) if len(w) > 1 and w[0] in TYPES else k
def main(src, out):
    rues = collections.defaultdict(lambda: {'nom': collections.Counter(), 'n': {}})   # (cp, village, clé)
    ou = collections.defaultdict(set)   # nom sans type -> codes postaux (zone + 25 km autour)
    for f in ('bewal', 'bevlg', 'bebru'):
        z = zipfile.ZipFile(os.path.join(src, 'openaddress-%s.zip' % f))
        with z.open(z.namelist()[0]) as h:
            r = csv.reader(io.TextIOWrapper(h, 'utf-8')); e = {k: i for i, k in enumerate(next(r))}
            la, lo, no, cp, pf, pn, mf, mn, sf, sn, st = (e[k] for k in ('EPSG:4326_lat', 'EPSG:4326_lon', 'house_number', 'postcode', 'postname_fr', 'postname_nl', 'municipality_name_fr', 'municipality_name_nl', 'streetname_fr', 'streetname_nl', 'status'))
            vu = set()
            for l in r:
                c = l[cp]; y, x = float(l[la] or 0), float(l[lo] or 0); zone = c in Z
                if not zone and not (50.45 < y < 50.95 and 4.2 < x < 5.05): continue
                noms = [n for n in dict.fromkeys((l[sf], l[sn])) if n]
                for n in noms:
                    if (c, n) not in vu: vu.add((c, n)); ou[nu(cle(n))].add(c)
                    if not zone or l[st] != 'current': continue
                    v = l[pf] or l[pn] or l[mf] or l[mn]; R = rues[(c, v, cle(n))]; R['nom'][n] += 1
                    k = re.sub(r'\s', '', l[no]).upper()
                    if y > 49 and k not in R['n'] or (y > 49 and R['n'][k] is None): R['n'][k] = (round(y * 1e5), round(x * 1e5))
                    elif k not in R['n']: R['n'][k] = None   # adresse sans position dans le registre
    os.makedirs(out, exist_ok=True); index = collections.defaultdict(list)
    for c in Z:
        S = {a: b for a, b in rues.items() if a[0] == c}; P = [q for b in S.values() for q in b['n'].values() if q]
        if not P: raise SystemExit('rien pour ' + c)
        y0, x0 = min(p[0] for p in P), min(p[1] for p in P); J = {}
        for (_, v, k), b in sorted(S.items()):
            nums = ','.join(n + (' %d %d' % (q[0] - y0, q[1] - x0) if q else '') for n, q in sorted(b['n'].items()))
            J.setdefault(k, []).append([b['nom'].most_common(1)[0][0], v, 1 if len(ou[nu(k)]) > 1 else 0, nums]); index[k].append(c + ' ' + v)
        json.dump({'y': y0, 'x': x0, 'r': J}, open(os.path.join(out, c + '.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump(index, open(os.path.join(out, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'), sort_keys=True)
if __name__ == '__main__': main(sys.argv[1], sys.argv[2])
