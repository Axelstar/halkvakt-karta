#!/usr/bin/env python3
"""Bygger assets/orter-sok.json: orterna som sökrutorna på startsidan och livekartan hittar.

Platserna kommer ur Wikidata (CC0): tätorter, småorter, byar, stadsdelar, flygplatser och skidorter med namn och läge.
SCB:s tätorter 2023 (CC0, Halkvakts data/orter/tatorter.json) ger befolkningen, som ordnar träffarna.

Livekartan flyttar sig till ortens läge. Startsidan öppnar en sida: ortssidorna visar läget inom 30 km från sin egen punkt
(LS_NARA_KM i Halkvakts publish/lanssidor.ts).
  1. Kommunens sida, om orten ligger inom 30 km från den.
  2. Annars närmaste ortssida inom 30 km.
  3. Annars livekartan vid ortens punkt. En ort långt bort får alltså aldrig en annan orts läge.

Filen: {"sidor": [[slug, namn, centralort, lon, lat], ...], "orter": "namn|lon,lat|sida|kommun\\n..."}, störst först. Sida och kommun är
nummer i sidor: tom sida betyder livekartan, och tom kommun att den är samma som sidan.

Kör från repots rot:  python3 verktyg/ortsok.py <Halkvakts rot> [--platser fil.json]
--platser läser en sparad hämtning, eller sparar den nya där när filen inte finns.
"""
import csv, io, json, math, os, re, sys, time, unicodedata, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NARA_KM = 30
# Platstyperna i Wikidata (flygplatser med linjetrafik, stadsdel, förort, småstad, tätort, skidanläggning, småort, grannskap,
# samhälle, by, bosättning), och vikten som ordnar en ort utan SCB:s befolkning bland träffarna.
TYPER = {'Q94993988': 50000, 'Q2983893': 3000, 'Q188509': 3000, 'Q3957': 1000, 'Q12813115': 300, 'Q130003': 250, 'Q14839548': 100,
         'Q123705': 90, 'Q532': 50, 'Q5084': 50, 'Q486972': 40}


def wikidata(q):
    # Vid tidsgränsen svarar tjänsten 200 med ett avhugget svar och ett felmeddelande sist. Då saknar en rad sitt läge.
    # Det avhuggna svaret ligger kvar i tjänstens mellanlager, så varje försök får en egen kommentar i frågan.
    for _ in range(4):
        r = urllib.request.Request('https://query.wikidata.org/sparql', data=urllib.parse.urlencode({'query': f'{q} #{time.time_ns()}'}).encode(),
                                   headers={'Accept': 'text/csv', 'User-Agent': 'ortlista/1.0'})
        try:
            rader = list(csv.DictReader(io.StringIO(urllib.request.urlopen(r, timeout=90).read().decode('utf-8'))))
            if rader and all(x['c'] for x in rader):
                lagen = [(x, re.match(r'Point\(([-\d.]+) ([-\d.]+)\)', x['c'])) for x in rader]
                return [(x['x'], x['l'], round(float(m[1]), 3), round(float(m[2]), 3)) for x, m in lagen if m]
        except OSError:
            pass
        time.sleep(5)
    sys.exit('Wikidata gav inget helt svar')


def platser_ur_wikidata():
    def fraga(typ):
        return wikidata(f'SELECT ?x ?l ?c WHERE {{ ?x wdt:P31 wd:{typ}; wdt:P17 wd:Q34; wdt:P625 ?c; rdfs:label ?l. '
                        'FILTER(LANG(?l)="sv") FILTER NOT EXISTS { ?x wdt:P576 ?slut } }')
    ut = {}
    with ThreadPoolExecutor(4) as ex:
        for typ, rader in zip(TYPER, ex.map(fraga, TYPER)):
            for x, namn, lon, lat in rader:
                p = ut.setdefault(x, [namn, lon, lat, 0])
                p[3] = max(p[3], TYPER[typ])
    return sorted(ut.values())


def km(a, b):
    r = math.radians
    x = math.sin(r(b[1] - a[1]) / 2) ** 2 + math.cos(r(a[1])) * math.cos(r(b[1])) * math.sin(r(b[0] - a[0]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


def inne(p, ringar):
    svar = False
    for ring in ringar:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
                svar = not svar
    return svar


norm = lambda t: ''.join(c for c in unicodedata.normalize('NFD', t) if not '\u0300' <= c <= '\u036f').lower().strip()
las = lambda *d: json.load(open(os.path.join(*d), encoding='utf-8'))

arg = sys.argv[1:]
spar = arg[arg.index('--platser') + 1] if '--platser' in arg else None
if spar and os.path.exists(spar):
    platser = las(spar)
else:
    platser = platser_ur_wikidata()
    if spar:
        json.dump(platser, open(spar, 'w', encoding='utf-8'), ensure_ascii=False)
kommuner = las(arg[0], 'data', 'kommuner', 'kommuner.json')['kommuner']
tatorter = las(arg[0], 'data', 'orter', 'tatorter.json')['orter']

# Ortssidorna: länkarna på startsidan (blocket hv:lankar), och sidans egen punkt.
html = open(os.path.join(ROT, 'index.html'), encoding='utf-8').read()
block = html[html.index('<!-- hv:lankar -->'):html.index('<!-- /hv:lankar -->')]
sidor = []
for slug, attr, namn in re.findall(r'<a href="ort/([^"/]+)/"([^>]*)>([^<]+)</a>', block):
    m = re.search(r'punkt=([\d.]+),([\d.]+)', open(os.path.join(ROT, 'ort', slug, 'index.html'), encoding='utf-8').read())
    if not m:
        sys.exit(f'ort/{slug}/ saknar punkt')
    alias = re.search(r'data-alias="([^"]+)"', attr)
    sidor.append({'slug': slug, 'namn': namn, 'egna': {norm(namn)} | ({norm(alias[1])} if alias else set()), 'alias': alias[1] if alias else '', 'p': (float(m[1]), float(m[2]))})
kommunsida = {k['n']: next((i for i, s in enumerate(sidor) if s['namn'] == ('Visby' if k['n'] == 'Gotland' else k['n'])), None) for k in kommuner}
if None in kommunsida.values():
    sys.exit('kommuner utan ortssida: ' + ', '.join(k for k, v in kommunsida.items() if v is None))
lador = [(k['n'], min(x for r in k['p'] for x, _ in r), max(x for r in k['p'] for x, _ in r), min(y for r in k['p'] for _, y in r),
          max(y for r in k['p'] for _, y in r), k['p']) for k in kommuner]


def kommun(p):
    return next((n for n, x0, x1, y0, y1, r in lador if x0 <= p[0] <= x1 and y0 <= p[1] <= y1 and inne(p, r)), None)


def delar(namn):
    """"Nabbo, Gräddö och Rävsnäs" är tre orter. "björke, boke och fure" är inga egna namn."""
    return [d.strip() for d in re.split(r', | och |/', namn) if d.strip()[:1].isupper()]


folk, hela = {}, {}
for namn, k, antal in tatorter:
    for d in delar(namn):
        folk[(d, k)] = max(antal, folk.get((d, k), 0))
        hela[(d, k)] = namn

narmast = lambda p: min(range(len(sidor)), key=lambda i: km(p, sidor[i]['p']))
ut, hittade = {}, set()


def lagg(namn, lon, lat, vikt):
    namn = namn.replace(' Airport', ' flygplats')
    p = (lon, lat)
    k = kommun(p)
    hem = kommunsida[k] if k else narmast(p)
    mal = hem if km(p, sidor[hem]['p']) <= NARA_KM else narmast(p)
    if km(p, sidor[mal]['p']) > NARA_KM:
        mal = None
    # "Lundby, Borås" och "Hamra, Ärla socken" är Wikidatas sätt att skilja lika namn åt.
    for d in (delar(namn) if ' och ' in namn else [namn.split(',')[0].strip()]):
        hittade.add((norm(d), k))
        if any(norm(d) in s['egna'] and km(p, s['p']) <= NARA_KM for s in sidor):
            continue        # orten har en egen sida
        v = folk.get((d, k), vikt)
        if (d, hem) not in ut or v > ut[(d, hem)][0]:
            ut[(d, hem)] = (v, d, f'{lon:.2f},{lat:.2f}', '' if mal is None else str(mal), '' if hem == mal else str(hem))


for plats in platser:
    lagg(*plats)
saknade = lambda: sorted({(d, k) for d, k in folk if (norm(d), k) not in hittade and norm(d) not in sidor[kommunsida[k]]['egna']})
# Tätorter som bara finns under ett sidonamn (Åsarne heter Åsarna) eller som del av ett längre namn (Trunnerup, Bleckstorp och Rögla).
fragade = saknade()
namnen = ' '.join(f'"{n}"@sv' for n in sorted({n for x in fragade for n in (x[0], hela[x])}))
lagen = wikidata(f'SELECT DISTINCT ?x ?l ?c WHERE {{ VALUES ?l {{ {namnen} }} ?x rdfs:label|skos:altLabel ?l; wdt:P17 wd:Q34; wdt:P625 ?c }}')
for d, k in fragade:
    traff = next((x for n in (d, hela[(d, k)]) for x in lagen if x[1] == n and kommun(x[2:]) == k), None)
    if traff:
        lagg(d, *traff[2:], folk[(d, k)])
saknas = saknade()

rader = sorted(ut.values(), key=lambda r: (-r[0], r[1], r[2]))
data = {'kalla': 'Wikidata (CC0) och SCB, tätorter 2023 (CC0)', 'sidor': [[s['slug'], s['namn'], s['alias'], *s['p']] for s in sidor],
        'orter': '\n'.join('|'.join(r[1:]) for r in rader)}
fil = os.path.join(ROT, 'assets', 'orter-sok.json')
with open(fil + '.tmp', 'w', encoding='utf-8', newline='\n') as f:
    json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
os.replace(fil + '.tmp', fil)
kartan = sum(not r[3] for r in rader)
print(f'{len(rader)} orter: {len(rader) - kartan} till en ortssida, {kartan} till livekartan. {os.path.getsize(fil)} byte')
if saknas:
    print(f'{len(saknas)} av SCB:s tätortsnamn finns inte i Wikidata och är inte med:', ', '.join(f'{d} ({k})' for d, k in saknas))
