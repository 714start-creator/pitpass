# Website + API in one image.  docker build -t pitpass .
FROM node:22-alpine AS build
WORKDIR /app
ARG SITE_URL
ARG BRAND_NAME
ARG RENDER_EXTERNAL_URL
ARG PUBLIC_URL
COPY web/package*.json web/
RUN cd web && npm install
COPY web web
RUN cd web && SITE_URL=$SITE_URL BRAND_NAME=$BRAND_NAME RENDER_EXTERNAL_URL=$RENDER_EXTERNAL_URL PUBLIC_URL=$PUBLIC_URL npm run build
COPY server/package*.json server/
RUN cd server && npm install
COPY server server
RUN cd server && npm run build && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/server
COPY --from=build /app/server/node_modules node_modules
COPY --from=build /app/server/dist dist
COPY --from=build /app/server/migrations migrations
COPY --from=build /app/server/package.json .
COPY --from=build /app/web/dist /app/web/dist
EXPOSE 8080
USER node
CMD ["node", "dist/main.js"]
