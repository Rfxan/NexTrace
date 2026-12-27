"""Read company names typed in Indian scripts, so लक्ष्मी finds Lakshmi."""
import re
from difflib import SequenceMatcher

# Unicode gives these scripts the same letter order, so one table serves them all.
STARTS = (0x0900, 0x0980, 0x0A00, 0x0A80, 0x0B00, 0x0B80, 0x0C00, 0x0C80, 0x0D00)
LETTERS = dict(zip(range(0x15, 0x3A), 'k kh g gh n ch chh j jh n t th d dh n t th d dh n n p ph b bh m y r r l l l v sh sh s h'.split()))
VOWELS = {0x05: 'a', 0x06: 'a', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0A: 'u', 0x0B: 'ri', 0x0E: 'e', 0x0F: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au'}
SIGNS = {0x3E: 'a', 0x3F: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4A: 'o', 0x4B: 'o', 0x4C: 'au'}


def to_latin(text):
    """Spell out Indian-script letters in English ones. Other text is returned unchanged."""
    out, open_vowel = [], False
    for char in text:
        start = next((s for s in STARTS if s <= ord(char) < s + 0x80), None)
        spot = ord(char) - start if start else None
        if open_vowel and spot not in SIGNS and spot not in (0x3C, 0x4D):
            out.append('a')
        if spot in LETTERS:
            out.append(LETTERS[spot])
        elif spot in SIGNS or spot in VOWELS:
            out.append(SIGNS.get(spot) or VOWELS[spot])
        elif spot in (0x01, 0x02):
            out.append('n')
        elif start is None:
            out.append(char)
        open_vowel = spot in LETTERS or (open_vowel and spot == 0x3C)
    return re.sub(r'a\b', '', ''.join(out)) if ''.join(out) != text else text


def sounds_like(a, b):
    """How alike two names sound. Every word has to be close, so one shared word is not enough."""
    pairs = list(zip(a.split(), b.split()))
    scores = [word_alike(*pair) for pair in pairs]
    return sum(scores) / len(scores) if scores and min(scores) >= .74 else 0


def word_alike(a, b):
    """Compare consonants only, since vowels vary most between spellings."""
    bones = [re.sub(r'(.)\1+', r'\1', re.sub(r'[aeiouyh\W]', '', w.lower().replace('x', 'ksh').replace('tion', 'shn').replace('w', 'v').replace('c', 'k'))) for w in (a, b)]
    return SequenceMatcher(None, *bones).ratio() if min(map(len, bones)) >= 2 else 0
