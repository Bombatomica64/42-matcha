FROM node:22-alpine

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund

COPY . .

EXPOSE 4200
# development configuration talks to the API on http://localhost:3000
CMD ["npx", "ng", "serve", "--host", "0.0.0.0", "--port", "4200", "--configuration=development"]
