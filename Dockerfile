FROM node:25-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
# VAULT_URL, API_URL and DATASET_URL, read at start: docker/configure-addresses.sh rewrites the served script and the CSP from
# these pristine copies, and leaves both untouched when they are unset (the official addresses).
COPY --from=build /app/dist/app.js /usr/share/vault-web/app.js
COPY nginx.conf /usr/share/vault-web/default.conf
COPY docker/configure-addresses.sh /docker-entrypoint.d/40-pocket-nutrition-addresses.sh
RUN chmod 755 /docker-entrypoint.d/40-pocket-nutrition-addresses.sh
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
