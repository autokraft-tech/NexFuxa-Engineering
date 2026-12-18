FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
COPY client/package.json client/
COPY server/package.json server/
COPY packages/contracts/package.json packages/contracts/
COPY packages/engineering-core/package.json packages/engineering-core/
COPY packages/fuxa-adapter/package.json packages/fuxa-adapter/
FROM deps AS build
RUN npm ci --no-audit
COPY . .
RUN npm run build
FROM deps AS production
RUN npm ci --omit=dev -w server --no-audit && mkdir data && chown node:node data
COPY --from=build /app/dist/server dist/server
COPY --from=build /app/dist/packages dist/packages
COPY --from=build /app/dist/valve.v1.json dist/
COPY --from=build /app/client/dist client/dist
COPY server/sql server/sql
USER node
ENV CONTAINER=1 NODE_ENV=production
EXPOSE 4190
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s CMD node -e "require('node:http').get('http://127.0.0.1:4190/health',r=>process.exit(r.statusCode===200?0:1))"
CMD ["node","dist/server/main.js"]
