"""Turn a plain question into filters. Fixed rules and the workspace's own words, no language model.

Nothing is guessed quietly: a corrected spelling, a place with no companies and any word
that was not understood are all handed back, so the page can say so.
"""
import re
from dataclasses import dataclass, field
from difflib import get_close_matches

from nextrace.matching import fold, name_words
from nextrace.pincodes import CITIES, OLD_NAMES, STATES

PHRASES = {
    'plan': {True: 'need a call|needs a call|need a visit|need calling|to call today|to visit today|who should i call|who should i visit|who should i meet|who to call|who to visit|who do i call|who do i visit|whom should i call|whom should i visit|'
                   'what should i do|call list|visit list|plan my day|my day'},
    'stage': {'Ready to buy': 'ready to buy|ready to order|about to buy|about to order|ready|hot|kharidne ko taiyar|kharidane ko taiyar', 'Comparing': 'comparing|shortlisting', 'Planning': 'planning'},
    'status': {('Gone quiet',): 'gone quiet|quiet|inactive|dormant|lapsed|lost|stopped ordering|stopped buying',
               ('Reorder due',): 'reorder due|due to reorder|due for reorder|due for a reorder|late to reorder|reorder|overdue|due', ('Active',): 'active|regular',
               ('Gone quiet', 'Reorder due'): 'at risk|slipping|losing|slowing down'},
    'kind': {'leads': 'never ordered|never bought|never purchased|not ordered yet|not customers yet|havent ordered|hasnt ordered|have not ordered|has not ordered|leads|lead|prospects|prospect|new companies|new customers|new customer|new clients|without orders|without any orders|with no orders|no orders',
             'customers': 'customers|customer|clients|client|accounts|account|buyers|buyer|grahak|grahakaru|grahakon'},
    'signal': {'Hiring': 'hiring|recruiting|job posts|jobs|vacancies', 'Tender': 'won a tender|won tenders|tenders|tender|bids|awards',
               'Import/export': 'importers|importer|importing|imported|imports|import|exporters|exporter|exporting|exported|exports|export',
               'Project': 'projects|project|expanding|expansion|new plant|new factory', 'News': 'in the news|news'},
    'activity': {'add_to_cart': 'in their cart|in the cart|added to cart|abandoned cart|carts|cart', 'quote_request': 'asked for a quote|asked for quotes|quotation|quotations|quotes|quote|rfq',
                 'download': 'downloaded something|downloaded|downloading|downloads', 'enquiry': 'enquiries|enquiry|enquired|inquiry|inquiries', 'any': 'looked at|looking at|looking for|browsing|browsed|viewed|viewing|searched for|searching for|visited our website|on our website'},
    'fit': {'High Priority': 'high priority|strong|best fit', 'Medium Priority': 'medium priority|good fit',
            'Low Priority': 'low priority', 'Limited Evidence': 'limited evidence'},
}
SAYS = {'download': ('downloaded something', 'downloaded details of {}'), 'add_to_cart': ('put something in the cart', 'put {} in the cart'), 'quote_request': ('asked for a quote', 'asked for a quote for {}'),
        'enquiry': ('sent an enquiry', 'sent an enquiry about {}'), 'any': ('visited the website', 'looked at {}')}
BUYING = r' (buy|buys|buying|bought|purchase|purchased|purchases|need|needs|want|wants|using|use|uses|order|orders|ordered) '
BOUGHT = r' (bought|purchased|ordered) '
BUT_NOT = re.compile(r' (?:but|and|who|that|did|do|does|are|is)* ?(?:not|except|excluding|without|other than|outside|dont|didnt|arent)(?: (?:bought|buy|buying|ordered|order|need|any|for|in|from))* ')
# "not hiring", "haven't asked for a quote": the opposite list, never the same one
OPPOSITE = re.compile(r' (?:who |that |which |have |has |did |do |are |is )*(?:not|never|no|without|hasnt|havent|didnt|dont|doesnt|arent|isnt)(?: (?:a|an|any|the|our|in|for|to|on|yet|been|currently|current|ask|asked|sent|send|put|visited|visit|had|have|made|recent))* $')
MOST = r' (top|best|biggest|highest|largest|most) '
QUESTION = r' (who|whom|which|what|where|when|how|show|list|find|give|visit|call|companies|firms|businesses) '
PLACE = r'(?:in|near|around|from|at)'
REGIONS = {'north India': 'Delhi|Haryana|Punjab|Himachal Pradesh|Uttar Pradesh|Uttarakhand|Rajasthan|Jammu and Kashmir|Chandigarh',
           'south India': 'Karnataka|Tamil Nadu|Kerala|Telangana|Andhra Pradesh|Puducherry', 'west India': 'Maharashtra|Gujarat|Goa',
           'east India': 'West Bengal|Odisha|Bihar|Jharkhand|Assam', 'central India': 'Madhya Pradesh|Chhattisgarh'}
NCR = ('Delhi', 'Gurugram', 'Noida', 'Faridabad', 'Ghaziabad')
SHORT = {'TN': 'Tamil Nadu', 'UP': 'Uttar Pradesh', 'MP': 'Madhya Pradesh', 'AP': 'Andhra Pradesh', 'MH': 'Maharashtra', 'KA': 'Karnataka', 'GJ': 'Gujarat', 'WB': 'West Bengal',
         'TS': 'Telangana', 'TG': 'Telangana', 'RJ': 'Rajasthan', 'HR': 'Haryana', 'PB': 'Punjab', 'KL': 'Kerala', 'BLR': 'Bengaluru', 'HYD': 'Hyderabad'}
FILLER = set('a about above address all am an and any anyone are around as at be been best big biggest bring business businesses but buy buying buys bought by call called can company companies '
             'compare contact could did do does doing details done email every everything find firm firms first for from get give gst gstin had has have help highest history how i in info information interested is it its '
             'largest last latest list look made make many me meet meeting month more most much my name near need needs new next number of offer on one open or order ordered orders our out over phone '
             'pin code area pitch please prepare purchase purchased recent recently sell sells send should show some status still tell than thanks that the their them then there these they this to today top '
             'total up us use uses using visit value want wants was we week were what when where which who whom why will with within worth would year you your '
             'aur hai hain ka ke ki ko kaun kon me mein men par se wale sabse'.split())
NUMBER = {'a': 1, 'an': 1, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'six': 6, 'twelve': 12}
DAYS = {'day': 1, 'week': 7, 'fortnight': 14, 'month': 30, 'quarter': 90, 'year': 365}
SPAN = r'(\d{1,3}|a|an|one|two|three|four|six|twelve)? ?(day|week|fortnight|month|quarter|year)s?'
NOT_BOUGHT = re.compile(rf' (?:hasnt|havent|has not|have not|didnt|did not|not|no|without)(?: any| an| placed| been| yet)*(?: orders?| ordered| ordering| bought| buying| purchased)?'
                        rf'(?: anything| any orders?| an order| from us)* (?:in|for|since)(?: over| more than)?(?: the)?(?: last| past)? {SPAN} ')
NOT_LATELY = re.compile(r' (?:hasnt|havent|has not|have not|didnt|did not|not|no|without)(?: (?:been|any|placed|an|order|orders|ordered|ordering|buy|bought|buying|purchased))* (?:recently|lately|recent|latest)(?: orders?)? ')
LATELY = re.compile(rf' (?:in |from |during |within |since )?(?:the )?(?:last|past|this|previous) {SPAN} ')
AMOUNT = re.compile(r' (more than|over|above|at least|greater than|less than|under|below|up to|upto) (?:rs |inr |rupees )?(\d+(?:\.\d+)?) ?(lakhs?|lacs?|l|crores?|cr|k|thousand)?(?: rupees)?(?= )(?! (?:days?|weeks?|months?|years?|orders?) )')
UNIT = {'l': 10**5, 'c': 10**7, 'k': 1000, 't': 1000}


@dataclass
class Words:
    """What this workspace has on record, in its own spelling."""
    cities: set = field(default_factory=set)
    districts: set = field(default_factory=set)
    states: set = field(default_factory=set)
    industries: set = field(default_factory=set)
    categories: set = field(default_factory=set)
    products: list = field(default_factory=list)
    addresses: list = field(default_factory=list)
    names: list = field(default_factory=list)  # (company id, name)


def stem(word):
    """Printers and printing are both 'print'; robots and robotics are both 'robot'."""
    for end in ('ing', 'ers', 'ics', 'er', 'ic', 's'):
        if word.endswith(end) and len(word) - len(end) >= 4:
            return word[:-len(end)]
    return word


def stems(text):
    return tuple(stem(w) for w in re.findall(r'[a-z0-9]+', text.lower()))


def tidy(query):
    # Capitals only: "UP" is a state and "up" is not.
    query = re.sub(r'\b(in|from|near) (?:the )?([A-Z]{2,3})\b', lambda x: f'{x[1]} {SHORT.get(x[2], x[2])}', query)
    query = re.sub(r'(?i)\b(in|from|near) ([a-z]{2,3})(?=\W*$)', lambda x: f'{x[1]} {SHORT.get(x[2].upper(), x[2])}', query)
    query = re.sub(r'(?i)\btamilnadu\b', 'Tamil Nadu', query)
    low = re.sub(r"(?<=\w)['’](?=\w)", '', query.lower())
    low = re.sub(r'(?<=\d),(?=\d)', '', low)
    return ' ' + re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9. ]+', ' ', low).replace('. ', ' ').rstrip('. ')).strip() + ' '


def understand(query, words):
    """Filters, a title and everything the page should admit. None when nothing is recognised."""
    low = tidy(query)
    known = _vocabulary(words)
    endings = {stem(k) for k in known}
    corrected = []
    for word in low.split():
        if len(word) >= 5 and word.isalpha() and word not in known and stem(word) not in endings:
            near = get_close_matches(word, [k for k in known if abs(len(k) - len(word)) <= 1 and k[0] == word[0] and len(k) >= 4], 1, .82)
            if near:
                low = low.replace(f' {word} ', f' {near[0]} ')
                corrected.append((word, near[0]))
    rest, chosen = low, {}

    def cut(found):
        nonlocal rest
        rest = rest[:found.start()] + ' ' + rest[found.end():]

    if found := NOT_BOUGHT.search(rest):
        chosen['quiet_days'] = _span(found[1], found[2])
        chosen['kind'] = 'customers'
        cut(found)
    elif found := NOT_LATELY.search(rest):
        chosen.update(quiet_days=30, kind='customers')
        cut(found)
    elif found := LATELY.search(rest):
        chosen['since_days'] = _span(found[1], found[2])
        cut(found)
    elif found := re.search(r' (recent|recently|lately|latest) ', rest):  # said as 30 days, so nobody has to guess
        chosen['since_days'] = 30
        cut(found)
    elif found := re.search(r' (yesterday|today) ', rest):
        if found[1] == 'yesterday' or re.search(BOUGHT, rest):
            chosen['since_days'] = 1 if found[1] == 'yesterday' else 0
            cut(found)
    if found := AMOUNT.search(rest):
        paise = int(float(found[2]) * (UNIT[found[3][0]] if found[3] else 1) * 100)
        chosen['at_most' if found[1] in ('less than', 'under', 'below', 'up to', 'upto') else 'at_least'] = paise
        cut(found)
    if found := re.search(r' (?:top|best|biggest|largest|first) (\d{1,3}) ', rest):
        chosen['limit'] = max(1, int(found[1]))
        cut(found)

    def take(name, options):
        nonlocal rest
        for phrase, value in sorted(options, key=lambda o: -len(o[0])):
            if (at := rest.find(f' {phrase} ')) >= 0:
                before = rest[:at + 1]
                if name in ('stage', 'status', 'signal', 'activity') and (found := OPPOSITE.search(before)):
                    before = before[:found.start()] + ' '
                    chosen['opposite'] = (*chosen.get('opposite', ()), name)
                rest = before + rest[at + len(phrase) + 2:]
                chosen.setdefault(name, value)
                return True
        return False
    for name, values in PHRASES.items():
        options = [(p, value) for value, phrases in values.items() for p in phrases.split('|')]
        if take(name, options) and name == 'kind':
            while take(name, options):  # "leads" and "customers" may both appear; the first one counts
                pass
    if chosen.get('fit'):
        chosen['kind'] = 'leads'
    if 'since_days' in chosen and re.search(r' new (customers?|clients) ', low):  # "new customers this month" are first orders, not leads
        chosen.update(kind='customers', first=True)
    tail = left_out = ''
    if found := BUT_NOT.search(rest):  # "motors but not sensors", "customers not in Pune"
        left_out = found[0].strip()
        rest, tail = rest[:found.start()] + ' ', ' ' + rest[found.end():]
        tail = tail if tail.strip() else None
    missing = _place(chosen, words, take)

    def take_kind_of(name, values):
        """An industry or a category, whatever its ending."""
        nonlocal rest
        tokens = rest.split()
        parts = [(v, half) for v in sorted(values) if ' and ' in v for half in v.split(' and ')]  # "pumps" is enough for Pumps and valves
        for value, said in [(v, v) for v in sorted(values, key=lambda v: -len(v))] + parts:
            wanted = stems(said)
            for i in range(len(tokens) - len(wanted) + 1):
                if tuple(stem(t) for t in tokens[i:i + len(wanted)]) == wanted:
                    chosen[name] = value
                    rest = ' ' + ' '.join(tokens[:i] + tokens[i + len(wanted):]) + ' '
                    return True
    goods = bool(re.search(BUYING, rest)) or 'activity' in chosen or ' interested in ' in low
    for name, values in (('category', words.categories), ('industry', words.industries))[::1 if goods else -1]:
        if name != 'category' or goods or 'industry' not in chosen:
            take_kind_of(name, values)
    if goods and re.search(BOUGHT, low) and 'category' in chosen:
        chosen['bought'] = True
    if tail:
        kept, rest = rest, tail
        places = [(p.lower(), p) for p in words.cities | words.states] + [(old, new) for old, new in OLD_NAMES.items() if new in words.cities]
        for name, found in (('category', lambda: take_kind_of('without', words.categories)), ('industry', lambda: take_kind_of('without', words.industries)), ('place', lambda: take('without', places))):
            if found():
                chosen['without'] = (name, chosen['without'])
                rest = kept + rest.strip() + ' '
                break
        else:
            rest, left_out = kept, f'{left_out} {tail.strip()}'
            tail = None
    pin = re.search(r' ([1-9]\d{1,5}) ', rest)
    if pin and (len(pin[1]) == 6 or re.search(r' pin| area | near ', low)):
        chosen['pin'] = pin[1]
        cut(pin)
    unknown = [w for w in rest.split() if w not in FILLER]
    extra = [left_out] if tail is None else []  # an exclusion that was not understood is named whole
    if unknown and not missing:
        unknown = _product(chosen, unknown, words)
        if 'product' in chosen and re.search(BOUGHT, low):
            chosen['bought'] = True
    if unknown and not missing and 'cities' not in chosen and 'pin' not in chosen:
        unknown, missing = _locality(chosen, unknown, rest, words)
    unknown += extra
    if not chosen and not missing and not unknown and re.search(MOST, low) and re.search(QUESTION, low):
        chosen['limit'] = 10  # "which company has the highest value"
    if not chosen and not missing:
        return None
    if chosen.get('plan') and len(chosen) > 1:  # "who should I visit in Pune" is a list for Pune
        chosen['plan'] = 'here'
    places = {p.lower(): p for p in words.cities | words.states | {c[0] for c in CITIES.values()}} | OLD_NAMES
    kind = chosen.setdefault('kind', 'any')
    said = kind != 'any' or bool(set(chosen) & {'plan', 'status', 'stage', 'pin', 'quiet_days', 'since_days', 'signal', 'activity', 'at_least', 'at_most', 'limit'})
    said = said or bool(missing) and not unknown  # just "Delhi"
    return {'filters': chosen, 'title': _title(chosen, missing), 'ignored': unknown, 'missing': missing,
            'corrected': [{'typed': a, 'used': places.get(b, b)} for a, b in corrected if not missing or a not in missing.lower()],
            'certain': not unknown and not missing, 'asks': said or bool(re.search(QUESTION, low))}


def mentioned(query, words, loose=False):
    """Companies named inside a longer question, such as 'what should I pitch to Lakshmi Automation'.

    With loose, the other words need not be understood, but at least two words of a name must be there.
    """
    tokens, known, starts = tidy(query).split(), _vocabulary(words) | FILLER, {}
    for company_id, name in words.names:
        parts = tuple(fold(w) for w in name_words(name))
        for n in range(1, len(parts) + 1):
            starts.setdefault(parts[:n], set()).add(company_id)
    left, found = list(tokens), []
    for size in range(min(7, len(tokens)), 1 if loose else 0, -1):
        for i in range(len(tokens) - size + 1):
            part = left[i:i + size]
            if None in part or all(t in known for t in part) or size == 1 and len(part[0]) < 4:
                continue
            if ids := starts.get(tuple(fold(w) for w in name_words(' '.join(part)))):
                found += sorted(ids)
                left[i:i + size] = [None] * size
    others = [t for t in left if t]
    if not found or not loose and not all(t in known for t in others):
        return [], None
    places = {c.lower(): c for c in words.cities} | OLD_NAMES
    return list(dict.fromkeys(found)), next((places[t] for t in others if t in places), None)


def _vocabulary(words):
    found = set(FILLER)
    for values in PHRASES.values():
        for phrases in values.values():
            found |= set(phrases.replace('|', ' ').split())
    for text in (*words.cities, *words.districts, *words.states, *words.industries, *words.categories, *OLD_NAMES, *(c[0] for c in CITIES.values()), *STATES.values(), *words.products):
        found |= set(re.findall(r'[a-z0-9]+', text.lower()))
    return found | {w for r in REGIONS for w in (r.split()[0], r.split()[0] + 'ern')} | {'india', 'zone', 'region', 'ncr'} | set(DAYS) | {d + 's' for d in DAYS} | set(NUMBER) | set('last past previous lakh lakhs crore crores thousand rupees least less under below'.split())


def _span(count, unit):
    return (int(count) if count and count.isdigit() else NUMBER.get(count, 1)) * DAYS[unit]


def _place(chosen, words, take):
    """City, district or state, including Indian ones where nobody is on record. Returns the empty place's name."""
    everywhere = {c[0] for c in CITIES.values()}
    cities = [(c.lower(), c) for c in words.cities | everywhere] + list(OLD_NAMES.items())
    named = []
    while take('city', cities):
        named.append(chosen.pop('city'))
    if named:  # "Pune or Mumbai" lists Pune and says nobody is on record in Mumbai
        if here := list(dict.fromkeys(c for c in named if c in words.cities)):
            chosen['cities'] = here
        empty = [c for c in named if c not in words.cities]
        return ' or '.join(empty) if empty else None
    if take('district', [(d.lower(), d) for d in words.districts]):
        return None
    if take('state', [(s.lower(), s) for s in words.states | set(STATES.values())]):
        return None if chosen['state'] in words.states else chosen.pop('state')
    if take('region', [('ncr', 'NCR')]):
        chosen.pop('region')
        chosen['cities'], chosen['where'] = [c for c in NCR if c in words.cities], 'Delhi NCR'
        return None if chosen['cities'] else 'NCR'
    if take('region', [(f'{side}{end}', name) for name in REGIONS for side in (name.split()[0], name.split()[0] + 'ern') for end in (' india', ' zone', ' region', '')]):
        if set(REGIONS[chosen['region']].split('|')) & words.states:
            return None
        return chosen.pop('region')
    return None


def _product(chosen, unknown, words):
    """'plc controllers' names some products even though it is not a category."""
    wanted = {stem(w) for w in unknown} | (set(stems(chosen['category'])) if 'category' in chosen else set())
    if any(wanted <= set(stems(p)) for p in words.products):
        chosen['product'] = ' '.join(unknown + ([chosen.pop('category').lower()] if 'category' in chosen else []))
        return []
    return unknown


def _locality(chosen, unknown, rest, words):
    """'near Peenya' is found in the addresses; a place found nowhere is named instead of ignored."""
    for found in re.finditer(rf' {PLACE} ((?:[a-z0-9.]+ ?)+)', rest):
        after = []
        for word in found[1].split():
            if word not in unknown:
                break
            after.append(word)
        for n in range(len(after), 0, -1):
            phrase = ' '.join(after[:n])
            if any(f' {phrase} ' in tidy(a) for a in words.addresses):
                chosen['area'] = phrase.title()
                return [w for w in unknown if w not in after[:n]], None
        if after and len(''.join(after)) > 2:
            return [w for w in unknown if w not in after], ' '.join(after).title()
    return unknown, None


def _money(paise):
    rupees = paise / 100
    for size, name in ((10**7, 'crore'), (10**5, 'lakh')):
        if rupees >= size:
            return f'₹{rupees / size:g} {name}'
    return f'₹{rupees:,.0f}'


def _title(f, missing):
    if f.get('plan') is True:
        return 'Who to contact today'
    noun = {'leads': 'Leads', 'customers': 'Customers', 'any': 'Companies'}[f['kind']]
    where = f.get('area') or f.get('where') or ' and '.join(f.get('cities', ())) or f.get('district') or f.get('state') or f.get('region') or missing
    head = f"Top {f['limit']} {noun.lower()}" if 'limit' in f else noun
    head += (f" near {where}" if 'area' in f else f' in {where}' if where else '') + (f" near PIN {f['pin']}" if 'pin' in f else '')
    status = ' or '.join(s if i == 0 else s.lower() for i, s in enumerate(f.get('status', ())))
    goods = f.get('product') or f.get('category', '').lower()
    since = f.get('since_days')
    no = lambda name, text: f"{ {'activity': 'have not', 'signal': 'no'}.get(name, 'not')} {text if name in ('activity', 'signal') else text.lower()}" if name in f.get('opposite', ()) else text
    extra = [f.get('industry'), status and no('status', status), f.get('stage') and no('stage', f['stage']), f['fit'] if 'fit' in f else None,
             no('activity', SAYS[f['activity']][bool(goods)].format(goods)) if 'activity' in f else f"{'bought' if since is not None or 'bought' in f else 'interested in'} {goods}" if goods else None,
             (f"not in {f['without'][1]}" if f['without'][0] == 'place' else f"not {f['without'][1].lower()}") if 'without' in f else None,
             no('signal', 'current news' if f['signal'] == 'News' else f"current {f['signal'].lower()} news") if 'signal' in f else None,
             f"no order in {f['quiet_days']} days" if 'quiet_days' in f else None,
             f"{'first order ' if 'first' in f else '' if goods or 'activity' in f or 'signal' in f else 'ordered '}{('today', 'since yesterday')[since] if since < 2 else f'in the last {since} days'}" if since is not None else None,
             f"worth at least {_money(f['at_least'])}" if 'at_least' in f else None, f"worth at most {_money(f['at_most'])}" if 'at_most' in f else None]
    return ', '.join([head, *(x for x in extra if x)])
