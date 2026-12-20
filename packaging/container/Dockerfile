FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/aislop
COPY package.json package-lock.json ./
ENV AISLOP_NO_TELEMETRY=1 PATH=/opt/aislop/node_modules/.bin:$PATH
RUN npm ci --ignore-scripts --no-fund --no-audit \
    && npm cache clean --force \
    && test "$(aislop --version)" = "$(node -p 'require("./package.json").dependencies.aislop')"
WORKDIR /workspace
USER node
ENTRYPOINT ["aislop"]
CMD ["scan", "."]
