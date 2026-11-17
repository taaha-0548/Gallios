FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    CREWAI_DISABLE_TELEMETRY=true \
    CREWAI_TRACING_ENABLED=false

WORKDIR /app

COPY apps/pipeline-crew/requirements.txt .
RUN pip install -r requirements.txt

COPY apps/pipeline-crew/app/ ./app/
COPY packages/use-case-config/use_case_config.json /packages/use-case-config/use_case_config.json

ENV USE_CASE_CONFIG_PATH=/packages/use-case-config/use_case_config.json

RUN useradd --system --uid 10001 pipeline && chown -R pipeline /app
USER pipeline

EXPOSE 8100

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100", "--no-access-log"]
