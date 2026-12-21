FROM python:3.11-slim

WORKDIR /app

# System deps
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libgl1 \
    libglib2.0-0 \
    git \
    curl \
    libffi-dev \
    libssl-dev \
    fonts-dejavu-core \
    ffmpeg \
    tesseract-ocr \
    && update-ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

RUN pip install --no-cache-dir --upgrade pip setuptools wheel

RUN pip install --no-cache-dir -r requirements.txt

# Copy application entry points
COPY main.py .
COPY run.py .
COPY runner_stub.py .
COPY .env.example .

# Copy source directories
COPY nova/ ./nova/

EXPOSE 5000
ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1

# run.py is the application's supported launcher. Binding to 0.0.0.0 makes
# port 5000 reachable through the Kubernetes Service.
CMD ["python", "run.py", "--host", "0.0.0.0", "--port", "5000"]
