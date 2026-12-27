FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run check

FROM node:26-bookworm-slim AS runner
ENV NODE_ENV=production
WORKDIR /opt/blueprintr
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist/cli.js ./dist/cli.js
USER node
ENTRYPOINT ["node", "/opt/blueprintr/dist/cli.js"]
