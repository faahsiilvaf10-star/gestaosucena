FROM node:20-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
RUN mkdir -p data
EXPOSE 3000
CMD ["node", "server/index.cjs"]
