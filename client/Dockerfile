# ==============================================================================
# ParallelLock Frontend Client – Multi-Stage Dockerfile (SPA with Non-Root Nginx)
# ==============================================================================

# ── Stage 1: Build Frontend ──────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Build-time API URL argument (no secrets baked in; public URL only)
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build

# ── Stage 2: Serve with Unprivileged Nginx ───────────────────────────────────
FROM nginx:1.27-alpine AS runner

# Copy built static assets and Nginx SPA configuration
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Grant permissions to non-root 'nginx' user and listen on unprivileged port 8080
RUN chown -R nginx:nginx /usr/share/nginx/html /var/cache/nginx /var/log/nginx /etc/nginx/conf.d \
 && touch /var/run/nginx.pid \
 && chown nginx:nginx /var/run/nginx.pid

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
