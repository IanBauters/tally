FROM node:22-alpine
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data TZ=Europe/Brussels
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=6s --retries=3 CMD ["node", "src/health.js"]
LABEL org.opencontainers.image.source="https://github.com/IanBauters/tally" \
      org.opencontainers.image.description="Household budget by product type" \
      com.centurylinklabs.watchtower.enable="true"
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
