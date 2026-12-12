# Étape 1 : build du webmail (Vite).
FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Étape 2 : frontal Caddy servant le build.
FROM caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web /src/web/dist/ /srv/
COPY --from=web /src/web/dist-setup/ /srv-setup/
