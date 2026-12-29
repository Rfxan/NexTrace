"""Bounded, read-only description of how a file was parsed. Never retain input rows."""
from collections import Counter
import re


class FileTrace:
    def __init__(self):
        self.columns = []
        self.preview = []
        self.read = self.accepted = self.rejected = self.duplicates = 0
        self.members = Counter()
        self.header = 0

    def mapping(self, line, cells, positions):
        self.header = line
        for i, cell in enumerate(cells):
            targets = [field for field, indices in positions.items() if i in indices]
            name = cell.strip()[:64]
            if not name or '@' in name or re.search(r'\d{6}', name):
                name = f'Column {i + 1}'
            self.columns.append(dict(source=name, fields=targets))

    def row(self, number, cells):
        self.read += 1
        if len(self.preview) >= 3:
            return
        values = []
        for cell, column in zip(cells, self.columns):
            text = cell.strip()
            fields = column['fields']
            if not text:
                values.append('')
            elif not fields:
                values.append('Ignored')
            elif fields[0] in ('date', 'time', 'last_seen', 'order_date', 'quantity', 'price', 'unit_price') and re.fullmatch(r'[0-9.,/ :+T-]{1,24}', text):
                values.append(text)
            elif fields[0] in ('product', 'name', 'action', 'type', 'category', 'status') and not re.search(r'@|://|\d{6}|\d[\s()-]+\d{4}', text):
                values.append(text[:64])
            else:
                values.append('Hidden')
        self.preview.append(dict(line=number, values=values))

    def groups(self, bad, repeated, accepted):
        # One error can exclude all items in an invoice or actions in a visit.
        self.rejected = sum(self.members[k] for k in bad)
        self.duplicates = sum(self.members[k] for k in repeated - bad)
        self.accepted = accepted

    def summary(self):
        return dict(columns=self.columns, preview=self.preview, header=self.header,
                    read=self.read, accepted=self.accepted, rejected=self.rejected,
                    duplicates=self.duplicates,
                    skipped=self.read - self.accepted - self.rejected - self.duplicates)
