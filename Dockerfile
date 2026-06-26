# syntax=docker/dockerfile:1

FROM node:26-alpine AS web

WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.24-alpine AS build

WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY server/ ./server/
COPY --from=web /app/server/static ./server/static
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /hat ./server

FROM alpine:3.21

RUN apk add --no-cache ca-certificates wget \
	&& adduser -D -H -u 65532 hat

COPY --from=build /hat /usr/local/bin/hat

USER hat
ENV ADDR=:8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
	CMD wget -q --spider http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["hat"]
