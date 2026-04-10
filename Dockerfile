FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --legacy-peer-deps

COPY . .
RUN npx prisma generate
RUN NODE_OPTIONS="--max-old-space-size=4096" npm run build

# Verificação: garante que o build produziu o dist/src/main.js
RUN test -f dist/src/main.js || (echo "ERROR: dist/src/main.js not found!" && find dist -name 'main*' && exit 1)

ENV NODE_ENV=production

EXPOSE ${PORT:-3333}

CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/src/main"]
