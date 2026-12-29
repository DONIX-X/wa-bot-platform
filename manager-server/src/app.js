'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const { loadConfig } = require('./config/env');
const { Logger } = require('./config/logger');
const { openDatabase } = require('./database/db');
const { ManagerRepositories } = require('./database/repositories');
const { AuthService } = require('./services/auth.service');
const { UserService } = require('./services/user.service');
const { LogService } = require('./services/log.service');
const { EventBusService } = require('./services/eventBus.service');
const { createPm2Adapter } = require('./services/pm2Adapter.service');
const { MockBotAdapter } = require('./services/botAdapter.service');
const { ResourceGuardService } = require('./services/resourceGuard.service');
const { InstanceService } = require('./services/instance.service');
const { ConnectionService } = require('./services/connection.service');
const { SystemMetricsService } = require('./services/systemMetrics.service');
const { createAuthController } = require('./controllers/auth.controller');
const { createUserController } = require('./controllers/user.controller');
const { createInstanceController } = require('./controllers/instance.controller');
const { createServerController } = require('./controllers/server.controller');
const { createBotController } = require('./controllers/bot.controller');
const { createDeploymentController } = require('./controllers/deployment.controller');
const { createMonitorController } = require('./controllers/monitor.controller');
const { createConnectionController } = require('./controllers/connection.controller');
const { createSettingsController } = require('./controllers/settings.controller');
const { createAuthMiddleware } = require('./middleware/auth.middleware');
const { createInstanceAccessMiddleware } = require('./middleware/rbac.middleware');
const { createRateLimiter } = require('./middleware/rateLimit.middleware');
const { notFoundHandler, createErrorHandler } = require('./middleware/error.middleware');
const { createApiRouter } = require('./routes');

function createApp(configOverrides = {}) {
  const config = loadConfig(configOverrides);
  const logger = new Logger({
    level: config.logLevel,
    bufferSize: config.logBufferSize,
    logDir: configOverrides.disableFileLogs ? null : config.logDir,
    consoleOutput: !configOverrides.silent,
  });

  const db = openDatabase(config.dbPath);
  const repos = new ManagerRepositories(db);
  const authService = new AuthService({ config, repos });
  const userService = new UserService({ config, repos, logger });
  const logService = new LogService({ logger, bufferSize: config.logBufferSize });
  const eventBus = new EventBusService({ maxClients: config.maxSseClients });
  const pm2Adapter = configOverrides.pm2Adapter || createPm2Adapter({ config, logService });
  const systemMetricsService =
    configOverrides.systemMetricsService || new SystemMetricsService({ dataDir: config.dataDir });
  const resourceGuard = new ResourceGuardService({ config, systemMetricsService, repos });
  const instanceService = new InstanceService({
    config,
    repos,
    pm2Adapter,
    resourceGuard,
    logger,
    eventBus,
  });
  const botAdapter = new MockBotAdapter({ config, pm2Adapter, repos, logger, eventBus });
  const connectionService = new ConnectionService({ config, repos, eventBus });

  const controllers = {
    auth: createAuthController({ authService, repos }),
    user: createUserController({ userService }),
    instance: createInstanceController({ instanceService, repos }),
    server: createServerController({ config, authService, repos, eventBus, instanceService }),
    bot: createBotController({ botAdapter }),
    deployment: createDeploymentController({ config, pm2Adapter, repos, logService, eventBus }),
    monitor: createMonitorController({ resourceGuard, eventBus, repos }),
    connection: createConnectionController({ connectionService }),
    settings: createSettingsController({ repos }),
  };

  const requireAuth = createAuthMiddleware(authService);
  const requireInstanceAccess = createInstanceAccessMiddleware(repos);
  const authRateLimit = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    max: config.authRateLimitMax,
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '64kb' }));
  app.use(
    createRateLimiter({
      windowMs: config.rateLimitWindowMs,
      max: config.rateLimitMax,
    })
  );

  app.use('/api', createApiRouter({ controllers, requireAuth, requireInstanceAccess, authRateLimit }));
  app.get('/health', controllers.server.health);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, nodeEnv: config.nodeEnv }));

  function close() {
    eventBus.closeAll();
    try {
      db.close();
    } catch {
      // Already closed
    }
  }

  return {
    app,
    config,
    db,
    repos,
    logger,
    close,
    services: {
      authService,
      userService,
      logService,
      eventBus,
      pm2Adapter,
      resourceGuard,
      instanceService,
      botAdapter,
      connectionService,
      systemMetricsService,
    },
  };
}

function startServer() {
  const ctx = createApp();
  const server = ctx.app.listen(ctx.config.port, ctx.config.host, () => {
    ctx.logger.info('WA BOT Manager Server listening', {
      host: ctx.config.host,
      port: ctx.config.port,
      integrationMode: ctx.config.botIntegrationMode,
      maxUsers: ctx.config.maxUsers,
      maxConcurrentInstances: ctx.config.maxConcurrentInstances,
      authConfigured: ctx.services.authService.isConfigured(),
      schemaVersion: ctx.repos.getSchemaVersion(),
    });
  });

  server.requestTimeout = ctx.config.requestTimeoutMs;
  server.headersTimeout = ctx.config.requestTimeoutMs + 1000;
  server.keepAliveTimeout = 5000;

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    ctx.logger.info('Shutting down manager server', { signal });
    try {
      await ctx.services.instanceService.shutdownAll();
    } catch (err) {
      ctx.logger.error('Error during mock instance shutdown', { error: err.message });
    }
    ctx.services.eventBus.closeAll();
    server.close(() => {
      ctx.close();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
