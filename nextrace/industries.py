"""A guess at a company's industry from the words in its own name, for when no source states one.

Only words that name a trade are used. Words such as Industries, Enterprises, Controls or Tools fit
many trades, and a trading company sells what others make, so those names stay unknown.
"""
import re

from .scripts import to_latin

TRADES = {
    '3D printing': r'3 ?d print\w*|additive',
    'Aerospace': r'aerospace|aviation|avionics',
    'Agriculture': r'agro|agri|agritech|seeds|fertili[sz]ers?|tractors?',
    'Automation': r'automation|plc|scada',
    'Automotive': r'automotive|automobiles?|auto (?:components?|parts|ancillar\w+)',
    'Bearings': r'bearings?',
    'Cables and wires': r'cables?|wires?|conductors?',
    'Castings and forgings': r'castings?|foundr(?:y|ies)|forgings?|forge',
    'Cement and ceramics': r'cement|ceramics?|tiles|refractor(?:y|ies)',
    'Chemicals': r'chemicals?|paints?|dyes|adhesives?',
    'Drones': r'drones?|uavs?',
    'Education and research': r'college|university|institute|polytechnic|school|vidyalaya|vidyapeeth',
    'Electronics': r'electronics?|semiconductors?|pcbs?|circuits',
    'Fabrication': r'fabricators?|fabrications?',
    'Food processing': r'foods?|dairy|bakery|beverages?|spices|sugars?|(?:rice|flour|dal|oil) mills?',
    'Healthcare': r'hospitals?|medicals?|surgicals?|diagnostics',
    'Logistics': r'logistics|cargo|freight|warehousing',
    'Moulds and plastics': r'moulds?|molds?|moulders?|plastics?|polymers?|rubbers?',
    'Packaging and paper': r'packaging|papers?|cartons?|corrugat\w+',
    'Pharmaceuticals': r'pharma\w*|life ?sciences|biotech\w*',
    'Printing': r'printers|printing press|offset',
    'Pumps and valves': r'pumps?|valves?',
    'Renewable energy': r'solar|renewables?|wind energy',
    'Robotics': r'robotics?|robots?',
    'Steel and metals': r'steels?|ispat|alloys?|metals?|aluminium',
    'Textiles': r'textiles?|spinning|weaving|garments?|apparels?|fabrics|knit\w*|silks?|yarns?|cotton'}
WORDS = {trade: re.compile(rf'\b(?:{words})\b') for trade, words in TRADES.items()}
MACHINES = re.compile(r'\bmachine(?:s|ry|ries)\b')
SELLS = re.compile(r'\b(?:trad(?:ers?|ing)|agenc(?:y|ies)|distributors?|dealers?|suppliers?|stockists?|marketing|sales|exim|imports?|exports?)\b')


def guess_industry(name):
    """(industry, the word that suggests it), or None when the name says too little or points two ways."""
    low = ' '.join(re.findall(r'[a-z0-9]+', to_latin(name or '').lower()))
    if SELLS.search(low):
        return None
    if found := MACHINES.search(low):  # Textile Machinery makes machines, not textiles
        return 'Machine manufacturing', found[0]
    hits = [(trade, found[0]) for trade, words in WORDS.items() if (found := words.search(low))]
    return hits[0] if len(hits) == 1 else None
