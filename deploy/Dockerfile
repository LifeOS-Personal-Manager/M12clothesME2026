FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml ./
RUN pip install --no-cache-dir fastapi uvicorn pydantic python-multipart
COPY app ./app

ENV YYS_HOST=0.0.0.0
ENV YYS_PORT=8787
ENV YYS_DATA_DIR=/data/yiyousishi

VOLUME ["/data/yiyousishi"]
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8787/health')" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8787", "--no-access-log"]
