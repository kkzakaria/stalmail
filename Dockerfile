# Frontal stalmail-web : Caddy + page provisoire (remplacée par le build Vite au plan 3).
FROM caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52
COPY Caddyfile /etc/caddy/Caddyfile
COPY site/ /srv/
