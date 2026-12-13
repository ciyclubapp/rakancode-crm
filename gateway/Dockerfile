# Rakancode WhatsApp gateway (decision 0009). Built by `wrangler deploy` for Cloudflare Containers (linux/amd64).
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /gateway .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /gateway /gateway
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/gateway"]
