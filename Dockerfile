# Construction
FROM node:22-bookworm-slim AS construction
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

# Exécution, sans outil de développement ni droit d'administration
FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=Europe/Paris BIDOPS_FILES=/donnees/fichiers
WORKDIR /app
COPY --from=construction /app/package.json ./
COPY --from=construction /app/node_modules ./node_modules
COPY --from=construction /app/dist ./dist
RUN mkdir -p /donnees/fichiers && chown -R node:node /donnees
USER node
VOLUME /donnees
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:8080/sante').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/server.js"]
