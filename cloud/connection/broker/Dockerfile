FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /srv/pc-broker
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY broker/ ./broker/
USER node
EXPOSE 4310
CMD ["node","broker/main.mjs"]
