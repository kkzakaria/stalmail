# Étape 1 : build du webmail (Vite).
FROM node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1 AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Étape 2 : frontal Caddy servant le build.
FROM caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web /src/web/dist/ /srv/
COPY --from=web /src/web/dist-setup/ /srv-setup/
