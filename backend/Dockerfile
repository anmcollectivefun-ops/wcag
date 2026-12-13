FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.mjs scanner.mjs ./
USER node
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node","server.mjs"]
