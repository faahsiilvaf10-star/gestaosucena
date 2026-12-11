FROM node:20-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
COPY data/recipes.json ./data/recipes.json
RUN mkdir -p data
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server/index.cjs"]
