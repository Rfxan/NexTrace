"""Decide whether two business records describe the same company.

Pure functions with no database access. Every decision is a named rule with the
evidence behind it. Two rules matter most: no single shared detail is ever proof
on its own, and two GSTINs built on different PANs are never merged automatically.
"""
import re
import unicodedata
from difflib import SequenceMatcher
from functools import lru_cache

GENERIC_DOMAINS = {'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.in', 'outlook.com', 'hotmail.com',
                   'live.com', 'rediffmail.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'generic-mail.example'}
LEGAL = {'pvt', 'private', 'p', 'ltd', 'limited', 'llp', 'opc', 'inc', 'corp', 'corporation', 'co', 'company', 'the', 'and', 'india',
         'प्राइवेट', 'प्रा', 'लिमिटेड', 'लि', 'एलएलपी'}
EXPAND = {'engg': 'engineering', 'engrs': 'engineers', 'inds': 'industries', 'ind': 'industries', 'mfg': 'manufacturing',
          'mfrs': 'manufacturers', 'tech': 'technologies', 'techs': 'technologies', 'technology': 'technologies', 'sys': 'systems',
          'system': 'systems', 'elec': 'electronics', 'elecs': 'electronics', 'electronic': 'electronics', 'automations': 'automation',
          'robotic': 'robotics', 'ent': 'enterprises', 'enterprise': 'enterprises', 'intl': 'international', 'svcs': 'services',
          'service': 'services', 'soln': 'solutions', 'solns': 'solutions', 'solution': 'solutions', 'comp': 'components',
          'component': 'components', 'trader': 'traders', 'trading': 'traders', 'drone': 'drones', 'control': 'controls'}
# Words saying nothing about which company this is.
FILLER = {'industries', 'enterprises', 'technologies', 'systems', 'solutions', 'services', 'works', 'group', 'international', 'products', 'associates'}
# Words saying what a company does. Different trades usually mean different companies in one family.
TRADES = {'robotics', 'automation', 'drones', 'electronics', 'engineering', 'controls', 'components', 'traders', 'printing',
          'logistics', 'motors', 'sensors', 'tools', 'machines', 'plastics', 'packaging', 'power', 'instruments', 'aerospace', 'castings'}
# Very common business names in India: the same name says little without more evidence.
COMMON = {'sri', 'shree', 'shri', 'balaji', 'ganesh', 'sai', 'om', 'krishna', 'lakshmi', 'laxmi', 'durga', 'venkateshwara', 'vinayaka',
          'raj', 'royal', 'national', 'bharat', 'new', 'star', 'universal', 'global', 'modern', 'super', 'jai', 'maruti', 'hanuman'}
# Words that tell sister firms apart: Torrent Urja 36 and 39, Ulwe East and Ulwe West.
NUMBERS = {w: str(n) for n, group in enumerate((
    'one first i', 'two second ii', 'three third iii', 'four fourth iv', 'five fifth v', 'six sixth vi', 'seven seventh vii', 'eight eighth viii',
    'nine ninth ix', 'ten tenth x', 'eleven xi', 'twelve xii', 'thirteen xiii', 'fourteen xiv', 'fifteen xv', 'sixteen xvi', 'seventeen xvii',
    'eighteen xviii', 'nineteen xix', 'twenty xx'), 1) for w in group.split()} | {'thirty': '30', 'forty': '40', 'fifty': '50'}
SIDES = {'north', 'south', 'east', 'west', 'central'}
ADDRESS = {'rd': 'road', 'st': 'street', 'ind': 'industrial', 'indl': 'industrial', 'est': 'estate', 'flr': 'floor', 'fl': 'floor',
           'bldg': 'building', 'blk': 'block', 'ph': 'phase', 'sec': 'sector', 'nr': 'near', 'opp': 'opposite', 'no': '', 'number': '',
           'plot': '', 'shop': '', 'unit': '', 'door': ''}
GSTIN = re.compile(r'\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]')
ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
# How strongly each shared detail suggests one company. Combined so that independent
# details add up but never reach certainty. Joining starts at JOIN_AT.
STRENGTH = {'phone': .60, 'mailbox': .60, 'domain': .55, 'address': .50, 'pin': .10}
NAME_STRENGTH = {'same': .50, 'close': .40, 'initials': .30}
GSTIN_STRENGTH = {'same': .90, 'same_pan': .85, 'typo': .45}
JOIN_AT = .80


def plain(value):
    """Drop accents and stray symbols from English letters, and keep Hindi, Tamil and other scripts as they are."""
    kept, other_script = [], False
    for c in unicodedata.normalize('NFKD', value or ''):
        kind = unicodedata.category(c)[0]
        if c.isascii():
            other_script = False
        elif kind == 'L':
            other_script = not unicodedata.name(c, '').startswith('LATIN')
        if c.isascii() or other_script and kind in 'LM':
            kept.append(c)
    return ''.join(kept).lower()


def words(value):
    value = plain(value)
    value = re.sub(r'\bm\s*/\s*s\b\.?', ' ', value)
    value = re.sub(r"'s\b", 's', value)
    value = re.sub(r'[-,(]\s*[a-z ]{3,24}\b(?:branch|office|unit|plant|warehouse)\b\)?\s*$', ' ', value)  # Acme - Pune Branch
    value = re.sub(r'[-,(\s]\s*(?:unit|plant|branch)\s*(?:no\.?)?[\s-]*(?:\d+|[ivx]+)\)?\s*$', ' ', value)  # Acme Unit 2 is a site, not a firm
    value = re.sub(r'\b(?:[a-z]\.){2,}', lambda x: x[0].replace('.', ''), value + ' ')  # K.R. -> kr
    return [EXPAND.get(w, w) for w in re.findall(r'[a-z0-9]+|[^\x00-\x7f]+', value)]


def name_words(value):
    found = [w for w in words(value) if w not in LEGAL and fold(w) not in FOLDED_LEGAL]
    return found or words(value)


@lru_cache(maxsize=50_000)
def fold(word):
    """Reduce common spellings of the same Indian word to one form: Lakshmi and Laxmi."""
    if word in NUMBERS or any(c.isdigit() for c in word):
        return word  # 114 is not 144, and II is not I
    for old, new in (('ksh', 'x'), ('aa', 'a'), ('ee', 'i'), ('oo', 'u'), ('ou', 'u'), ('sh', 's'), ('th', 't'), ('dh', 'd'),
                     ('bh', 'b'), ('kh', 'k'), ('gh', 'g'), ('ph', 'f'), ('jh', 'j'), ('ck', 'k'), ('w', 'v'), ('y', 'i')):
        word = word.replace(old, new)
    word = re.sub(r'(.)\1+', r'\1', word)
    return word[:-1] if len(word) > 4 and word[-1] in 'as' else word


def name_key(value):
    """Spelling-tolerant form of a company name, used for lookup and candidate search."""
    return ''.join(fold(w) for w in name_words(value))


FOLDED_LEGAL = {fold(w) for w in ('pvt', 'private', 'ltd', 'limited', 'company', 'the')}  # so Pwt Ltd is still a legal form
KNOWN = {fold(w): w for w in sorted(FILLER | TRADES)}


@lru_cache(maxsize=50_000)
def name_parts(value):
    # Misspelled trade words still count as trade words: Sistems is Systems.
    found = [KNOWN.get(fold(w), w) for w in name_words(value)]
    trades = frozenset(w for w in found if w in TRADES)
    core = [w for w in found if w not in TRADES and w not in FILLER] or found
    return tuple(found), ''.join(fold(w) for w in core), trades, all(w in COMMON for w in core)


def one_slip(a, b):
    """Same words apart from one swapped, missing or changed letter in a longer word."""
    changed = [(x, y) for x, y in zip(a, b) if x != y]
    if len(a) != len(b) or len(changed) != 1 or min(map(len, changed[0])) < 4:
        return 0
    x, y = changed[0]
    swapped = len(x) == len(y) and sorted(x) == sorted(y) and sum(p != q for p, q in zip(x, y)) == 2
    return .9 if swapped or min(len(x), len(y)) >= 5 and SequenceMatcher(None, x, y).ratio() >= .9 else 0


@lru_cache(maxsize=50_000)
def squeezed(value):
    """A name without spaces, so 'Robotics Work sPvt Ltd' still equals 'Robotics Works Pvt Ltd'."""
    return re.sub(r'(private|pvt)?(limited|ltd)$', '', re.sub(r'[^a-z0-9]', '', plain(value)) if plain(value).isascii() else ''.join(plain(value).split()))


def mark(word):
    """The part of a word that numbers or places a firm among its sisters, or None."""
    return NUMBERS.get(word) or (word if word in SIDES or len(word) == 1 else ' '.join(str(int(n)) for n in re.findall(r'\d+', word)) or None)


def spelled_alike(x, y):
    """Two spellings of one word. Different known words, short words and numbers are never that."""
    if fold(x) == fold(y):
        return True
    if min(len(x), len(y)) < 4 or abs(len(x) - len(y)) > 1 or mark(x) or mark(y) or KNOWN.get(fold(x)) and KNOWN.get(fold(y)):
        return False
    return one_slip((x,), (y,)) > 0 or SequenceMatcher(None, x, y).ratio() >= .8


@lru_cache(maxsize=50_000)
def legal_kind(value):
    found = {fold(w) for w in words(value)}
    return 'llp' if fold('llp') in found else 'company' if found & {fold('limited'), fold('ltd'), fold('pvt')} else None


def unpaired(a, b):
    """Pair up the words of two names. Returns (left over in a, left over in b, pairs only spelled alike)."""
    left, right, slips = [], list(b), 0
    for same in (lambda x, y: fold(x) == fold(y), spelled_alike):
        left, waiting = [], left if same is spelled_alike else list(a)
        for word in waiting:
            other = next((w for w in right if same(word, w)), None)
            if other is None:
                left.append(word)
            else:
                right.remove(other)
                slips += same is spelled_alike
    return left, right, slips


def compare_names(a, b):
    """Return (level, similarity, common). Levels: same, close, initials, related, sister, different.

    Names are compared word by word. One different word is enough to make another company,
    however long the rest is: two firms of one group often share everything but a number.
    """
    if not words(a) or not words(b):  # empty, or nothing but symbols
        return 'unknown', 0.0, False
    words_a, core_a, trades_a, common_a = name_parts(a)
    words_b, core_b, trades_b, common_b = name_parts(b)
    similarity = round(max(SequenceMatcher(None, core_a, core_b).ratio(), one_slip(words_a, words_b)), 4)
    common = common_a and common_b
    for short, long in ((words_a, words_b), (words_b, words_a)):
        if len(long) >= 3 and len(short) == 1 and short[0] == ''.join(w[0] for w in long):
            return 'initials', .6, common
    other_kind = {legal_kind(a), legal_kind(b)} == {'llp', 'company'}  # an LLP and a Pvt Ltd are two firms
    if len(squeezed(a)) >= 8 and squeezed(a) == squeezed(b) and not other_kind:
        return 'same', 1.0, common
    left, right, slips = unpaired(words_a, words_b)
    left, right = ([w for w in side if not any(one_slip((w,), (x,)) for x in LEGAL)] for side in (left, right))  # Indai is India
    if not left and not right:
        level = 'related' if other_kind else 'same' if not slips and core_a == core_b else 'close'
        return level, 1.0 if level == 'same' else min(similarity, .99), common
    marks = [sorted(m for m in map(mark, side) if m) for side in (left, right)]
    if marks[0] != marks[1] and all(marks) and similarity >= .6:
        return 'sister', similarity, common
    if not any(marks) and len(words_a) != len(words_b):  # SriBalaji and Sri Balaji
        joined = [''.join(map(fold, side)) for side in (left, right)]
        if min(map(len, joined)) >= 6 and SequenceMatcher(None, *joined).ratio() >= .85:
            return 'related' if other_kind else 'close', similarity, common
    extra = {KNOWN.get(fold(w), w) for w in left + right}
    if left and right:  # each name has a word the other lacks
        return ('related' if extra <= FILLER | TRADES and similarity >= .8 else 'different'), round(similarity * .6, 4), common
    if extra <= FILLER and not other_kind:
        return 'same', .95, common  # Nirma and Nirma Industries
    shared = set(words_a if right else words_b) - FILLER - TRADES
    return ('related' if shared else 'different'), round(similarity * .6, 4), common


def gstin_checksum(first14):
    total = 0
    for i, char in enumerate(first14):
        product = ALPHABET.index(char) * (2 if i % 2 else 1)
        total += product // 36 + product % 36
    return ALPHABET[(36 - total % 36) % 36]


def gstin_valid(value):
    return bool(value and GSTIN.fullmatch(value) and gstin_checksum(value[:14]) == value[14])


def gstin_relation(a, b):
    """same, same_pan (one legal entity in two states), typo, conflict, or unknown."""
    if not a or not b:
        return 'unknown'
    if a == b:
        return 'same'
    valid = gstin_valid(a), gstin_valid(b)
    if all(valid):
        return 'same_pan' if a[2:12] == b[2:12] else 'conflict'
    # A failed check digit means a typing mistake, so a near miss is not a real disagreement.
    # The PAN inside is compared, because the same slip can meet a GSTIN from another state.
    if any(valid) and len(a) == len(b) == 15 and sum(x != y for x, y in zip(a[2:12], b[2:12])) <= 2:
        return 'typo'
    return 'conflict'


def clean_phone(value):
    digits = re.sub(r'\D', '', value or '')
    for prefix in ('0091', '091', '91', '0'):
        if digits.startswith(prefix) and len(digits) - len(prefix) == 10:
            return digits[len(prefix):]
    return digits


def address_words(value):
    value = re.sub(r'\b([a-z])\.\s?(?=[a-z]\b)', r'\1', (value or '').lower())  # M.G. Road -> mg road
    return frozenset(w for w in (ADDRESS.get(x, x) for x in re.findall(r'[a-z0-9]+', value)) if w and not re.fullmatch(r'\d{6}', w))


def same_address(a, b):
    first, second = address_words(a), address_words(b)
    if len(first) < 2 or len(second) < 2:
        return False
    # Neighbouring units differ only by number, so the numbers must agree.
    numbers = [frozenset(w for w in side if w[0].isdigit()) for side in (first, second)]
    return numbers[0] == numbers[1] and len(first & second) / len(first | second) >= .6


def details(record):
    email = (getattr(record, 'raw_email', None) or '').strip().lower()
    domain = getattr(record, 'domain', None)
    return {'name': getattr(record, 'raw_name', None) or getattr(record, 'normalized_name', None),
            'gstin': getattr(record, 'gstin', None), 'phone': getattr(record, 'phone', None), 'mailbox': email if '@' in email else None,
            'domain': domain if domain and domain not in GENERIC_DOMAINS else None,
            'address': getattr(record, 'raw_address', None), 'pin': getattr(record, 'pin_code', None)}


def decide(a, b, *, trace=None):
    """Compare two records. Returns (confidence, status, reasons)."""
    a, b = details(a), details(b)
    level, similarity, common = compare_names(a['name'], b['name'])
    gstin = gstin_relation(a['gstin'], b['gstin'])
    shared = {key: bool(a[key] and a[key] == b[key]) for key in ('phone', 'mailbox', 'domain', 'pin')}
    shared['address'] = same_address(a['address'], b['address'])
    if shared['mailbox']:
        shared['domain'] = False  # one email address is one piece of evidence, not two
    links = sum(shared[key] for key in ('phone', 'mailbox', 'domain', 'address'))
    named = level in ('same', 'close', 'initials')
    # A dealer can share a brand's name and email while having its own phone and premises.
    elsewhere = bool(a['pin'] and b['pin'] and not shared['pin'])
    other_phone = bool(a['phone'] and b['phone'] and not shared['phone'])
    other_premises = bool(a['address'] and b['address'] and not shared['address'])
    apart = not shared['phone'] and (elsewhere and (other_phone or shared['mailbox'] or shared['domain']) or other_phone and other_premises)

    if gstin == 'conflict':
        status, rule = ('needs_review' if named and links or links >= 2 else 'rejected'), 'Different GSTINs are never joined automatically'
    elif gstin in ('same', 'same_pan'):
        supported = named or links
        status = 'accepted' if supported and level != 'related' or links >= 2 else 'needs_review'
        rule = 'Same GSTIN with a matching name or contact detail' if gstin == 'same' else 'Same PAN inside both GSTINs, so one business in two states'
        if status == 'needs_review':
            rule = 'Same GSTIN but nothing else agrees, so it may be a typing mistake'
    elif level == 'same':
        # One building can hold a whole group, so an address alone needs the very same name.
        needed = 1 + common + apart + (similarity < 1 and links == shared['address'])
        status = 'accepted' if links >= needed else 'needs_review' if links or shared['pin'] or not common else 'rejected'
        rule = ('Same name and a shared contact detail' if status == 'accepted' else
                'Very common business name, so more evidence is needed' if common else
                'Same name, but a different location and no shared phone' if links and apart else 'Same name but no shared contact detail')
    elif named:
        # A matching PIN, or a GSTIN one slip away, completes a single strong detail. An address already contains its PIN.
        backed = links + (links == 1 and level == 'close' and shared['pin'] and not shared['address']) + (gstin == 'typo')
        status = 'accepted' if backed >= 2 + apart else 'needs_review' if links or shared['pin'] else 'rejected'
        rule = 'Similar name and two matching details' if status == 'accepted' else 'Similar name, but not enough shared details'
    elif level == 'sister':
        status, rule = 'rejected', 'Numbered or placed apart, so sister firms and not one company'
    else:
        # A phone, email or website plus the same PIN is worth a question: a buyer's own name, or a renamed company.
        # An address already contains its PIN, so neighbours in one building are not questioned.
        contact = links > shared['address']
        status = 'needs_review' if links >= 2 or links and level == 'related' or contact and shared['pin'] else 'rejected'
        rule = 'Shared contact details but different names' if status == 'needs_review' else 'Not enough in common'

    parts = {'name': NAME_STRENGTH.get(level, 0) * (.5 if common else 1), 'gstin': GSTIN_STRENGTH.get(gstin, 0)}
    parts.update({key: STRENGTH[key] * shared[key] for key in STRENGTH})
    parts = {key: round(value, 4) for key, value in parts.items()}
    doubt = 1.0
    for value in parts.values():
        doubt *= 1 - value
    score = min(.99, 1 - doubt)
    # Details that disagree pull confidence down, so it always agrees with the decision.
    accepted = status == 'accepted'
    factor = (1 if named else .95) if accepted else (.9 if named else .75)
    limit = JOIN_AT if accepted else JOIN_AT - .05
    if trace is not None:
        trace.update(base=score, multiplier=factor, limit=limit, floor=accepted,
                     conflict_cap=.45 if gstin == 'conflict' else None)
    score = (max if accepted else min)(limit, score * factor)
    if gstin == 'conflict':
        score = min(score, .45)
    return round(score, 4), status, {
        'components': parts, 'gstin_conflict': gstin == 'conflict', 'name_similarity': similarity,
        'strong_anchor': status == 'accepted', 'rule': rule, 'name_match': level, 'gstin_match': gstin,
        'common_name': common, 'apart': apart and gstin not in ('same', 'same_pan'), 'shared': [key for key, value in shared.items() if value]}


def blocks(record):
    """Keys two records must share at least one of before they are worth comparing."""
    d = details(record)
    keys = set()
    if d['gstin']:
        keys.add(('gstin', d['gstin']))
        if GSTIN.fullmatch(d['gstin']):
            keys.add(('pan', d['gstin'][2:12]))
    for key in ('phone', 'mailbox', 'domain'):
        if d[key]:
            keys.add((key, d[key]))
    if words(d['name']):
        found, core, _, _ = name_parts(d['name'])
        keys.add(('name', core[:5]))
        keys.add(('initials', ''.join(w[0] for w in found) if len(found) >= 3 else found[0]))
    if d['pin'] and d['address']:
        keys.add(('address', d['pin'], tuple(sorted(w for w in address_words(d['address']) if w[0].isdigit()))))
    return keys
