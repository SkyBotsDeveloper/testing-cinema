FROM node:20-slim

# Install dependencies needed by Chromium for Puppeteer
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates fonts-liberation libasound2 libatk1.0-0 libcups2 libdbus-1-3 libx11-xcb1 libxcomposite1 libxdamage1 libxrandr2 libxss1 libxtst6 libnss3 libxrender1 libatk-bridge2.0-0 libgbm1 libpangocairo-1.0-0 wget gnupg dirmngr \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app
COPY package.json package-lock.json* ./
RUN npm ci --production --silent
COPY . .
ENV PORT=3000
EXPOSE 3000
CMD ["node","server.js"]
