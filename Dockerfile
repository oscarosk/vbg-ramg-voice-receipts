FROM node:22-alpine
RUN apk add --no-cache tzdata
ENV TZ=Asia/Kolkata NODE_ENV=production PORT=3000 DATA_DIR=/app/data
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["node", "src/server.js"]
