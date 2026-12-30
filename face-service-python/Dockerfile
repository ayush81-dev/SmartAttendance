FROM python:3.13-slim-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY requirements.txt .
RUN python -m pip wheel --no-cache-dir -w /wheels -r requirements.txt

FROM python:3.13-slim-bookworm
WORKDIR /srv/face
ENV PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt .
RUN --mount=type=bind,from=build,source=/wheels,target=/wheels \
    pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt
COPY app.py .
USER 65534
CMD ["python", "app.py"]
