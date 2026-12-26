# Stufe 1: Oberfläche bauen
FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts ./
COPY shared ./shared
COPY web ./web
RUN npx vite build

# Stufe 2: nur Node, der Dienst und die gebaute Oberfläche. Der Dienst braucht keine npm-Pakete,
# Node führt die TypeScript-Dateien direkt aus.
FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data TZ=Europe/Berlin
RUN apk add --no-cache tzdata && mkdir /data && chown node:node /data
# --chown: Der Dienst läuft als "node" und muss die Dateien lesen können, auch wenn sie im Arbeitsverzeichnis
# nur für den Eigentümer lesbar sind (Modus 600)
COPY --chown=node:node package.json ./
COPY --chown=node:node shared ./shared
COPY --chown=node:node server ./server
COPY --chown=node:node --from=build /app/dist ./dist
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=1m --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8080/api/state >/dev/null || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
