import json
from pathlib import Path
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import Session
from .models import Base, Entity

SCHEMA_VERSION = 3

def connect(path='data/nextrace.sqlite'):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine('sqlite:///' + str(path), connect_args={'timeout': 20})
    @event.listens_for(engine, 'connect')
    def configure(dbapi_connection, _):
        dbapi_connection.execute('PRAGMA foreign_keys=ON')
        dbapi_connection.execute('PRAGMA busy_timeout=20000')
    from .migrations import migrate
    migrate(engine, path)
    with engine.connect() as c:
        c.exec_driver_sql('PRAGMA journal_mode=WAL')
    return engine

def among(column, values):
    """column IN values, for lists of any length. SQLite allows only 32,766 separate values in one query."""
    return column.in_(select(func.json_each(json.dumps(list(values))).table_valued('value').c.value))

def add_entity(session, model, **values):
    entity = Entity(kind=model.__tablename__)
    session.add(entity)
    session.flush()
    row = model(id=entity.id, **values)
    session.add(row)
    session.flush()
    return row

def connect_for_changes(path):
    """Open a workspace that people edit. Indexes the links that deletions must follow."""
    engine = connect(path)
    # Overwrite deleted content, so a removed person cannot be read back from the file.
    event.listen(engine, 'connect', lambda connection, _: connection.execute('PRAGMA secure_delete=ON'))
    engine.dispose()
    with engine.begin() as c:
        for table, column in (('graph_edges', 'evidence_id'), ('identity_match_evidence', 'evidence_id'), ('opportunity_evidence', 'evidence_id'),
                              ('project_requirements', 'evidence_id'), ('requirement_product_matches', 'evidence_id'), ('prospect_recommendation_evidence', 'evidence_id'),
                              ('company_roles', 'evidence_id'), ('company_capabilities', 'evidence_id'), ('company_offerings', 'evidence_id'),
                              ('change_log', 'entity_id'), ('identity_matches', 'record_b'), ('orders', 'record_id'), ('sessions', 'contact_id')):
            c.exec_driver_sql(f'CREATE INDEX IF NOT EXISTS ix_change_{table}_{column} ON {table}({column})')
    return engine
