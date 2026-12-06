# Pruebas de carga de EVE (qa/carga): k6 y Node en una sola imagen. En Railway: Root Directory «qa» y la variable
# RAILWAY_DOCKERFILE_PATH=carga/Dockerfile. La variable TAREA dice qué corre (ver carga/README.md).
FROM grafana/k6:1.8.3 AS k6

FROM node:22.22.3-alpine
COPY --from=k6 /usr/bin/k6 /usr/bin/k6
WORKDIR /qa/carga
COPY carga/package.json carga/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY carga/ ./
COPY escala/jornada-base.sql /qa/escala/jornada-base.sql
# Las siluetas JPEG de las fotos de prueba (TAREA=fotos)
COPY datos/fotos-prueba.mjs /qa/datos/fotos-prueba.mjs
USER node
CMD ["node", "correr.mjs"]
