const express = require("express");
const http = require("http");
const cors = require("cors");
const dotenv = require("dotenv");
const jwt = require("jsonwebtoken");
const path = require("path");
const { initializeFirebase } = require("./config/firebase");
const feedbackRoutes = require("./routes/feedback");
const { isTestMode } = require("./utils/testModeStore");
const { sessionManager } = require("./services/aiRuntime");
const WebTerminalManager = require("./services/webTerminalManager");
const { getExecutionContext } = require("./utils/systemContext");

dotenv.config({ path: path.join(__dirname, ".env") });
dotenv.config();

// Initialize Firebase Admin SDK
initializeFirebase();

const app = express();
const webTerminalManager = new WebTerminalManager();

// Enhanced CORS configuration
const allowedOrigins = new Set([
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'https://unifix-frontend.vercel.app',
  'https://unifix.vercel.app',
  ...(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);

    if (!allowedOrigins.has(origin)) {
      const msg = 'The CORS policy for this site does not allow access from the specified Origin.';
      return callback(new Error(msg), false);
    }
    return callback(null, true);
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Body parser middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));



// Health check endpoint for Render
app.get('/', (req, res) => {
  res.status(200).json({
    message: 'UniFix API is running statelessly',
    database: 'disconnected',
    allowedOrigins: Array.from(allowedOrigins)
  });
});

// Routes
app.use("/api/scripts", require("./routes/scripts"));
app.use("/api/feedback", feedbackRoutes);
app.use("/api/ai", require("./routes/ai"));
app.use("/api/system", require("./routes/system"));
app.use("/api/auth", require("./routes/auth"));

// Start Server
const DEFAULT_PORT = parseInt(process.env.PORT || '7001', 10);

// Graceful shutdown handler
const gracefulShutdown = async (signal) => {
  console.log(`\n📍 Received ${signal}, shutting down gracefully...`);
  
  try {
      // Close Memory Server if used
      if (global.mongoServer) {
          await global.mongoServer.stop();
          console.log('✅ Memory Server stopped');
      }
      
      process.exit(0);
  } catch (error) {
      console.error('❌ Error during shutdown:', error.message);
      process.exit(1);
  }
};

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// Start server with port conflict handling
const startServer = (port = DEFAULT_PORT) => new Promise((resolve, reject) => {
  const server = http.createServer(app);
  const { Server } = require('socket.io');
  const io = new Server(server, {
    cors: {
      origin: Array.from(allowedOrigins),
      credentials: true,
    },
  });

  app.locals.io = io;
  app.locals.webTerminalManager = webTerminalManager;

  const { admin } = require('./config/firebase');

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) {
        return next(new Error('Authentication token missing'));
      }
      
      try {
          const decoded = await admin.auth().verifyIdToken(token);
          socket.user = { id: decoded.uid, email: decoded.email };
          next();
      } catch (fbError) {
          // Fallback for test mode or older tokens during transition
          try {
              const decoded = jwt.verify(token, getJwtSecret());
              socket.user = decoded;
              next();
          } catch (jwtError) {
              next(new Error('Invalid socket token'));
          }
      }
    } catch (error) {
      next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', (socket) => {
    socket.emit('socket:ready', { userId: socket.user?.id || socket.user?.userId });

    socket.on('ai:subscribe', ({ sessionId }) => {
      if (!sessionId) return;
      socket.join(`ai-session:${sessionId}`);
      const session = sessionManager.getSession(sessionId);
      if (session) {
        socket.emit('ai:session_snapshot', { sessionId, session });
      }
    });

    socket.on('ai:unsubscribe', ({ sessionId }) => {
      if (!sessionId) return;
      socket.leave(`ai-session:${sessionId}`);
    });

    socket.on('terminal:create', ({ cwd, cols, rows } = {}, callback = () => {}) => {
      try {
        const session = webTerminalManager.createSession({
          userId: socket.user?.id || socket.user?.userId,
          cwd,
          cols,
          rows,
          env: {
            HOME: getExecutionContext({ systemContext: {} }).homeDir || process.env.HOME,
          },
        });

        session.pty.onData((data) => {
          socket.emit('terminal:data', { sessionId: session.id, data });
        });

        session.pty.onExit(({ exitCode, signal }) => {
          socket.emit('terminal:exit', { sessionId: session.id, exitCode, signal });
          webTerminalManager.stop(session.id);
        });

        callback({
          success: true,
          session: {
            id: session.id,
            cwd: session.cwd,
            shell: session.shell,
            createdAt: session.createdAt,
          },
        });
      } catch (error) {
        callback({ success: false, error: error.message });
      }
    });

    socket.on('terminal:input', ({ sessionId, input }) => {
      webTerminalManager.write(sessionId, input);
    });

    socket.on('terminal:resize', ({ sessionId, cols, rows }) => {
      webTerminalManager.resize(sessionId, cols, rows);
    });

    socket.on('terminal:stop', ({ sessionId }, callback = () => {}) => {
      callback({ success: webTerminalManager.stop(sessionId) });
    });

    socket.on('terminal:list', (_payload, callback = () => {}) => {
      callback({ success: true, sessions: webTerminalManager.listSessions() });
    });
  });

  const unsubscribeSessionObserver = sessionManager.observe((sessionId, payload) => {
    io.to(`ai-session:${sessionId}`).emit('ai:session_event', { sessionId, ...payload });
  });

  server.listen(port, () => {
    console.log(` Server running on port ${port}`);
    console.log(` API available at: http://localhost:${port}/api`);
    console.log(` Environment: ${process.env.NODE_ENV || 'development'}`);
    resolve(server);
  }).on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
          const nextPort = port + 1;
          if (nextPort < 65536) {
              console.log(`Port ${port} is already in use. Trying port ${nextPort}`);
              startServer(nextPort).then(resolve).catch(reject);
          } else {
              reject(new Error('No available ports in range'));
          }
      } else {
          unsubscribeSessionObserver();
          reject(err);
      }
  });
});

const startApp = async (port = DEFAULT_PORT) => {
  return startServer(port);
};

const stopApp = async (server) => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }
};

if (require.main === module) {
  startApp().catch((error) => {
    console.error('Server startup failed:', error.message);
    process.exit(1);
  });
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error.message);
  gracefulShutdown('uncaughtException');
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  gracefulShutdown('unhandledRejection');
});

module.exports = {
  app,
  startApp,
  stopApp
};
const getJwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if ((process.env.NODE_ENV || 'development') === 'production') {
    throw new Error('JWT_SECRET is required in production');
  }
  return 'unifix_dev_only_secret';
};
