export interface ComposePreset {
  id: string;
  name: string;
  shortLabel: string;
  repository: string;
  fileName: string;
  description: string;
  yaml: string;
}

export const COMPOSE_PRESETS: ComposePreset[] = [
  {
    id: "web-app",
    name: "Web Application Stack",
    shortLabel: "Web App",
    repository: "harbor-web/storefront-deploy",
    fileName: "compose.yaml",
    description: "Reverse proxy, Node.js SSR app server, Traefik ingress, and Caddy static edge.",
    yaml: `services:
  edge-proxy:
    image: nginx:1.25.3-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on:
      - web

  web:
    image: node:20.11.1-alpine
    working_dir: /app
    command: ["node", "server.js"]
    environment:
      NODE_ENV: production
      PORT: "3000"
    volumes:
      - ./dist:/app:ro

  ingress:
    image: traefik:v2.11.0
    command:
      - "--providers.docker=true"
      - "--entrypoints.web.address=:8080"
    ports:
      - "8080:8080"

  assets:
    image: caddy:2.7.6-alpine
    volumes:
      - ./public:/srv:ro
`,
  },
  {
    id: "database-cluster",
    name: "Containerized Database",
    shortLabel: "Database",
    repository: "data-platform/postgres-stack",
    fileName: "docker-compose.yml",
    description: "PostgreSQL primary, Redis session cache, pgAdmin console, and metrics exporter.",
    yaml: `services:
  postgres:
    image: postgres:16.1-alpine
    restart: always
    environment:
      POSTGRES_DB: billing
      POSTGRES_USER: app_writer
      POSTGRES_PASSWORD_FILE: /run/secrets/db_password
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app_writer -d billing"]
      interval: 10s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7.2.3-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis_data:/data

  pgadmin:
    image: dpage/pgadmin4:8.2
    environment:
      PGADMIN_DEFAULT_EMAIL: ops@internal.example
    ports:
      - "5050:80"
    depends_on:
      - postgres

  pg-exporter:
    image: prom/postgres-exporter:v0.15.0
    environment:
      DATA_SOURCE_URI: postgres:5432/billing?sslmode=disable
    ports:
      - "9187:9187"

volumes:
  pg_data:
  redis_data:
`,
  },
  {
    id: "api-platform",
    name: "Containerized API",
    shortLabel: "API Stack",
    repository: "platform-eng/gateway-compose",
    fileName: "compose.prod.yaml",
    description: "Kong API gateway, RabbitMQ queue, Prometheus, Grafana, and unpinned OTel collector.",
    yaml: `services:
  gateway:
    image: kong:3.5.0
    environment:
      KONG_DATABASE: "off"
      KONG_DECLARATIVE_CONFIG: /etc/kong/kong.yml
    ports:
      - "8000:8000"
      - "8443:8443"

  broker:
    image: rabbitmq:3.12.12-management-alpine
    ports:
      - "5672:5672"
      - "15672:15672"

  metrics:
    image: prom/prometheus:v2.49.1
    volumes:
      - ./prometheus.yml:/etc/prometheus/prometheus.yml:ro
    ports:
      - "9090:9090"

  dashboards:
    image: grafana/grafana:10.3.1
    ports:
      - "3001:3000"

  telemetry:
    image: otel/opentelemetry-collector-contrib:latest
    command: ["--config=/etc/otel/config.yaml"]
`,
  },
];

export const SAMPLE_NEW_IMAGE_ENTRY = {
  serviceName: "vector-logs",
  currentImage: null,
  targetImage: "timberio/vector:0.44.0-alpine",
  currentTag: null,
  targetTag: "0.44.0-alpine",
  severity: "new-image" as const,
  releaseUrl: "https://github.com/vectordotdev/vector/releases/tag/v0.44.0",
  summary: "Initial pinned release for structured container log shipping.",
  breakingNotes: null,
  isNewImage: true,
};
