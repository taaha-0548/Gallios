FROM python:3.11-slim

WORKDIR /app

COPY apps/ai-core/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY apps/ai-core/app/ ./app/
COPY apps/ai-core/tests/ ./tests/
COPY packages/use-case-config/ /packages/use-case-config/

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
