FROM alpine:3.22 AS fetch
RUN apk add --no-cache ca-certificates curl unzip
RUN curl --fail --location --retry 3 https://github.com/openai/tunnel-client/releases/download/v0.0.16/tunnel-client-runtime-v0.0.16-linux-amd64.zip -o /tmp/relay.zip \
 && echo 'f8f48017e752810c2c6f02065cdc4ca1ad045b91a6d045cbab144b957fdcbdb1  /tmp/relay.zip' | sha256sum -c - \
 && mkdir /relay && unzip -q /tmp/relay.zip -d /relay
FROM debian:bookworm-slim
COPY --from=fetch /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=fetch /relay/ /usr/local/bin/
COPY start.sh /usr/local/bin/start-relay
RUN chmod 755 /usr/local/bin/tunnel-client-runtime /usr/local/bin/start-relay
USER 65532:65532
ENTRYPOINT ["/bin/sh", "/usr/local/bin/start-relay"]
