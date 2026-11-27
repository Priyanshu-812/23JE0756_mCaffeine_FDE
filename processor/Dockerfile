FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr-eng && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py validation.py .
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata
USER 65534
CMD ["sh", "-c", "exec gunicorn --bind ${PROCESSOR_BIND:-127.0.0.1:5001} --workers 1 --timeout 45 app:app"]
