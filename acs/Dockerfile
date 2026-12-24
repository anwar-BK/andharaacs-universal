# Multi-architecture Dockerfile for GenieACS Server
# Supports both amd64 and arm64 platforms

# Use Node.js 20 Alpine for smaller image size and multi-arch support
FROM --platform=$BUILDPLATFORM node:20-alpine AS base
WORKDIR /app

# Production stage
FROM node:20-alpine AS production
WORKDIR /app

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodeuser -u 1001 -G nodejs

# Install runtime dependencies only
RUN apk add --no-cache \
    dumb-init iputils \
    && rm -rf /var/cache/apk/*

# Copy package.json files
COPY package*.json ./

# Install only production dependencies
RUN npm ci --only=production && \
    npm cache clean --force && \
    rm -rf /tmp/* /var/tmp/*

# Copy application source code
COPY --chown=nodeuser:nodejs . .

# Create necessary directories and set permissions
RUN mkdir -p /app/logs && \
    chown -R nodeuser:nodejs /app && \
    chmod -R 755 /app

# Set environment variables
ENV NODE_ENV=production
ENV PORT=1997

# Expose the application port
EXPOSE 1997

# Use non-root user
USER nodeuser

# Use dumb-init to handle signals properly
ENTRYPOINT ["dumb-init", "--"]

# Health check to ensure container is healthy
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:1997/health', (res) => { process.exit(res.statusCode === 200 ? 0 : 1) }).on('error', () => { process.exit(1) })"

# Start the application
CMD ["npm", "start"]
