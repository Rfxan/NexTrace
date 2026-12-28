"""Read what an Indian PIN code says about a place, and notice when it looks mistyped.

The first digits of a PIN identify the postal region. Only prefixes that map
cleanly to one place are listed: anything else returns nothing rather than a guess.
"""
CITIES = {
    '110': ('Delhi', 'Delhi', 'Delhi'), '121': ('Faridabad', 'Faridabad', 'Haryana'), '122': ('Gurugram', 'Gurugram', 'Haryana'),
    '141': ('Ludhiana', 'Ludhiana', 'Punjab'), '201301': ('Noida', 'Gautam Buddha Nagar', 'Uttar Pradesh'), '208': ('Kanpur', 'Kanpur Nagar', 'Uttar Pradesh'),
    '226': ('Lucknow', 'Lucknow', 'Uttar Pradesh'), '302': ('Jaipur', 'Jaipur', 'Rajasthan'), '342': ('Jodhpur', 'Jodhpur', 'Rajasthan'),
    '360': ('Rajkot', 'Rajkot', 'Gujarat'), '380': ('Ahmedabad', 'Ahmedabad', 'Gujarat'), '390': ('Vadodara', 'Vadodara', 'Gujarat'),
    '395': ('Surat', 'Surat', 'Gujarat'), '400': ('Mumbai', 'Mumbai', 'Maharashtra'), '411': ('Pune', 'Pune', 'Maharashtra'),
    '422': ('Nashik', 'Nashik', 'Maharashtra'), '440': ('Nagpur', 'Nagpur', 'Maharashtra'), '452': ('Indore', 'Indore', 'Madhya Pradesh'),
    '462': ('Bhopal', 'Bhopal', 'Madhya Pradesh'), '500': ('Hyderabad', 'Hyderabad', 'Telangana'), '530': ('Visakhapatnam', 'Visakhapatnam', 'Andhra Pradesh'),
    '560': ('Bengaluru', 'Bengaluru Urban', 'Karnataka'), '570': ('Mysuru', 'Mysuru', 'Karnataka'), '575': ('Mangaluru', 'Dakshina Kannada', 'Karnataka'),
    '600': ('Chennai', 'Chennai', 'Tamil Nadu'), '625': ('Madurai', 'Madurai', 'Tamil Nadu'), '635109': ('Hosur', 'Krishnagiri', 'Tamil Nadu'),
    '641': ('Coimbatore', 'Coimbatore', 'Tamil Nadu'), '682': ('Kochi', 'Ernakulam', 'Kerala'), '695': ('Thiruvananthapuram', 'Thiruvananthapuram', 'Kerala'),
    '700': ('Kolkata', 'Kolkata', 'West Bengal'), '751': ('Bhubaneswar', 'Khordha', 'Odisha')}
STATES = {'11': 'Delhi', '12': 'Haryana', '13': 'Haryana', '14': 'Punjab', '15': 'Punjab', '17': 'Himachal Pradesh', '20': 'Uttar Pradesh',
          '21': 'Uttar Pradesh', '22': 'Uttar Pradesh', '23': 'Uttar Pradesh', '27': 'Uttar Pradesh', '28': 'Uttar Pradesh', '30': 'Rajasthan',
          '31': 'Rajasthan', '32': 'Rajasthan', '33': 'Rajasthan', '34': 'Rajasthan', '36': 'Gujarat', '37': 'Gujarat', '38': 'Gujarat',
          '41': 'Maharashtra', '42': 'Maharashtra', '43': 'Maharashtra', '44': 'Maharashtra', '45': 'Madhya Pradesh', '46': 'Madhya Pradesh',
          '47': 'Madhya Pradesh', '48': 'Madhya Pradesh', '50': 'Telangana', '51': 'Andhra Pradesh', '52': 'Andhra Pradesh', '56': 'Karnataka',
          '57': 'Karnataka', '58': 'Karnataka', '59': 'Karnataka', '61': 'Tamil Nadu', '62': 'Tamil Nadu', '63': 'Tamil Nadu', '64': 'Tamil Nadu',
          '75': 'Odisha', '76': 'Odisha', '78': 'Assam'}
GST_STATES = {'02': 'Himachal Pradesh', '03': 'Punjab', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '18': 'Assam',
              '19': 'West Bengal', '21': 'Odisha', '23': 'Madhya Pradesh', '24': 'Gujarat', '27': 'Maharashtra', '29': 'Karnataka', '32': 'Kerala',
              '33': 'Tamil Nadu', '36': 'Telangana', '37': 'Andhra Pradesh'}
OLD_NAMES = {'bangalore': 'Bengaluru', 'mysore': 'Mysuru', 'gurgaon': 'Gurugram', 'bombay': 'Mumbai', 'madras': 'Chennai', 'calcutta': 'Kolkata',
             'poona': 'Pune', 'mangalore': 'Mangaluru', 'cochin': 'Kochi', 'trivandrum': 'Thiruvananthapuram', 'baroda': 'Vadodara',
             'new delhi': 'Delhi', 'vizag': 'Visakhapatnam'}


def place_for(pin):
    """City, district and state for a PIN, with None for anything the prefix does not settle."""
    if not pin or len(pin) != 6 or not pin.isdigit() or pin[0] == '0':
        return None
    found = CITIES.get(pin) or CITIES.get(pin[:3])
    if found:
        return dict(zip(('city', 'district', 'state'), found))
    state = STATES.get(pin[:2])
    return {'city': None, 'district': None, 'state': state} if state else None


def city_in(text):
    """A known city named in an address, understanding older names such as Bangalore."""
    low = f' {(text or "").lower()} '
    names = {name.lower(): name for name, _, _ in CITIES.values()} | OLD_NAMES
    return next((names[n] for n in sorted(names, key=len, reverse=True) if n in low), None)


def place_of_city(city):
    """District and state for a known city name."""
    return next((dict(zip(('city', 'district', 'state'), c)) for c in CITIES.values() if c[0] == city), None)


def one_slip_away(a, b):
    """One wrong digit, or two neighbouring digits swapped."""
    if len(a) != len(b) or a == b:
        return False
    wrong = [i for i in range(len(a)) if a[i] != b[i]]
    return len(wrong) == 1 or len(wrong) == 2 and wrong[1] == wrong[0] + 1 and a[wrong[0]] == b[wrong[1]] and a[wrong[1]] == b[wrong[0]]


def check_pin(pin, address=None, gstin=None, known=()):
    """Explain why a PIN looks wrong, with likely corrections. None when nothing disagrees.

    The address and the GSTIN each say where the business is. The PIN is questioned,
    never replaced: corrections are offered for a person to confirm.
    """
    if not pin:
        return None
    place, city = place_for(pin), city_in(address)
    state = GST_STATES.get((gstin or '')[:2])
    if city and place and place['city'] and place['city'] != city:
        reason = f"PIN {pin} is in {place['city']}, but the address says {city}"
    elif city and not (place and place['city']) and any(c[0] == city for c in CITIES.values()):
        reason = f'PIN {pin} is not a {city} PIN, but the address says {city}'
    elif state and place and place['state'] != state:
        reason = f"PIN {pin} is in {place['state']}, but the GSTIN is registered in {state}"
    else:
        return None
    fits = lambda p: (p['city'] == city) if city else p['state'] == state
    close = [p for p in sorted(set(known)) if one_slip_away(p, pin) and place_for(p) and fits(place_for(p))]
    return {'reason': reason, 'suggestions': close}
