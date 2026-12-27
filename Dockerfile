# Build:   docker build -t nextrace .
# Set up:  docker run --rm -it -v nextrace:/app/workspace -v "$PWD/products.csv:/tmp/products.csv" nextrace python start.py new workspace/nextrace.sqlite --supplier "My Company" --catalogue /tmp/products.csv
#          docker run --rm -it -v nextrace:/app/workspace nextrace python start.py person "Asha" --role manager --data workspace/nextrace.sqlite
# Run:     docker run -d -p 127.0.0.1:8080:8080 -v nextrace:/app/workspace nextrace     (put HTTPS in front of it)

# Website
FROM node:24-slim AS website
WORKDIR /site
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN VITE_API_BASE_URL=/api VITE_WORKSPACE_DATA_MODE=demo npx vite build --outDir dist-app

# Service: API and website in one process, as a user without admin rights
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY nextrace/ nextrace/
COPY backend/app/ backend/app/
COPY benchmark/ benchmark/
COPY data/geography/ data/geography/
COPY frontend/public/geography/ frontend/public/geography/
COPY start.py ./
COPY --from=website /site/dist-app frontend/dist-app
RUN useradd --create-home nextrace && mkdir -p /app/workspace && chown nextrace /app/workspace
USER nextrace
VOLUME /app/workspace
ENV NEXTRACE_DATABASE_PATH=/app/workspace/nextrace.sqlite NEXTRACE_WEB_DIR=frontend/dist-app NEXTRACE_ALLOW_CHANGES=1 NEXTRACE_REQUIRE_SIGN_IN=1
EXPOSE 8080
ENV PYTHONPATH=/app
HEALTHCHECK CMD python -c "import urllib.request as u;u.urlopen('http://127.0.0.1:8080/api/health')"
CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers"]
