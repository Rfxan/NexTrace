"""Labelled, deliberately messy business records for testing identity matching.

All companies are invented. PANs use an entity letter (X) that is never issued, so
no GSTIN here can belong to a real business. Each set has its own seed and name list.
Rules were adjusted on 'tuning' and 'first_test' only. After each round they were frozen
and scored on a set not used before: 'second_test', 'third_test', 'fourth_test', 'fifth_test', then 'test'.
None of those was used for adjusting, but all hold the same kinds of situation. That is their limit: they
missed a serious flaw with sister firms, which benchmark/real_names.py found on real company names.
"""
import csv
import random

from nextrace.matching import gstin_checksum

NAMES = {
    'tuning': ['Kaveri', 'Meru', 'Tungabhadra', 'Ashoka', 'Vikram', 'Nandini', 'Sahyadri', 'Chetana', 'Garuda', 'Malhar', 'Indus', 'Pragati',
               'Shakti', 'Vayu', 'Tejas', 'Akash', 'Dhruva', 'Himalaya', 'Konark', 'Satpura', 'Jyothi', 'Varuna', 'Arjuna', 'Gomati'],
    'test': ['Alaknanda', 'Bhilangana', 'Chinnar', 'Doyang', 'Elephanta', 'Falguni', 'Ghaggar', 'Hasdeo', 'Ibrahimi', 'Jayamangali', 'Kabini', 'Luni',
             'Musi', 'Noyyal', 'Olakkal', 'Payaswini', 'Rapti', 'Shimsha', 'Tawa', 'Ulhas', 'Vashishti', 'Waitarna', 'Yagachi', 'Zemu',
             'Arkavathi', 'Banas', 'Chitravathi', 'Dudhganga', 'Kunderu', 'Moyar', 'Pennar', 'Sharavathi'],
    'fifth_test': ['Anasuya', 'Barakar', 'Chaliyar', 'Dibang', 'Ettina', 'Feni', 'Gomukh', 'Haveri', 'Indumati', 'Jogini', 'Koyna', 'Lakhya',
                   'Mahananda', 'Nubra', 'Ojaswi', 'Pranhita', 'Ranganadi', 'Subansiri', 'Tirna', 'Umiam', 'Vamsadhara', 'Wardha', 'Yamini', 'Zeliang',
                   'Bharathapuzha', 'Chambal', 'Dhansiri', 'Kopili', 'Manimala', 'Pamba', 'Sutlej', 'Tambraparni'],
    'fourth_test': ['Achala', 'Betwa', 'Charmadi', 'Damodar', 'Ekadanta', 'Fateh', 'Gandaki', 'Hiranya', 'Indrayani', 'Jayanti', 'Kaustubh', 'Lohagad',
             'Malaprabha', 'Nethravathi', 'Orchha', 'Penganga', 'Raigad', 'Sabarmati', 'Tarangini', 'Uttara', 'Vedavathi', 'Wainganga', 'Yagna', 'Zenana',
             'Bhargavi', 'Chandragiri', 'Dakshina', 'Ghataprabha', 'Kumudvathi', 'Moolah', 'Shalmala', 'Vrishabha'],
    'third_test': ['Adyar', 'Bilva', 'Chinmaya', 'Deodar', 'Eshwari', 'Falgu', 'Girnar', 'Hampi', 'Iravati', 'Jaladhi', 'Kanchan', 'Lohit',
             'Madhura', 'Neelima', 'Omkara', 'Palash', 'Rushikulya', 'Samudra', 'Teesta', 'Urmila', 'Vasudha', 'Warna', 'Yogini', 'Zuari',
             'Brahmagiri', 'Chitrakoot', 'Gayatri', 'Kalpana', 'Netravati', 'Parijata', 'Sindhura', 'Torana'],
    'second_test': ['Vaigai', 'Shyamala', 'Bhadra', 'Chandrika', 'Thungabadra', 'Yamuna', 'Dhanush', 'Kshemankari', 'Pavithra', 'Aadhya', 'Mithila', 'Ujjwal',
             'Sharada', 'Indrani', 'Bhuvana', 'Vindhya', 'Gautami', 'Nakshatra', 'Hemavathi', 'Kailash', 'Saraswathi', 'Amrutha', 'Periyar', 'Jhelum',
             'Tapti', 'Vaibhav', 'Ganga', 'Srinidhi', 'Manjira', 'Ravindra', 'Kedar', 'Oorja'],
    'first_test': ['Narmada', 'Lakshya', 'Bhavani', 'Chaitanya', 'Vishwakarma', 'Godavari', 'Prithvi', 'Suryodaya', 'Aravali', 'Nilgiri', 'Yashoda', 'Keshava',
             'Mahanadi', 'Shravana', 'Udaygiri', 'Rohini', 'Bhaskara', 'Swathi', 'Kshitij', 'Panchajanya', 'Devgiri', 'Agastya', 'Ojas', 'Trishul',
             'Vaishali', 'Harsha', 'Ekalavya', 'Pushpak', 'Triveni', 'Zanskar', 'Mandakini', 'Phalguni']}
TRADE = ['Robotics', 'Automation', 'Drones', 'Electronics', 'Engineering', 'Controls', 'Components', 'Instruments', 'Machines', 'Motors']
EXTRA = ['Systems', 'Industries', 'Technologies', 'Solutions', 'Works', '']
COMMON = ['Sri Balaji', 'Shree Ganesh', 'Om Sai', 'New Bharat', 'Jai Hanuman', 'Royal Star']
CITIES = [('29', '560058', 'Peenya Industrial Area'), ('29', '560100', 'Electronic City Phase 1'), ('27', '411026', 'Bhosari MIDC'), ('27', '400093', 'Andheri East MIDC'),
          ('33', '600058', 'Ambattur Industrial Estate'), ('33', '641021', 'SIDCO Industrial Estate'), ('24', '382445', 'Vatva GIDC'), ('36', '500072', 'Kukatpally'),
          ('07', '110020', 'Okhla Phase 2'), ('06', '122016', 'Udyog Vihar Phase 4'), ('19', '700091', 'Salt Lake Sector 5'), ('08', '302013', 'Vishwakarma Industrial Area')]
SPELLING = [('ksh', 'x'), ('sh', 's'), ('th', 't'), ('bh', 'b'), ('v', 'w'), ('ee', 'i'), ('aa', 'a'), ('dh', 'd'), ('ph', 'f'), ('y', 'i')]
SHORT = {'Engineering': 'Engg', 'Industries': 'Inds.', 'Technologies': 'Tech', 'Systems': 'Sys', 'Electronics': 'Elec', 'Components': 'Comp', 'Solutions': 'Soln'}
FIELDS = ['key', 'company', 'case', 'name', 'gstin', 'email', 'phone', 'address', 'pin']


class Maker:
    def __init__(self, split, size, seed):
        self.r = random.Random(seed)
        self.names, self.size = NAMES[split], size
        self.rows, self.count, self.used, self.sites = [], 0, set(), set()

    def gstin(self, state, pan=None):
        letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
        pan = pan or ''.join(self.r.choices(letters, k=3)) + 'X' + self.r.choice(letters) + f'{self.r.randrange(10 ** 4):04d}' + self.r.choice(letters)
        first = f'{state}{pan}1Z'
        return first + gstin_checksum(first)

    def phone(self):
        return '9' + ''.join(self.r.choices('0123456789', k=9))

    def address(self, area):
        return f"{self.r.choice(['Plot', 'No.', 'Shop'])} {self.r.randrange(1, 480)}, {self.r.choice(['1st', '2nd', '3rd', '4th', '7th'])} {self.r.choice(['Main', 'Cross'])} Road, {area}"

    def company(self, core=None, trade=None):
        while True:
            c, t, x = core or self.r.choice(self.names), trade or self.r.choice(TRADE), self.r.choice(EXTRA)
            if core or (c, t) not in self.used:
                break
            if len(self.used) > len(self.names) * 9:
                raise ValueError('Not enough distinct names for this size')
        self.used.add((c, t))
        self.count += 1
        state, pin, area = self.r.choice(CITIES)
        words = [c, t] + ([x] if x else [])
        site = ''.join(words[:2]).lower().replace(' ', '')
        site += str(self.count) if site in self.sites else ''  # every company has its own domain
        self.sites.add(site)
        return {'id': f'C{self.count:03d}', 'words': words, 'core': c, 'trade': t, 'state': state, 'gstin': self.gstin(state), 'phone': self.phone(),
                'email': f'accounts@{site}.example', 'site': site, 'address': self.address(area), 'pin': pin}

    def add(self, c, case, **changes):
        row = {'name': ' '.join(c['words']) + ' Pvt Ltd', 'gstin': c['gstin'], 'email': c['email'], 'phone': c['phone'], 'address': c['address'], 'pin': c['pin']}
        row.update(changes)
        self.rows.append({'key': f'R{len(self.rows) + 1:04d}', 'company': c['id'], 'case': case, **{k: row[k] or '' for k in FIELDS[3:]}})

    def misspell(self, text):
        options = [(a, b) for a, b in SPELLING if a in text.lower()]
        low = text.lower()
        for a, b in self.r.sample(options, min(2, len(options))):
            low = low.replace(a, b)
        return low.title()

    def typo(self, text):
        i = self.r.randrange(2, len(text) - 1)
        return text[:i] + text[i + 1] + text[i] + text[i + 2:]

    # Same company, written differently ---------------------------------------------------------
    def legal_form(self, c): self.add(c, 'Legal form differs', name='M/s ' + ' '.join(c['words']) + ' Private Limited', gstin='', email='', address='')
    def spelling(self, c): self.add(c, 'Indian spelling variant', name=self.misspell(' '.join(c['words'])), gstin='', email='')
    def short(self, c): self.add(c, 'Shortened words', name=' '.join(SHORT.get(w, w) for w in c['words']), gstin='', phone='', address='')
    def initials(self, c):
        self.add(c, 'Initials only', name=''.join(w[0] + '.' for w in (c['words'] + ['Systems'])[:3]) if len(c['words']) == 3 else ' '.join(c['words']), gstin='', email='')
    def two_states(self, c):
        state, pin, area = self.r.choice([x for x in CITIES if x[0] != c['state']])
        self.add(c, 'Second state GSTIN', gstin=self.gstin(state, c['gstin'][2:12]), phone=self.phone(), email='', address=self.address(area), pin=pin)
    def gmail_order(self, c): self.add(c, 'Ordered with personal Gmail', name=' '.join(c['words'][:2]), gstin='', email=f"{c['core'].lower().replace(' ', '')}.{self.r.randrange(100)}@gmail.com", address='')
    def gstin_typo(self, c):
        g, i = c['gstin'], self.r.randrange(7, 11)
        self.add(c, 'GSTIN typed wrong', gstin=g[:i] + str((int(g[i]) + self.r.randrange(1, 9)) % 10) + g[i + 1:], email='', address='')
    def trade_name(self, c): self.add(c, 'Trade name differs', name=f"{self.r.choice('ABCDGHJKMNPRST')}{self.r.choice('KMPRSV')} {self.r.choice(['Traders', 'Sales', 'Agencies'])}", email='', address='')
    def moved(self, c):
        state, pin, area = self.r.choice([x for x in CITIES if x[0] == c['state']])
        self.add(c, 'Moved and changed phone', phone=self.phone(), email='', address=self.address(area), pin=pin)
    def name_typo(self, c): self.add(c, 'Typing mistake in name', name=self.typo(c['words'][0]) + ' ' + ' '.join(c['words'][1:]), gstin='', address='')
    def many_sites(self, c):
        state, pin, area = self.r.choice(CITIES)
        self.add(c, 'Different delivery address', gstin='', email='', phone='+91 ' + c['phone'][:5] + ' ' + c['phone'][5:], address=self.address(area), pin=pin)
    def thin(self, c): self.add(c, 'Name and PIN only', gstin='', email='', phone='', address='')
    def buyer_name(self, c): self.add(c, "Buyer's own name on order", name=self.r.choice(['Rakesh Kumar', 'Anita Rao', 'Suresh Patil', 'Meena Iyer']), gstin='', email='')
    def renamed(self, c): self.add(c, 'Company renamed', name=f"{self.r.choice(self.names)}{self.r.choice(['tek', 'nova', 'edge'])} {c['trade']}", gstin='', phone='')

    # Different companies that look alike --------------------------------------------------------
    def sister(self, c):
        d = self.company(c['core'], self.r.choice([t for t in TRADE if t != c['trade']]))
        self.add(d, 'Sister company, shared office', phone=c['phone'], address=c['address'], pin=c['pin'], gstin=self.gstin(c['state']))
    def sister_thin(self, c):
        d = self.company(c['core'], self.r.choice([t for t in TRADE if t != c['trade']]))
        self.add(d, 'Sister company, no GSTIN', phone=c['phone'], address=c['address'], pin=c['pin'], gstin='', email='')
    def same_name(self, c):
        d = self.company(c['core'], c['trade'])
        d['words'] = c['words']
        self.add(d, 'Same name, another city')
    def accountant(self, c):
        d = self.company()
        self.add(d, "Shared accountant's phone and email", phone=c['phone'], email=c['email'], gstin='')
    def neighbour(self, c):
        d = self.company()
        self.add(d, 'Shared building', address=c['address'], pin=c['pin'], gstin='')
    def wrong_gstin(self, c):
        d = self.company()
        self.add(d, "Someone else's GSTIN typed in", gstin=c['gstin'])
    def dealer(self, c):
        d = self.company(c['core'], c['trade'])
        d['words'] = c['words']
        self.add(d, 'Dealer using the brand name and email', email=c['email'], gstin='')
    def common(self):
        core, trade = self.r.choice(COMMON), self.r.choice(TRADE[:4])
        for _ in range(3):
            d = self.company(core, trade)
            d['words'] = [core, trade]
            self.add(d, 'Very common name', gstin='' if self.r.random() < .5 else d['gstin'])

    # Harder situations, not in 'tuning' --------------------------------------------
    def branch(self, c): self.add(c, 'Branch name added', name=f"{' '.join(c['words'])} - {self.r.choice(['Pune', 'Hosur', 'Noida'])} Branch", gstin='', email='', phone=self.phone())
    def reordered(self, c): self.add(c, 'Words reordered', name=' '.join(reversed(c['words'])), gstin='', email='')
    def twin(self, c):
        d = self.company(c['core'], c['trade'])
        self.add(d, 'Family firm, same trade and phone', name=f"{c['core']} {c['trade']} {self.r.choice(['Agencies', 'Sons', 'Distributors'])}", phone=c['phone'], address=c['address'], pin=c['pin'], email='', gstin='')
    def old_phone(self, c):
        d = self.company()
        self.add(d, 'Phone number passed to another firm', phone=c['phone'], gstin='', email='')

    def roughen(self, row):
        """Pile a second or third mistake on top of the first one."""
        for _ in range(self.r.choice([1, 1, 2])):
            slip = self.r.choice(['spelling', 'typo', 'lose phone', 'lose email', 'phone digit', 'lose address', 'caps'])
            if slip == 'spelling':
                row['name'] = self.misspell(row['name'])
            elif slip == 'typo' and len(row['name']) > 6:
                row['name'] = self.typo(row['name'])
            elif slip == 'phone digit' and row['phone']:
                i = self.r.randrange(4, len(row['phone']))
                row['phone'] = row['phone'][:i] + self.r.choice('0123456789') + row['phone'][i + 1:]
            elif slip == 'caps':
                row['name'] = row['name'].upper()
            elif slip.startswith('lose'):
                row[slip.split()[1]] = ''

    def build(self, harder=False):
        same = [self.legal_form, self.spelling, self.short, self.initials, self.two_states, self.gmail_order, self.gstin_typo, self.trade_name,
                self.moved, self.name_typo, self.many_sites, self.thin, self.buyer_name, self.renamed]
        unlike = [self.sister, self.sister_thin, self.same_name, self.accountant, self.neighbour, self.wrong_gstin, self.dealer]
        if harder:
            same, unlike = same + [self.branch, self.reordered], unlike + [self.twin, self.old_phone]
        for i in range(self.size):
            c = self.company()
            self.add(c, 'Main record')
            for k in range(3):
                same[(i * 3 + k) % len(same)](c)
            if i % 2 == 0:
                unlike[(i // 2) % len(unlike)](c)
        for _ in range(self.size // 12):
            self.common()
        if harder:
            for row in self.rows:
                if row['case'] != 'Main record' and self.r.random() < .4:
                    self.roughen(row)
        self.r.shuffle(self.rows)
        return self.rows


def make(split):
    return Maker(split, *{'tuning': (84, 11), 'first_test': (176, 2026), 'second_test': (176, 70412), 'third_test': (176, 281226), 'fourth_test': (176, 90127), 'fifth_test': (176, 551927), 'test': (176, 1227063)}[split]).build(harder=split != 'tuning')


def write_csv(rows, path):
    with open(path, 'w', newline='', encoding='utf-8') as handle:
        out = csv.DictWriter(handle, FIELDS)
        out.writeheader()
        out.writerows(rows)
