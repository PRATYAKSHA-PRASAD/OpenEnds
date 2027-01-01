FROM node:24-alpine
WORKDIR /app
COPY lib/ lib/
COPY public/ public/
COPY server.mts ./
COPY submission/evidence.json submission/evidence.json
ENV PORT=8080 OPENENDS_DEMO_HOST=localhost:8080
USER node
EXPOSE 8080
CMD ["node","server.mts"]
