"""Limit which addresses other allowed origins may write to: evaluation, collection, workspace changes and sign-in."""
from fastapi.middleware.cors import CORSMiddleware


class PathfinderCors:
    def __init__(self,app,allow_origins):
        common={'allow_origins':allow_origins,'allow_headers':['*']}
        self.readonly=CORSMiddleware(app,allow_methods=['GET'],**common)
        self.evaluation=CORSMiddleware(app,allow_methods=['POST'],**common)
        self.workspace=CORSMiddleware(app,allow_methods=['GET','POST','PUT','DELETE'],allow_credentials=True,**common)

    async def __call__(self,scope,receive,send):
        write_paths = {'/api/pathfinder/evaluate', '/api/collection/preview', '/api/collection/import'}
        path = scope.get('path') or ''
        middleware=(self.evaluation if path in write_paths else
                    self.workspace if path.startswith('/api/workspace/') or path=='/api/session' else self.readonly)
        await middleware(scope,receive,send)
