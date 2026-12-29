"""Bring in new orders and enquiries, and touch only the accounts they affect.

Spreadsheet columns are recognised by their usual Indian accounting names, so an
export from Tally, Zoho or a web store works without editing. Importing the same
file twice changes nothing.
"""
import csv
import hashlib
import io
import itertools
import re
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from difflib import get_close_matches
from functools import lru_cache

from sqlalchemy import func, delete, select
from sqlalchemy.orm import Session

from .accounts import add_location, settle_names
from .analytics import refresh_opportunities
from .db import add_entity, among
from .excel import ExcelError, read_workbook
from .freshness import INDIA
from .graph import materialize
from .ingest import ingest_batch
from .matching import GSTIN, clean_phone, gstin_valid
from .models import (ActivityEvent, BusinessSignal, ChangeLog, Company, CompanyOffering, CompanyRecord, CompanyRole, Entity, Evidence, IdentityMatch, IngestionRun, Location,
                     Order, OrderItem, Product, ProductCategory, RecordLink, Source, WebSession)
from .pincodes import place_for
from .provenance import observe

OLD_EXCEL = 'This is an older Excel file (.xls), or one with a password. In Excel, choose Save As, then .xlsx or CSV, and use that file'
MAX_ROWS, MAX_LINES = 5000, 1_000_000  # one message from a connected system, one file
WAITING_DELIVERY = 'waiting_delivery'
ORDER_FILES, CONNECTED = ('nextrace:order-import', 'Order import'), 'nextrace:connected:'
DELIVERY = ('shipping address', 'shipping street', 'delivery address', 'ship to address', 'ship to', 'consignee address')
PIN_WORDS = ('pin code', 'pin', 'pincode', 'postal code', 'zip')
DELIVERY_PIN = (*(f'{side} {x}' for side in ('shipping', 'delivery', 'consignee') for x in PIN_WORDS), 'shipping code')  # Zoho calls a PIN a code
CODES = ('sku', 'item code', 'product code', 'stock code', 'stockcode', 'code', 'part no', 'part number', 'item no', 'lineitem sku', 'variant sku')
COLUMNS = {
    'order_number': ('order number', 'order no', 'order id', 'invoice number', 'invoice no', 'invoiceno', 'voucher no', 'bill no', 'vch no', 'voucher number', 'bill number'),
    'order_date': ('order date', 'date', 'invoice date', 'voucher date', 'bill date', 'created at'),
    'customer_name': ('customer name', 'customer', 'company', 'company name', 'party name', 'party', 'buyer', 'bill to', 'particulars', 'buyer name', 'buyer s name', 'account name', 'billing company', 'billing name'),
    'gstin': ('gstin', 'gst no', 'gst number', 'gstin uin', 'party gstin', 'customer gstin', 'gst identification number gstin', 'gst identification number'),
    'email': ('email', 'email id', 'e mail', 'customer email', 'primary contact emailid'),
    'phone': ('phone', 'mobile', 'mobile no', 'phone no', 'phone number', 'contact', 'contact no', 'mobile number', 'contact number', 'customer phone', 'billing phone', 'primary contact mobile', 'primary contact phone', 'shipping phone'),
    'address': ('address', 'billing address', 'billing street', 'bill to address', 'party address', 'customer address', *DELIVERY),
    'pin_code': ('pin code', 'pin', 'pincode', 'postal code', 'zip', *(f'billing {x}' for x in PIN_WORDS), 'billing code', *DELIVERY_PIN),
    'ship_address': DELIVERY,
    'ship_pin': DELIVERY_PIN,
    'hsn_code': ('hsn', 'hsn code', 'hsn sac', 'hsn sac code'),
    'product': ('product', 'item', 'item name', 'product name', 'stock item', 'name of item', 'description of goods', 'description', 'item description', 'product description', 'lineitem name', *CODES),
    'item_code': CODES,
    'quantity': ('quantity', 'qty', 'units', 'billed qty', 'billed quantity', 'actual qty', 'actual quantity', 'lineitem quantity'),
    'unit_price': ('unit price', 'rate', 'price', 'selling price', 'item price', 'lineitem price'),
    'status': ('invoice status', 'order status', 'financial status', 'status'),
    'cancelled_at': ('cancelled at', 'canceled at'),
    'voucher': ('voucher type', 'vch type', 'voucher type name')}
NOT_SOLD = {'void', 'voided', 'cancelled', 'canceled', 'draft', 'refunded'}
# Tally's Day Book lists every kind of voucher together. Firms rename the kinds, so they are known by a word in the name.
RETURN_VOUCHER = re.compile(r'\b(credit note|sales? returns?)\b')
OTHER_VOUCHER = re.compile(r'\b(purchases?|receipts?|payments?|journal|contra|debit note|delivery|rejections?|quotation|proforma|memorandum|payroll|attendance|stock|material)\b')
SHOW_ITEMS = 'In Tally, open the month in the Sales Register, press F12, set Format of Report to Detailed and Show Inventory Details to Yes, then export it again'
PRODUCT_COLUMNS = {
    'name': ('product', 'product name', 'item', 'item name', 'name of item', 'stock item', 'particulars', 'title', 'description'),
    'option': ('option1 value',),  # Shopify lists each size or colour on a line of its own
    'sku': (*CODES, 'model'),
    'category': ('group', 'stock group', 'product group', 'category name', 'product type', 'product category', 'under', 'type'),
    'price': ('rate', 'unit price', 'selling price', 'standard rate', 'standard price', 'list price', 'mrp', 'variant price'),
    'hsn_code': ('hsn', 'hsn code', 'hsn sac', 'hsn sac code')}
PRODUCT_NEEDS = {'name': 'product name', 'price': 'price'}
REQUIRED = {'order_number': 'order number', 'order_date': 'order date', 'customer_name': 'customer name', 'product': 'product', 'quantity': 'quantity'}
DATE_FORMATS = ('%Y-%m-%d', '%d-%m-%Y', '%d/%m/%Y', '%d.%m.%Y', '%d-%b-%Y', '%d %b %Y', '%d-%b-%y', '%d-%m-%y', '%d/%m/%y', '%d %B %Y')
CONTACT = ('customer_name', 'gstin', 'email', 'phone', 'address', 'pin_code')


class UpdateError(ValueError):
    """A problem the person importing can fix."""


def heading(value):
    return re.sub(r'[^a-z0-9]+', ' ', (value or '').lower()).strip()


def shortened(value):
    """Excel shows long numbers as 9.84502E+09 and saves only that, so the last digits are gone for good."""
    return bool(re.fullmatch(r'\d(\.\d+)?[eE]\+?\d+', (value or '').strip()))


def whole(value):
    """560058.0 as 560058: spreadsheets add the decimal to a column of numbers."""
    return re.sub(r'^(\d+)\.0+$', r'\1', (value or '').strip())


def month_first(text):
    """Whether a file writes the month before the day, as Excel does on a US setting. Only a day above 12 can tell."""
    first = second = 0
    for _, row in read_table(text, COLUMNS, REQUIRED):
        found = re.match(r'(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)\b', row['order_date'])
        if found:
            first, second = first + (int(found[1]) > 12), second + (int(found[2]) > 12)
    return second > 0 and first == 0


@lru_cache(20_000)
def read_date(value, american=False):
    value = re.sub(r'(?<=\d) \d{1,2}:\d\d(:\d\d)?( ?[aApP][mM])?$', '', value.strip()) if not re.match(r'\d{4}-', value.strip()) else value
    if american:
        value = re.sub(r'^(\d{1,2})([/.-])(\d{1,2})(?=[/.-]\d)', r'\3\2\1', value)
    if re.fullmatch(r'[3-6]\d{4}(\.\d+)?', value.strip()):  # Excel's day count, from 1982 to 2091
        return date(1899, 12, 30) + timedelta(days=int(float(value)))
    if re.match(r'\d{4}-\d\d-\d\d[T ]\d', value.strip()):  # a full timestamp, as web stores send
        try:
            found = datetime.fromisoformat(re.sub(r' (?=[+-]\d\d)', '', value.strip()))
            return (found.astimezone(INDIA) if found.tzinfo else found).date()
        except ValueError:
            return None
    for pattern in DATE_FORMATS:
        try:
            return datetime.strptime(value.strip(), pattern).date()
        except ValueError:
            continue
    return None


def read_money(value):
    digits = re.sub(r'(?i)[₹,\s]|rs\.?|inr', '', re.sub(r'\s*/\s*[a-zA-Z.]+$', '', value))  # Tally writes 1,500.00/Nos
    return round(float(digits) * 100) if re.fullmatch(r'\d+(\.\d{1,6})?', digits) else None


def product_finder(s):
    """Look a product up by its code, or by its name when only one product has it. Without an answer, says what may help."""
    products, codes, names = list(s.scalars(select(Product))), {}, defaultdict(list)
    for p in products:
        codes[heading(p.sku)] = p
        names[heading(p.name)].append(p)
    known = {**{name: found[0] for name, found in names.items()}, **codes}

    @lru_cache(None)
    def find(text, code=''):
        text, code = heading(text), heading(code)
        found = codes.get(code) or codes.get(text)
        if found or not text:
            return found, ''
        if text in names:
            if len(names[text]) == 1:
                return names[text][0], ''
            return None, f'. {len(names[text])} products have this name, so the file needs an item code column'
        close = get_close_matches(text, known, 1, .6)
        return None, f'. Did you mean {known[close[0]].name}?' if close else ''
    return find


def pin_in(address):
    """The PIN written inside an address, when there is exactly one and it is a real postal region."""
    found = {a + b for a, b in re.findall(r'(?<!\d)([1-9]\d\d) ?(\d{3})(?!\d)', address or '')}
    return next(iter(found)) if len(found) == 1 and place_for(*found) else None


def check_contact(row, warn):
    """Tidy contact details. Unusable values are dropped with a warning, never repaired silently."""
    clean = {key: re.sub(r'\s+', ' ', (row.get(key) or '')).strip() or None for key in CONTACT}
    if clean['gstin']:
        clean['gstin'] = clean['gstin'].upper().replace(' ', '')
        if not GSTIN.fullmatch(clean['gstin']):
            warn(f"GSTIN {clean['gstin']} is not in the right format, so it was ignored")
            clean['gstin'] = None
        elif not gstin_valid(clean['gstin']):
            warn(f"GSTIN {clean['gstin']} fails its check digit, so it may be mistyped")
    if clean['email'] and not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', clean['email']):
        warn('Email address is not valid, so it was ignored')
        clean['email'] = None
    clean['phone'], clean['pin_code'] = whole(clean['phone']) or None, whole(clean['pin_code']) or None
    if shortened(clean['phone']):
        warn(f"Excel cut this phone number down to {clean['phone']}, so it was ignored. Format that column as Number with no decimals, and save the CSV again")
        clean['phone'] = None
    if clean['phone'] and len(clean_phone(clean['phone'])) != 10:
        warn('Phone number does not have 10 digits, so it was ignored')
        clean['phone'] = None
    if clean['pin_code'] and not re.fullmatch(r'[1-9]\d{5}', clean['pin_code'].replace(' ', '')):
        warn(f"PIN {clean['pin_code']} is not a 6-digit PIN, so it was ignored")
        clean['pin_code'] = None
    elif clean['pin_code']:
        clean['pin_code'] = clean['pin_code'].replace(' ', '')
    clean['pin_code'] = clean['pin_code'] or pin_in(clean['address'])
    return clean


def record_answer(engine, company_id, attribute, value, as_of):
    """Keep what a customer told the sales team as one more source. A newer answer replaces the older one."""
    from .facts import company_facts
    value = re.sub(r'\s+', ' ', value).strip()
    if attribute == 'company_size' and not re.fullmatch(r'\d[\d,]*(?: ?[-–] ?\d[\d,]*|\+)?', value):
        raise UpdateError('Give a number of people, such as 40 or 50-200')
    if len(value) < 2 and attribute != 'company_size':
        raise UpdateError('Write what they make or do')
    source_id = import_source(engine, 'nextrace:sales-answers', 'Told to your sales team', .9, purpose='Keep company facts current')
    with Session(engine) as s, s.begin():
        company = s.get(Company, company_id)
        if company is None:
            raise UpdateError('This company is no longer on record')
        if attribute == 'industry':  # one spelling, so companies in the same trade are counted together
            value = next((i for i in s.scalars(select(Company.industry).distinct()) if i and i.casefold() == value.casefold()), value)
        for row in s.scalars(select(Evidence).where(Evidence.entity_id == company_id, Evidence.source_id == source_id, Evidence.attribute_name == attribute)):
            s.add(ChangeLog(entity_id=company_id, field_name=attribute, old_value=row.observed_value, new_value=value))
            s.delete(row)
        s.flush()
        observe(s, company_id, source_id, attribute, value, 'Told to the sales team by the customer', .95, as_of, as_of, as_of)
        if attribute == 'industry':
            best = next(f for f in company_facts(s, company_id, as_of) if f['attribute'] == 'industry')['values'][0]['value']
            if company.industry != best:
                s.add(ChangeLog(entity_id=company_id, field_name='industry', old_value=company.industry, new_value=best))
                company.industry = best
                s.flush()
                refresh_opportunities(s, as_of, company_ids=[company_id])
    return {'company_id': company_id, 'attribute': attribute, 'value': value}


def decode(raw):
    """Text of a CSV however it was saved, or of an Excel workbook. Excel on Windows often writes neither UTF-8 nor a hint."""
    if raw[:2] == b'PK':
        try:
            return read_workbook(raw)[0]
        except ExcelError as problem:
            raise UpdateError(str(problem)) from problem
    if raw[:4] == b'\xd0\xcf\x11\xe0':
        raise UpdateError(OLD_EXCEL)
    if raw[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return raw.decode('utf-16')
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        return raw.decode('cp1252', 'replace')


def read_table(text, columns, required, trace=None):
    """Rows of a CSV as (line number, {field: text}), whatever the column names and order.

    Another system may send numbered rows instead of text; they are read by the same names.
    """
    if isinstance(text, list):
        yield from read_rows(text, columns, required)
        return
    text = text.lstrip('\ufeff')
    if not text.strip():
        raise UpdateError('The file is empty')
    try:
        dialect = csv.Sniffer().sniff(text[:4000], ',;\t|')
    except csv.Error:
        dialect = csv.excel
    # Only the separator is taken from the guess: its idea of quoting is wrong when quotes appear late in the file.
    reader = csv.reader(io.StringIO(text), delimiter=dialect.delimiter, skipinitialspace=dialect.skipinitialspace)
    best = None  # accounting exports put the company, report name and dates above the column names
    for top, cells in enumerate(itertools.islice(reader, 20), 1):
        header, position = [heading(h) for h in cells], {}
        if 'lineitem name' in header and 'name' in header:
            header[header.index('name')] = 'order number'  # Shopify's word for it
        for field, names in columns.items():
            found = [header.index(n) for n in (field.replace('_', ' '), *names) if n in header]
            if found:
                position[field] = found if spare(header[found[0]]) else found[:1]
        missing = [label for field, label in required.items() if field not in position]
        nested = missing == ['product'] and 'particulars' in header  # a Tally register: a customer, then the items below
        if nested:
            position['product'], missing = [header.index('particulars')], []
        if best is None or len(missing) < len(best):
            best, closest = missing, header
        if not missing:
            break
    else:
        if 'product' in best and any(h.startswith('particulars') for h in closest) and any(h.startswith(('voucher', 'vch')) for h in closest):
            if any('supplier' in h for h in closest):
                raise UpdateError('This is a purchase register: what you bought. Choose the sales register, which lists what customers bought from you')
            raise UpdateError(f'This register lists invoices without their items. {SHOW_ITEMS}')
        raise UpdateError('Missing column: ' + ', '.join(best) + '. One row near the top must hold the column names')
    if trace:
        trace.mapping(top, cells, position)
    # A web store writes '560058 so that Excel keeps it as text.
    cell = lambda cells, places: next((x for i in places if i < len(cells) and (x := re.sub(r"^'(?=[\d+])", '', cells[i].strip()))), '')

    def lines():
        for number, cells in enumerate(reader, top + 1):
            if number > MAX_LINES + top:
                raise UpdateError(f'Import up to {MAX_LINES:,} lines at a time')
            if any(c.strip() for c in cells):
                if trace:
                    trace.row(number, cells)
                yield number, {field: cell(cells, places) for field, places in position.items()}
    yield from register(lines()) if nested else lines()


def spare(name):
    """Columns that another column can stand in for on a line where they are empty."""
    return name == 'billing company' or 'phone' in name or 'mobile' in name


def register(lines):
    """Tally's register in detail: a line for each invoice, with its items on the lines below it, in the same column."""
    invoice, number, listed, day = None, 0, True, ''
    for line, row in lines:
        if row['order_number']:
            if not listed:
                yield number, {**invoice, 'product': '', 'quantity': ''}
            day = row['order_date'] or day
            invoice, number = {**row, 'order_date': day}, line
            listed = heading(row['product']) == 'cancelled'
            if listed:
                yield line, {**invoice, 'status': 'cancelled'}
        elif invoice and row['quantity'] and not re.fullmatch(r'(grand |sub )?total', heading(row['product'])):  # tax and total lines are not items
            listed = True
            yield line, {**invoice, **{k: row[k] for k in ('product', 'item_code', 'quantity', 'unit_price', 'hsn_code') if k in row}}
    if not listed:
        yield number, {**invoice, 'product': '', 'quantity': ''}


def read_rows(rows, columns, required):
    if len(rows) > MAX_ROWS:
        raise UpdateError(f'Send up to {MAX_ROWS:,} lines at a time')
    read = []
    for number, row in rows:
        low = {heading(key): str(value).strip() for key, value in row.items() if value is not None}
        read.append((number, {field: next((low[n] for n in (field.replace('_', ' '), *names) if n in low), '') for field, names in columns.items()}))
    missing = [label for field, label in required.items() if not any(row[field] for _, row in read)]
    if missing:
        raise UpdateError('Every row needs: ' + ', '.join(missing))
    yield from read


def is_booking(voucher):
    """A sales order: the same goods come again on the invoice."""
    return bool(re.search(r'\border\b', voucher))


def has_invoices(text):
    """Whether a file that names its voucher types holds invoices, so its sales orders would count the same goods twice."""
    if not isinstance(text, str) or not re.search(r'(voucher|vch)\W*type', text[:5000], re.I):
        return False
    kinds = {heading(row.get('voucher')) for _, row in read_table(text, COLUMNS, REQUIRED)} - {''}
    return any(not (is_booking(k) or RETURN_VOUCHER.search(k) or OTHER_VOUCHER.search(k)) for k in kinds)


def check_orders(s, text, today, channel=ORDER_FILES, trace=None):
    """Read orders and report every problem by line. Nothing is stored."""
    find = product_finder(s)
    stored, elsewhere = {}, set()
    for order, reference in s.execute(select(Order, Source.reference).join(Source, Source.id == Order.source_id)
                                      .where((Source.reference == ORDER_FILES[0]) | Source.reference.like(CONNECTED + '%'))):
        if reference == channel[0]:
            stored[order.external_key] = order
        else:  # the same order may arrive from a system and in a file
            elsewhere.add((order.order_number, order.order_date, order.total_paise))
    orders, problems, warnings, repeated = {}, [], [], set()
    bad, above, returned, unsold, others = set(), None, [], {}, {}
    invoiced = has_invoices(text)
    american = isinstance(text, str) and month_first(text)
    if american:
        warnings.append({'line': 1, 'message': 'Dates in this file have the month first, so 12/1/2026 was read as 1 December', 'important': True})
    for number, row in read_table(text, COLUMNS, REQUIRED, trace):
        errors = []
        if isinstance(text, str) and not row['order_number'] and not row['order_date']:
            if not row['product']:
                warnings.append({'line': number, 'message': 'No order number, date or product, so this line was skipped. It looks like a total'})
                continue
            if above and heading(row['customer_name']) in ('', heading(above['customer_name'])):  # Tally names the order once, then lists its items
                row = {**row, **{k: above[k] for k in (*REQUIRED, 'voucher') if k not in ('product', 'quantity') and k in above}}
                warnings.append({'line': number, 'message': f"Read as another item of order {whole(row['order_number'])}, because its own number is blank"})
        if above and row['order_number'] == above['order_number'] and not row['customer_name']:  # Shopify names the customer on the first line only
            row = {**row, 'customer_name': above['customer_name'], 'order_date': row['order_date'] or above['order_date']}
        above = row if row['order_number'] else above
        voucher = heading(row.get('voucher'))
        if RETURN_VOUCHER.search(voucher):
            row = {**row, 'quantity': '-' + row['quantity'].lstrip('- ')}
        elif OTHER_VOUCHER.search(voucher) or invoiced and is_booking(voucher):
            others.setdefault((voucher, row['order_number']), (number, row['voucher']))
            continue
        if heading(row.get('status')) in NOT_SOLD or row.get('cancelled_at') or row['order_number'] and whole(row['order_number']) in unsold:
            unsold.setdefault(whole(row['order_number']), number)
            continue
        if shortened(row['order_number']):
            errors.append(f"Excel cut this order number down to {row['order_number']}. Format that column as Text, and save the CSV again")
        order_number, day, quantity = whole(row['order_number']), read_date(row['order_date'], american), row['quantity'].replace(',', '')
        if re.match(r'-\s*\d', quantity) or RETURN_VOUCHER.search(voucher):  # a credit note, or an item sent back
            returned.append((number, day, row))
            continue
        if trace:
            trace.members[order_number] += 1
        if not order_number:
            errors.append('Order number is missing')
        if not row['customer_name']:
            errors.append('Customer name is missing')
        if day is None:
            errors.append(f"Date '{row['order_date']}' is not readable. Use 28-12-2026")
        elif day > today:
            errors.append('Order date is in the future')
        quantity = re.sub(r'\.0+$', '', re.sub(r'\s*[a-zA-Z.]+$', '', quantity))
        if not row['product'] and not quantity and not row.get('item_code'):
            problems.append({'line': number, 'message': f'This invoice lists no items. {SHOW_ITEMS}'})
            bad.add(order_number)
            continue
        if not quantity.isdigit() or not 0 < int(quantity) <= 1_000_000:
            errors.append(f"Quantity '{row['quantity']}' is not a whole number")
        product, hint = find(row['product'], row.get('item_code') or '')
        if product is None:
            errors.append(f"Product '{row['product'] or row.get('item_code')}' is not in your catalogue{hint}")
        price = read_money(row['unit_price']) if row.get('unit_price') else product.unit_price_paise if product else None
        if price is None and product:
            errors.append(f"Price '{row['unit_price']}' is not readable")
        if errors:
            problems += [{'line': number, 'message': e} for e in errors]
            bad.add(order_number)
            continue
        line = {'product_id': product.id, 'quantity': int(quantity), 'unit_price_paise': price, 'discount_paise': 0, 'subtotal_paise': int(quantity) * price}
        order = orders.get(order_number)
        if order is None:
            contact = check_contact(row, lambda m, n=number: warnings.append({'line': n, 'message': m}))
            ship_pin = (row.get('ship_pin') or '').replace(' ', '')
            order = orders[order_number] = {'order_number': order_number, 'order_date': day.isoformat(), 'items': [], 'line': number, **contact,
                                            'ship_address': row.get('ship_address') or None,
                                            'ship_pin': ship_pin if re.fullmatch(r'[1-9]\d{5}', ship_pin) else pin_in(row.get('ship_address'))}
        elif order['order_date'] != day.isoformat() or heading(order['customer_name']) != heading(row['customer_name']):
            problems.append({'line': number, 'message': f'Order {order_number} already appears above with another date or customer'})
            bad.add(order_number)
            continue
        order['items'].append({**line, 'line_number': len(order['items']) + 1})
        hsn = re.sub(r'\D', '', row.get('hsn_code') or '')
        if len(hsn) in (4, 6, 8):
            if not product.hsn_code:
                order.setdefault('hsn', {})[product.id] = hsn
            elif not (hsn.startswith(product.hsn_code) or product.hsn_code.startswith(hsn)):
                warnings.append({'line': number, 'message': f'HSN {hsn} differs from {product.hsn_code} in your catalogue for {product.name}'})
    for order_number in bad:  # half an order is worse than none
        orders.pop(order_number, None)
    if returned:
        matched, cancelled = take_back(orders, returned, find)
        rest = len(returned) - matched
        warnings.insert(0, {'line': returned[0][0], 'important': True, 'message': f'Returns and credit notes: {matched:,} of {len(returned):,} {"line was" if len(returned) == 1 else "lines were"} taken off the orders they belong to'
                            + (f', and {cancelled:,} {"order was" if cancelled == 1 else "orders were"} cancelled in full' if cancelled else '')
                            + (f'. The other {rest:,} fit no order in this file, so sales do not subtract them' if rest else '')})
    if others:
        kinds = sorted({name for _, name in others.values()})
        warnings.insert(0, {'line': min(n for n, _ in others.values()), 'important': True, 'message': f'{len(others):,} {"voucher is not a sale and was" if len(others) == 1 else "vouchers are not sales and were"} left out: '
                            + ', '.join(kinds[:6]) + (' and others' if len(kinds) > 6 else '')})
    if unsold:
        known = sum(n in stored for n in unsold)
        warnings.insert(0, {'line': min(unsold.values()), 'important': True, 'message': f'{len(unsold):,} {"order is" if len(unsold) == 1 else "orders are"} marked cancelled, void, draft or refunded and left out'
                            + (f'. {known:,} of them came in earlier as sales, and still {"counts" if known == 1 else "count"}' if known else '')})
    for order_number, order in list(orders.items()):
        before = stored.get(order_number)
        if not before and (order_number, at_midnight(order['order_date']), sum(i['subtotal_paise'] for i in order['items'])) in elsewhere:
            repeated.add(order_number)
            del orders[order_number]
            continue
        if before:
            total = sum(i['subtotal_paise'] for i in order['items'])
            if before.total_paise == total and before.order_date == at_midnight(order['order_date']):
                repeated.add(order_number)
            else:
                bad.add(order_number)
                problems.append({'line': order['line'], 'message': f'Order {order_number} was imported before with a different date or amount'})
            del orders[order_number]
    if trace:
        trace.groups(bad, repeated, sum(len(o['items']) for o in orders.values()))
    return {'orders': list(orders.values()), 'problems': sorted(problems, key=lambda p: p['line']), 'warnings': warnings,
            'already_imported': len(repeated)}


def take_back(orders, returned, find):
    """Take returned goods off that customer's latest earlier order of the same product. Returns (return lines matched, orders emptied)."""
    sold = defaultdict(list)
    for order in orders.values():
        for item in order['items']:
            sold[heading(order['customer_name']), item['product_id']].append((order['order_date'], item))
    matched = 0
    for _, day, row in sorted(returned, key=lambda r: r[0]):
        product, _ = find(row['product'], row.get('item_code') or '')
        amount = re.sub(r'[^\d.]', '', row['quantity']).split('.')[0]
        left = int(amount or 0)
        if not product or not day or not left:
            continue
        earlier = sorted((x for x in sold[heading(row['customer_name']), product.id] if x[0] <= day.isoformat()), key=lambda x: x[0], reverse=True)
        if sum(item['quantity'] for _, item in earlier) < left:
            continue
        matched += 1
        for _, item in earlier:
            taken = min(left, item['quantity'])
            item['quantity'] -= taken
            item['subtotal_paise'] = item['quantity'] * item['unit_price_paise']
            left -= taken
            if not left:
                break
    emptied = 0
    for number, order in list(orders.items()):
        order['items'] = [{**i, 'line_number': n} for n, i in enumerate((i for i in order['items'] if i['quantity']), 1)]
        if not order['items']:
            del orders[number]
            emptied += 1
    return matched, emptied


def grouped(problems):
    """The different reasons lines were refused, most common first, so thousands of lines read as a few sentences."""
    kinds = {}
    for p in problems:
        kind = kinds.setdefault(re.sub(r"'.*'|\d[\d,.:/-]*", '…', p['message'].split('. Did you mean')[0]), {'count': 0, 'line': p['line'], 'message': p['message']})
        kind['count'] += 1
    return sorted(kinds.values(), key=lambda k: -k['count'])[:12]


def at_midnight(day):
    return datetime.fromisoformat(day).replace(tzinfo=INDIA).astimezone(timezone.utc).isoformat()


def connected(name):
    """Each connected system is its own source, so its order numbers and its trust stay its own."""
    return CONNECTED + (heading(name).replace(' ', '-') or hashlib.sha256(name.encode()).hexdigest()[:12]), name


def import_source(engine, reference, name, reliability, kind='internal', purpose='Orders and enquiries entered by the sales team'):
    with Session(engine) as s, s.begin():
        source = s.scalar(select(Source).where(Source.reference == reference))
        if source is None:
            sample = s.scalar(select(Source.id).where(Source.kind == 'synthetic').limit(1)) is not None
            # Data added beside sample data stays marked as sample data.
            source = Source(name=name, kind='synthetic' if sample else kind, reference=reference, independence_group=reference,
                            reliability=reliability, purpose=purpose)
            s.add(source)
            s.flush()
        return source.id


def record_key(contact):
    """One stored record per distinct way a customer was written down."""
    text = '|'.join(clean_phone(contact[k]) if k == 'phone' and contact[k] else heading(contact[k]) for k in CONTACT)
    return hashlib.sha256(text.encode()).hexdigest()[:24]


def store_contacts(engine, source_id, contacts, as_of):
    """Store customer details and place them. Returns {key: (record_id, outcome)}."""
    by_key = {record_key(c): c for c in contacts}
    with Session(engine) as s:
        known = dict(s.execute(select(CompanyRecord.external_key, CompanyRecord.id).where(CompanyRecord.source_id == source_id,
                                                                                          among(CompanyRecord.external_key, by_key))).all())
    new = [{'external_key': key, 'raw_name': c['customer_name'], 'raw_gstin': c['gstin'], 'raw_email': c['email'], 'raw_phone': c['phone'],
            'raw_address': c['address'], 'pin_code': c['pin_code'], 'observed_at': as_of} for key, c in by_key.items() if key not in known]
    if new:
        ingest_batch(engine, source_id, 'company_records', new, open_accounts=True)
    result = {}
    with Session(engine) as s, s.begin():
        for record in s.scalars(select(CompanyRecord).where(CompanyRecord.source_id == source_id, among(CompanyRecord.external_key, by_key))):
            link = s.get(RecordLink, record.id)
            if link and record.external_key not in known:
                add_location(s, link.company_id, record)
            doubtful = s.scalar(select(IdentityMatch.id).where((IdentityMatch.record_a == record.id) | (IdentityMatch.record_b == record.id),
                                                               IdentityMatch.status == 'needs_review').limit(1))
            result[record.external_key] = (record.id, 'opened' if link and link.method == 'new_account' and record.external_key not in known else
                                           'joined' if link else 'review' if doubtful else 'unknown')
        settle_names(s, {i for i, in s.execute(select(RecordLink.company_id).where(RecordLink.record_id.in_([r for r, _ in result.values()])))})
    return result


def import_orders(engine, seller_id, orders, as_of, channel=ORDER_FILES):
    """Store checked orders. Returns what happened to each customer and which accounts changed."""
    if not orders:
        return {'orders': 0, 'customers': [], 'company_ids': []}
    source_id = import_source(engine, *channel, .9)
    placed = store_contacts(engine, source_id, orders, as_of)
    payloads = [{'external_key': o['order_number'], 'record_id': placed[record_key(o)][0], 'seller_company_id': seller_id, 'order_number': o['order_number'],
                 'invoice_gstin': o['gstin'], 'order_date': at_midnight(o['order_date']), 'observed_at': as_of, 'status': 'fulfilled',
                 'total_paise': sum(i['subtotal_paise'] for i in o['items']), 'items': o['items']} for o in orders]
    ingest_batch(engine, source_id, 'orders', payloads)
    with Session(engine) as s, s.begin():
        delivery = {o['order_number']: (o['ship_address'], o['ship_pin']) for o in orders if o.get('ship_pin')}
        stored = defaultdict(list)
        for order in s.scalars(select(Order).where(Order.source_id == source_id, Order.external_key.in_([o['order_number'] for o in orders]))):
            stored[order.record_id].append(order)
        for record_id, found in stored.items():
            place_orders(s, record_id, found, delivery)
        for product_id, hsn in {k: v for o in orders for k, v in o.get('hsn', {}).items()}.items():
            s.get(Product, product_id).hsn_code = hsn
    totals = defaultdict(lambda: [0, 0])
    for o in orders:
        totals[record_key(o)][0] += 1
        totals[record_key(o)][1] += sum(i['subtotal_paise'] for i in o['items'])
    return finish(engine, placed, {key: {'orders': n, 'value_paise': str(v)} for key, (n, v) in totals.items()}, as_of, len(orders))


def add_enquiry(engine, contact, product_id, as_of, retain_days=365):
    """Record a quote request taken by phone, at a counter or at an exhibition."""
    source_id = import_source(engine, 'nextrace:enquiries', 'Sales enquiries', .85)
    placed = store_contacts(engine, source_id, [contact], as_of)
    (key, (record_id, _)), = placed.items()
    with Session(engine) as s, s.begin():
        link = s.get(RecordLink, record_id)
        until = (datetime.fromisoformat(as_of) + timedelta(days=retain_days)).isoformat()
        key_now = f'enquiry-{record_id}-{as_of}'  # two requests can arrive in the same second
        taken = s.scalar(select(func.count()).select_from(WebSession).where(WebSession.source_id == source_id, WebSession.external_key.startswith(key_now, autoescape=True)))
        web = add_entity(s, WebSession, source_id=source_id, external_key=f'{key_now}-{taken + 1}' if taken else key_now, started_at=as_of, ended_at=as_of,
                         device_type='sales team', purpose='Answer the enquiry', retain_until=until)
        if link:
            claim(web, link)
        event = add_entity(s, ActivityEvent, session_id=web.id, product_id=product_id, external_key='quote', event_type='quote_request', event_time=as_of, details={})
        materialize(s, [web.id, event.id])
    return finish(engine, placed, {key: {'orders': 0, 'value_paise': '0'}}, as_of, 0)


def claim(web, link):
    web.company_id, web.confidence, web.resolution_status = link.company_id, link.confidence, 'resolved'
    web.resolution_reason = 'Enquiry record: ' + (link.explanation or 'matched')


def place_orders(s, record_id, orders, delivery=None):
    """Point a record's orders at addresses of the company the record belongs to."""
    link, record = s.get(RecordLink, record_id), s.get(CompanyRecord, record_id)
    if link is None:  # nobody knows whose order this is yet, so keep the delivery address until a person decides
        s.add_all(ChangeLog(entity_id=o.id, field_name=WAITING_DELIVERY, new_value=list(delivery[o.order_number])) for o in orders if o.order_number in (delivery or {}))
        return
    kept = {n.entity_id: n for n in s.scalars(select(ChangeLog).where(ChangeLog.field_name == WAITING_DELIVERY, ChangeLog.entity_id.in_([o.id for o in orders])))}
    delivery = {**{o.order_number: kept[o.id].new_value for o in orders if o.id in kept}, **(delivery or {})}
    for note in kept.values():
        s.delete(note)
    home = add_location(s, link.company_id, record)
    for order in orders:
        for field in ('billing_location_id', 'shipping_location_id'):
            place = s.get(Location, getattr(order, field)) if getattr(order, field) else None
            if place and place.company_id == link.company_id:
                continue
            if place:  # the record moved to another company, so its addresses do too
                place = add_location(s, link.company_id, record, place.address_type, place.address_line, place.pin_code)
            elif field == 'shipping_location_id' and order.order_number in delivery:
                place = add_location(s, link.company_id, record, 'delivery_address', *delivery[order.order_number])
            else:
                place = home
            setattr(order, field, place.id if place else None)


def follow_record(s, record_id):
    """After a record moves to a company, bring its enquiries and address along."""
    link, record = s.get(RecordLink, record_id), s.get(CompanyRecord, record_id)
    if link is None:
        return
    place_orders(s, record_id, list(s.scalars(select(Order).where(Order.record_id == record_id))))
    moved = [record_id]
    for web in s.scalars(select(WebSession).where(WebSession.external_key.like(f'enquiry-{record_id}-%'))):
        claim(web, link)
        moved.append(web.id)
    for signal in s.scalars(select(BusinessSignal).where(BusinessSignal.external_key.like(f'record-{record_id}-%'))):
        signal.company_id = link.company_id
        moved.append(signal.id)
    s.flush()
    materialize(s, moved)


def finish(engine, placed, extra, as_of, count):
    with Session(engine) as s, s.begin():
        customers = []
        for key, (record_id, outcome) in placed.items():
            link, record = s.get(RecordLink, record_id), s.get(CompanyRecord, record_id)
            company = s.get(Company, link.company_id) if link else None
            customers.append({'written_as': record.raw_name, 'outcome': outcome, 'company_id': company.id if company else None,
                              'company': company.legal_name if company else None, 'confidence': link.confidence if link else None,
                              'reason': link.explanation if link else None, **extra[key]})
        affected = sorted({c['company_id'] for c in customers if c['company_id']})
        if affected:
            refresh_opportunities(s, as_of, company_ids=affected)
    return {'orders': count, 'customers': sorted(customers, key=lambda c: ('review', 'unknown', 'opened', 'joined').index(c['outcome'])), 'company_ids': affected}


def set_source_status(s, source_id, status):
    """Mark a source as working, unreachable or no longer used. Its facts stay, with less weight."""
    source = s.get(Source, source_id)
    if source is None or status not in ('available', 'unreachable', 'retired'):
        raise UpdateError('Unknown source or status')
    source.status = status
    s.flush()
    return source


def check_products(text, stored=(), trace=None):
    """Read a product list. Known products are matched by SKU, or by name when the file has no SKU."""
    by_sku, by_name = ({heading(getattr(p, key)): p for p in stored} for key in ('sku', 'name'))
    items, problems, warnings, seen, names, same, title = [], [], [], {}, {}, 0, ''
    for line, row in read_table(text, PRODUCT_COLUMNS, PRODUCT_NEEDS, trace):
        if 'option' in row:
            if not row['price'] and not row.get('sku'):
                continue  # only another picture of the product above
            title = row['name'] or title
            row['name'] = title if heading(row['option']) in ('', 'default title') else f"{title} - {row['option']}"
        if heading(row.get('category')) in ('goods', 'service', 'services'):  # Zoho's product type, which says nothing about the product
            row['category'] = ''
        name, price = re.sub(r'\s+', ' ', row['name']), read_money(row['price'])
        sku = row.get('sku') or ''
        known = by_sku.get(heading(sku)) if sku else by_name.get(heading(name))
        sku = known.sku if known else sku or name
        errors = [message for wrong, message in (
            (not name, 'Product name is missing'), (price is None, f"Price '{row['price']}' is not readable"),
            (name and heading(sku) in seen, f'{sku} is already on line {seen.get(heading(sku))}, so this line was skipped')) if wrong]
        if errors:
            if trace:
                if name and heading(sku) in seen and len(errors) == 1:
                    trace.duplicates += 1
                else:
                    trace.rejected += 1
            problems += [{'line': line, 'message': e} for e in errors]
            continue
        seen[heading(sku)] = line
        if heading(name) in names and names[heading(name)] != sku:
            warnings.append({'line': line, 'message': f'Two products are called {name}. Orders need the item code to tell them apart'})
        names[heading(name)] = sku
        if known and heading(known.name) != heading(name):
            warnings.append({'line': line, 'message': f'{sku} is called {known.name} in your catalogue, so that name was kept'})
        hsn = re.sub(r'\D', '', row.get('hsn_code') or '')
        hsn = hsn if len(hsn) in (4, 6, 8) else None
        if known and known.unit_price_paise == price and (not hsn or known.hsn_code == hsn):
            same += 1
            continue
        items.append({'line': line, 'product_id': known.id if known else None, 'name': known.name if known else name, 'sku': sku, 'category': row.get('category') or 'Other', 'price_paise': price, 'hsn_code': hsn})
    if trace:
        trace.accepted = len(items)
        trace.duplicates += same
    return {'items': items, 'problems': problems, 'warnings': warnings, 'already_imported': same}


def import_products(engine, seller_id, items, as_of):
    """Add new products and update prices. Past orders keep the price they were sold at."""
    if not items:
        return {'products': 0, 'updated': 0, 'company_ids': []}
    source_id = import_source(engine, 'nextrace:catalogue', 'Your product list', 1, purpose='Know what the business sells')
    with Session(engine) as s, s.begin():
        fresh = [i for i in items if i['product_id'] is None]
        for i in items:
            if i['product_id'] is not None:
                product = s.get(Product, i['product_id'])
                product.unit_price_paise, product.hsn_code = i['price_paise'], i['hsn_code'] or product.hsn_code
        if fresh:
            kind = s.get(Source, source_id).kind
            proof = Evidence(entity_id=seller_id, source_id=source_id, attribute_name='offering', observed_value=f'{len(fresh)} products', supporting_text='Added from a product list',
                             confidence=1, verification_status='synthetic' if kind == 'synthetic' else 'verified', observed_at=as_of, first_seen=as_of, last_seen=as_of)
            s.add(proof)
            s.flush()
            add_products(s, seller_id, fresh, proof.id, as_of)
    return {'products': len(fresh), 'updated': len(items) - len(fresh), 'company_ids': []}


def add_products(s, seller_id, products, evidence_id, stamp):
    categories = dict(s.execute(select(ProductCategory.name, ProductCategory.id)).all())
    for p in products:
        if p['category'] not in categories:
            categories[p['category']] = add_entity(s, ProductCategory, name=p['category']).id
        row = add_entity(s, Product, sku=p['sku'], name=p['name'], category=p['category'], category_id=categories[p['category']], specifications={},
                         unit_price_paise=p['price_paise'], hsn_code=p.get('hsn_code'))
        s.add(CompanyOffering(company_id=seller_id, product_id=row.id, evidence_id=evidence_id, last_verified=stamp))


def start_business(engine, name, products):
    """Set up an empty workspace for one real supplier and its catalogue."""
    with Session(engine) as s, s.begin():
        if s.scalar(select(Company.id).limit(1)):
            raise UpdateError('This workspace already has data')
        from .identity import normalize_name
        stamp = datetime.now(timezone.utc).isoformat(timespec='seconds')
        source = Source(name='Your catalogue', kind='internal', reference='nextrace:setup', independence_group='own-business', reliability=1, purpose='Run the sales workspace')
        s.add(source)
        s.flush()
        company = add_entity(s, Company, legal_name=name, normalized_name=normalize_name(name), identity_confidence=1, verification_status='verified')
        proof = Evidence(entity_id=company.id, source_id=source.id, attribute_name='role', observed_value='supplier', supporting_text='Entered during setup',
                         confidence=1, verification_status='verified', observed_at=stamp, first_seen=stamp, last_seen=stamp)
        s.add(proof)
        s.flush()
        s.add(CompanyRole(company_id=company.id, role='supplier', evidence_id=proof.id, confidence=1, last_verified=stamp))
        add_products(s, company.id, products, proof.id, stamp)
        return company.id
