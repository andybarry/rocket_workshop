import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import FeedbackDB from './database/db.js';
import crypto from 'crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
// Staged release checks bind to loopback; the normal deployment keeps its existing default.
const BIND_HOST = process.env.FEEDBACK_BIND_HOST || undefined;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';

// Initialize database
const feedbackDB = new FeedbackDB();

// In-memory session store (in production, use Redis or similar)
const sessions = new Map();

// Session cleanup interval (clean expired sessions every hour)
const SESSION_CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 hour

// CORS configuration based on environment
const corsOrigins = IS_PRODUCTION 
  ? [
      'https://input.stageoneeducation.com',
      'http://localhost:5174', 
      'http://127.0.0.1:5174'
    ]
  : [
      'http://localhost:5174', 
      'http://127.0.0.1:5174', 
      'http://localhost:5176', 
      'http://127.0.0.1:5176', 
      'http://localhost:5173', 
      'http://127.0.0.1:5173'
    ];

// Middleware
app.use(cors({
  origin: corsOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With']
}));

app.use(express.json());

// Authentication middleware
const authenticate = (req, res, next) => {
  const sessionId = req.headers.authorization?.replace('Bearer ', '');
  
  if (!sessionId || !sessions.has(sessionId)) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  
  const session = sessions.get(sessionId);
  if (Date.now() > session.expires) {
    sessions.delete(sessionId);
    return res.status(401).json({ error: 'Session expired' });
  }
  
  req.session = session;
  next();
};

// Admin-only middleware
const requireAdmin = (req, res, next) => {
  if (!req.session || !req.session.isAdmin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
};

// Generate session ID
const generateSessionId = () => {
  return crypto.randomBytes(32).toString('hex');
};

// Session cleanup function
const cleanupExpiredSessions = () => {
  const now = Date.now();
  let cleanedCount = 0;
  
  for (const [sessionId, session] of sessions.entries()) {
    if (now > session.expires) {
      sessions.delete(sessionId);
      cleanedCount++;
    }
  }
  
  if (cleanedCount > 0) {
    console.log(`Cleaned up ${cleanedCount} expired sessions. Active sessions: ${sessions.size}`);
  }
};

// Initialize session cleanup interval
const sessionCleanupInterval = setInterval(cleanupExpiredSessions, SESSION_CLEANUP_INTERVAL);

// Log session statistics periodically (only in production)
const logSessionStats = () => {
  if (IS_PRODUCTION) {
    console.log(`Session Statistics - Active sessions: ${sessions.size}`);
    if (sessions.size > 0) {
      const oldestSession = Math.min(...Array.from(sessions.values()).map(s => s.createdAt));
      const newestSession = Math.max(...Array.from(sessions.values()).map(s => s.createdAt));
      console.log(`  Oldest session: ${new Date(oldestSession).toISOString()}`);
      console.log(`  Newest session: ${new Date(newestSession).toISOString()}`);
    }
  }
};

// Log session stats every 6 hours (only in production)
const sessionStatsInterval = IS_PRODUCTION ? setInterval(logSessionStats, 6 * 60 * 60 * 1000) : null;

// Security monitoring - log failed authentication attempts
const logFailedAuth = (req, reason) => {
  const clientIP = req.ip || req.connection.remoteAddress || req.socket.remoteAddress;
  const userAgent = req.get('User-Agent') || 'Unknown';
  const timestamp = new Date().toISOString();
  
  console.warn(`Failed authentication attempt:`, {
    timestamp,
    ip: clientIP,
    userAgent,
    reason,
    activeSessions: sessions.size
  });
};

// Rate limiting removed - no longer blocking login attempts

// Serve static files from the built frontend (only in production)
if (IS_PRODUCTION) {
  app.use(express.static(join(__dirname, 'dist')));
}

// Routes

// Authentication routes
app.post('/api/auth/login', async (req, res) => {
  try {
    const { password, adminOnly } = req.body;
    
    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }
    
    // Check both password types
    const isStandardValid = feedbackDB.verifyPassword(password, 'standard');
    const isAdminValid = feedbackDB.verifyPassword(password, 'admin');
    
    if (adminOnly && !isAdminValid) {
      logFailedAuth(req, 'Admin password required');
      return res.status(403).json({ error: 'Admin password required' });
    }

    if (!isStandardValid && !isAdminValid) {
      logFailedAuth(req, 'Invalid password');
      return res.status(401).json({ error: 'Invalid password' });
    }
    
    // Create session
    const sessionId = generateSessionId();
    const expires = Date.now() + (24 * 60 * 60 * 1000); // 24 hours
    
    sessions.set(sessionId, {
      id: sessionId,
      expires: expires,
      createdAt: Date.now(),
      isAdmin: isAdminValid
    });
    
    res.json({ 
      success: true, 
      sessionId: sessionId,
      expires: expires,
      isAdmin: isAdminValid
    });
  } catch (error) {
    console.error('Error during login:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const sessionId = req.headers.authorization?.replace('Bearer ', '');
  
  if (sessionId && sessions.has(sessionId)) {
    sessions.delete(sessionId);
  }
  
  res.json({ success: true });
});

app.get('/api/auth/status', (req, res) => {
  const sessionId = req.headers.authorization?.replace('Bearer ', '');
  
  if (!sessionId || !sessions.has(sessionId)) {
    return res.status(401).json({ authenticated: false });
  }
  
  const session = sessions.get(sessionId);
  if (Date.now() > session.expires) {
    sessions.delete(sessionId);
    return res.status(401).json({ authenticated: false });
  }
  
  res.json({ 
    authenticated: true,
    isAdmin: session.isAdmin || false
  });
});

// Password management routes
app.post('/api/auth/set-standard-password', authenticate, requireAdmin, async (req, res) => {
  try {
    const { password } = req.body;
    
    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }
    
    feedbackDB.setPassword(password, 'standard');
    
    res.json({ success: true, message: 'Standard password updated successfully' });
  } catch (error) {
    console.error('Error setting standard password:', error);
    res.status(500).json({ error: 'Failed to set standard password' });
  }
});

app.post('/api/auth/set-admin-password', authenticate, requireAdmin, async (req, res) => {
  try {
    const { password } = req.body;
    
    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }
    
    feedbackDB.setPassword(password, 'admin');
    
    res.json({ success: true, message: 'Admin password updated successfully' });
  } catch (error) {
    console.error('Error setting admin password:', error);
    res.status(500).json({ error: 'Failed to set admin password' });
  }
});

app.get('/api/auth/has-password', (req, res) => {
  try {
    const hasStandardPassword = feedbackDB.hasPassword('standard');
    const hasAdminPassword = feedbackDB.hasPassword('admin');
    res.json({ 
      hasStandardPassword,
      hasAdminPassword,
      hasPassword: hasStandardPassword || hasAdminPassword
    });
  } catch (error) {
    console.error('Error checking password status:', error);
    res.status(500).json({ error: 'Failed to check password status' });
  }
});

// Get current passwords (admin only)
app.get('/api/auth/get-current-standard-password', authenticate, requireAdmin, (req, res) => {
  try {
    const password = feedbackDB.getPassword('standard');
    res.json({ password: password || 'stageone8' });
  } catch (error) {
    console.error('Error getting current standard password:', error);
    res.status(500).json({ error: 'Failed to get current standard password' });
  }
});

app.get('/api/auth/get-current-admin-password', authenticate, requireAdmin, (req, res) => {
  try {
    const password = feedbackDB.getPassword('admin');
    res.json({ password: password || 'cambridge8' });
  } catch (error) {
    console.error('Error getting current admin password:', error);
    res.status(500).json({ error: 'Failed to get current admin password' });
  }
});

// Get all feedback data (admin only)
app.get('/api/feedback', authenticate, requireAdmin, async (req, res) => {
  try {
    const data = feedbackDB.getAllFeedback();
    res.json(data);
  } catch (error) {
    console.error('Error getting all feedback:', error);
    res.status(500).json({ error: 'Failed to read feedback data' });
  }
});

// Submit new feedback (public endpoint for student surveys)
app.post('/api/feedback', async (req, res) => {
  try {
    const { workshopType, feedbackData, skipLegacy } = req.body;
    
    if (!workshopType || !feedbackData) {
      return res.status(400).json({ error: 'Workshop type and feedback data are required' });
    }

    // Only allow student surveys through this public endpoint
    const allowedTypes = ['AI', 'Robotics', 'Mechanical'];
    if (!allowedTypes.includes(workshopType)) {
      return res.status(403).json({ error: 'This endpoint is only for student feedback surveys' });
    }

    // Restoring a deleted working row must not archive a second legacy copy.
    // Only an admin session may skip the archive.
    const sessionId = req.headers.authorization?.replace('Bearer ', '');
    const session = sessionId ? sessions.get(sessionId) : null;
    const allowSkipLegacy = skipLegacy === true && session && session.isAdmin && Date.now() <= session.expires;

    const result = feedbackDB.insertFeedback(workshopType, feedbackData, { skipLegacy: allowSkipLegacy });
    
    res.json({ 
      success: true, 
      message: 'Feedback submitted successfully',
      id: result.id,
      timestamp: result.timestamp
    });
  } catch (error) {
    console.error('Error submitting feedback:', error);
    res.status(500).json({ error: 'Failed to submit feedback' });
  }
});

// Submit instructor feedback (authenticated users)
app.post('/api/instructor-feedback', authenticate, async (req, res) => {
  try {
    const { feedbackData } = req.body;
    
    if (!feedbackData) {
      return res.status(400).json({ error: 'Feedback data is required' });
    }

    const result = feedbackDB.insertFeedback('Instructor', feedbackData);
    
    res.json({ 
      success: true, 
      message: 'Instructor feedback submitted successfully',
      id: result.id,
      timestamp: result.timestamp
    });
  } catch (error) {
    console.error('Error submitting instructor feedback:', error);
    res.status(500).json({ error: 'Failed to submit instructor feedback' });
  }
});

// Legacy archive for one workshop (admin only, no delete)
app.get('/api/feedback-legacy/:workshopType', authenticate, requireAdmin, async (req, res) => {
  try {
    const { workshopType } = req.params;
    const data = feedbackDB.getLegacyByWorkshop(workshopType);
    res.json(data);
  } catch (error) {
    console.error('Error in GET /api/feedback-legacy/:workshopType:', error);
    res.status(500).json({ error: 'Failed to read legacy feedback data' });
  }
});

// Restore working rows from immutable archive copies (admin only).
app.post('/api/feedback-legacy/:workshopType/restore', authenticate, requireAdmin, (req, res) => {
  const { ids, sourceIds } = req.body;
  const selected = ids ?? sourceIds;
  if ((ids && sourceIds) || !Array.isArray(selected) || selected.length === 0 ||
      selected.length > 10000 || !selected.every(id => Number.isSafeInteger(id) && id > 0)) {
    return res.status(400).json({ error: 'Select valid archived rows to restore' });
  }
  try {
    const result = feedbackDB.restoreLegacyFeedback(req.params.workshopType, selected, !ids);
    res.json({ success: true, ...result });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Get feedback for specific workshop type (accessible to both standard and admin users)
app.get('/api/feedback/:workshopType', authenticate, async (req, res) => {
  try {
    const { workshopType } = req.params;
    console.log(`GET /api/feedback/${workshopType} - Request received`);
    
    const data = feedbackDB.getFeedbackByWorkshop(workshopType);
    
    console.log(`Returning ${data.length} records for ${workshopType}`);
    res.json(data);
  } catch (error) {
    console.error('Error in GET /api/feedback/:workshopType:', error);
    res.status(500).json({ error: 'Failed to read feedback data' });
  }
});

// Delete specific feedback entry (admin only)
app.delete('/api/feedback/:workshopType/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const { workshopType, id } = req.params;
    console.log(`DELETE /api/feedback/${workshopType}/${id} - Request received`);
    
    const success = feedbackDB.deleteFeedback(parseInt(id), workshopType);
    
    if (success) {
      console.log(`Successfully deleted feedback entry ${id} from ${workshopType}`);
      res.json({ success: true, message: 'Feedback deleted successfully' });
    } else {
      res.status(404).json({ error: 'Feedback entry not found' });
    }
  } catch (error) {
    console.error('Error deleting feedback:', error);
    res.status(500).json({ error: 'Failed to delete feedback' });
  }
});

// Get statistics (admin only)
app.get('/api/stats', authenticate, requireAdmin, (req, res) => {
  try {
    const stats = feedbackDB.getStats();
    res.json(stats);
  } catch (error) {
    console.error('Error getting stats:', error);
    res.status(500).json({ error: 'Failed to get statistics' });
  }
});

// The reporting token stays on this server. Feedback never receives public
// measurement events and no analytics data is written to the survey database.
function reportConfiguration() {
  const endpoint = process.env.WEBSITE_ANALYTICS_URL;
  const token = process.env.WEBSITE_ANALYTICS_TOKEN;
  if (endpoint || token || !IS_PRODUCTION) return { endpoint, token };
  // Optional owner-only config outside the release and the web root.
  try {
    const path = join(homedir(), '.config', 'stageone-feedback', 'reports.json');
    const info = lstatSync(path);
    if (!info.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.size > 1024) return {};
    const report = JSON.parse(readFileSync(path, 'utf8'));
    if (report.endpoint === 'https://stageone-analytics.rkipp.workers.dev' &&
        typeof report.token === 'string' && /^[0-9a-f]{64}$/i.test(report.token)) return report;
  } catch { /* Missing configuration must not affect surveys. */ }
  return {};
}
const reportConfig = reportConfiguration();
const easternDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });

// Local midnight in New York is 04:00 or 05:00 UTC. Resolve each boundary
// separately, since the previous calendar day can span 23 or 25 hours.
function easternMidnight(day) {
  const early = Date.parse(day + 'T04:00:00Z');
  return new Date(easternDate.format(early) === day ? early : early + 3600000).toISOString();
}

// The scheduler reads yesterday. The manual report reads today so far.
// The dedicated secret cannot be used to sign in or read individual answers.
const summaryToken = process.env.FEEDBACK_SUMMARY_TOKEN || reportConfig.summaryToken;
app.get(['/api/feedback-summary', '/api/feedback-summary/today'], (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (typeof summaryToken !== 'string' || !/^[a-f0-9]{64}$/.test(summaryToken) ||
      summaryToken === reportConfig.token) return res.sendStatus(404);
  const supplied = Buffer.from(req.headers.authorization || '');
  const expected = Buffer.from('Bearer ' + summaryToken);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    return res.sendStatus(401);
  }
  try {
    const now = Date.now();
    const today = easternDate.format(now);
    const current = req.path.endsWith('/today');
    const date = current ? today : new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
    const end = current ? new Date(now + 1).toISOString() : easternMidnight(today);
    // Only the initial submission appends to the archive. Deleting or
    // restoring the working row does not change the submission count.
    const rows = feedbackDB.db.prepare(`
      SELECT workshop_type, COUNT(*) AS total FROM feedback_legacy
      WHERE timestamp >= ? AND timestamp < ? GROUP BY workshop_type
    `).all(easternMidnight(date), end);
    const counts = { AI: 0, Robotics: 0, Mechanical: 0, Instructor: 0 };
    for (const row of rows) {
      if (Object.hasOwn(counts, row.workshop_type)) counts[row.workshop_type] = row.total;
    }
    return res.json({ date, counts });
  } catch {
    return res.status(503).json({ code: 'SUMMARY_UNAVAILABLE' });
  }
});

function validReportRange({ from, to }) {
  const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  return date(from) && date(to) && from >= '2000-01-01' && from <= to && to <= easternDate.format(Date.now())
    && Date.parse(to) - Date.parse(from) <= 1826 * 86400000;
}

// Reuse the dedicated manual-mail credential. The browser can choose only
// the report and analytics dates. The Worker retrieves the data itself.
const manualToken = process.env.TEST_EMAIL_TOKEN || reportConfig.testEmailToken;
app.post('/api/email-report/:kind', authenticate, requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { kind } = req.params;
  const query = new URL(req.originalUrl, 'http://localhost').searchParams;
  if (!['analytics', 'feedback'].includes(kind) || query.size !== (kind === 'analytics' ? 2 : 0) ||
      req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {
    return res.status(400).json({ code: 'INVALID_REQUEST' });
  }
  const range = { from: query.get('from'), to: query.get('to') };
  if (kind === 'analytics' && !validReportRange(range)) return res.status(400).json({ code: 'INVALID_RANGE' });
  if (!reportConfig.endpoint || typeof manualToken !== 'string' || !/^[a-f0-9]{64}$/.test(manualToken) ||
      manualToken === reportConfig.token || manualToken === summaryToken) {
    return res.status(503).json({ code: 'NOT_CONFIGURED' });
  }
  try {
    const url = new URL('/email-report/' + kind, reportConfig.endpoint);
    if (kind === 'analytics') url.search = new URLSearchParams(range);
    const local = !IS_PRODUCTION && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('HTTPS required');
    const response = await fetch(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + manualToken },
      redirect: 'error', signal: AbortSignal.timeout(18000)
    });
    const { code } = await response.json();
    if (response.ok && code === 'ACCEPTED') return res.json({ code });
    if (response.status === 429) return res.status(429).json({ code: 'COOLDOWN' });
    if (response.status === 401 || code === 'NOT_CONFIGURED') return res.status(503).json({ code: 'NOT_CONFIGURED' });
    if (code === 'REPORT_UNAVAILABLE') return res.status(503).json({ code });
    if (code === 'SEND_FAILED') return res.status(502).json({ code });
  } catch { /* Keep credentials and provider errors private. */ }
  return res.status(503).json({ code: 'UNCONFIRMED' });
});

app.get('/api/website-analytics', authenticate, requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { from, to } = req.query;
  if (!validReportRange({ from, to })) {
    return res.status(400).json({ code: 'INVALID_RANGE' });
  }
  const { endpoint, token } = reportConfig;
  if (!endpoint || !token) return res.status(503).json({ code: 'NOT_CONFIGURED' });
  try {
    const url = new URL('/report', endpoint);
    const local = !IS_PRODUCTION && ['localhost','127.0.0.1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('HTTPS required');
    url.search = new URLSearchParams({ from, to });
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error('Unavailable');
    const report = await response.json();
    if (!Array.isArray(report.series) || report.sample || report.from !== from || report.to !== to) {
      throw new Error('Invalid response');
    }
    return res.json(report);
  } catch {
    return res.status(503).json({ code: 'REPORT_UNAVAILABLE' });
  }
});

// This directory of administrator choices is independent of public analytics
// and surveys. Never include raw browser headers or the private key in a list.
function browserLabel(agent) {
  const browser = /Edg/i.test(agent) ? 'Edge' : /Firefox|FxiOS/i.test(agent) ? 'Firefox' :
    /OPR\//i.test(agent) ? 'Opera' : /SamsungBrowser/i.test(agent) ? 'Samsung Internet' :
    /Chrome|CriOS/i.test(agent) ? 'Chrome' : /Safari/i.test(agent) ? 'Safari' : 'Browser';
  const system = /Android/i.test(agent) ? 'Android' : /iPhone|iPad/i.test(agent) ? 'iOS' :
    /Windows/i.test(agent) ? 'Windows' : /Macintosh/i.test(agent) ? 'macOS' :
    /CrOS/i.test(agent) ? 'ChromeOS' : /Linux/i.test(agent) ? 'Linux' : null;
  return system ? browser + ' on ' + system : browser;
}

function excludedBrowsers(req, res) {
  res.set('Cache-Control', 'private, no-store');
  const update = req.method === 'POST';
  const { key, excluded } = req.body || {};
  if (update && (typeof excluded !== 'boolean' || typeof key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key))) {
    return res.status(400).json({ code: 'INVALID_PREFERENCE' });
  }
  const digest = update ? crypto.createHash('sha256').update(key).digest('hex') : null;
  let db;
  try {
    // A separate, optional file keeps a registry failure from blocking Feedback startup.
    db = new Database(feedbackDB.dbPath + '.exclusions.sqlite', { timeout: 1000 });
    db.exec(`CREATE TABLE IF NOT EXISTS excluded_browsers (
      id INTEGER PRIMARY KEY, digest TEXT UNIQUE NOT NULL, label TEXT NOT NULL, confirmed TEXT NOT NULL
    )`);
    const browsers = db.transaction(() => {
      if (update && excluded) {
        const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' }).format(Date.now());
        db.prepare(`INSERT INTO excluded_browsers (digest,label,confirmed) VALUES (?,?,?)
          ON CONFLICT(digest) DO UPDATE SET label=excluded.label, confirmed=excluded.confirmed
          WHERE label<>excluded.label OR confirmed<>excluded.confirmed`)
          .run(digest, browserLabel(req.get('user-agent') || ''), day);
      } else if (update) {
        db.prepare('DELETE FROM excluded_browsers WHERE digest=?').run(digest);
      }
      return db.prepare(`SELECT id,label,confirmed,digest FROM excluded_browsers ORDER BY confirmed DESC,id`)
        .all().map(row => ({ id: row.id, label: row.label, confirmed: row.confirmed, current: row.digest === digest }));
    })();
    return res.json({ browsers });
  } catch {
    return res.status(503).json({ code: 'BROWSER_LIST_UNAVAILABLE' });
  } finally {
    db?.close();
  }
}

app.get('/api/website-analytics/exclusions', authenticate, requireAdmin, excludedBrowsers);
app.post('/api/website-analytics/exclusions', authenticate, requireAdmin, excludedBrowsers);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    database: 'SQLite',
    environment: NODE_ENV
  });
});

// Start server endpoint (for auto-start functionality - only in development)
if (!IS_PRODUCTION) {
  app.post('/api/start-server', (req, res) => {
    console.log('Received request to start server');
    res.json({ 
      status: 'OK', 
      message: 'Server is already running',
      timestamp: new Date().toISOString(),
      database: 'SQLite'
    });
  });
}

// Memory usage monitoring (only in production)
const logMemoryUsage = () => {
  if (IS_PRODUCTION) {
    const used = process.memoryUsage();
    console.log('Memory Usage:', {
      rss: `${Math.round(used.rss / 1024 / 1024 * 100) / 100} MB`,
      heapTotal: `${Math.round(used.heapTotal / 1024 / 1024 * 100) / 100} MB`,
      heapUsed: `${Math.round(used.heapUsed / 1024 / 1024 * 100) / 100} MB`,
      external: `${Math.round(used.external / 1024 / 1024 * 100) / 100} MB`,
      sessions: sessions.size
    });
  }
};

// Log memory usage every 12 hours (only in production)
const memoryLogInterval = IS_PRODUCTION ? setInterval(logMemoryUsage, 12 * 60 * 60 * 1000) : null;

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  // Log session info for debugging
  console.error(`Active sessions at time of rejection: ${sessions.size}`);
  // Don't exit the process, just log the error
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  // Log session info for debugging
  console.error(`Active sessions at time of exception: ${sessions.size}`);
  // Don't exit the process, just log the error
});

// Graceful shutdown function
const gracefulShutdown = (signal) => {
  console.log(`\nReceived ${signal}. Starting graceful shutdown...`);
  
  // Clear intervals
  if (sessionCleanupInterval) {
    clearInterval(sessionCleanupInterval);
    console.log('Session cleanup interval cleared');
  }
  
  if (sessionStatsInterval) {
    clearInterval(sessionStatsInterval);
    console.log('Session stats interval cleared');
  }
  
  if (memoryLogInterval) {
    clearInterval(memoryLogInterval);
    console.log('Memory logging interval cleared');
  }
  
  // Clean up all sessions
  const sessionCount = sessions.size;
  sessions.clear();
  console.log(`Cleared ${sessionCount} active sessions`);
  
  // Close database connection
  feedbackDB.close();
  console.log('Database connection closed');
  
  // Close server
  server.close(() => {
    console.log('HTTP server closed');
    console.log('Graceful shutdown completed');
    process.exit(0);
  });
  
  // Force exit after 10 seconds if graceful shutdown fails
  setTimeout(() => {
    console.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 10000);
};

// Graceful shutdown hooks
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGHUP', () => gracefulShutdown('SIGHUP'));

// Catch-all handler: send back React's index.html file for any non-API routes (only in production)
if (IS_PRODUCTION) {
  app.get('*', (req, res) => {
    res.sendFile(join(__dirname, 'dist', 'index.html'));
  });
}

// Start server with error handling
const server = app.listen(PORT, BIND_HOST, () => {
  console.log(`Feedback server running on http://localhost:${server.address().port}`);
  console.log(`Environment: ${NODE_ENV}`);
  console.log(`Database: SQLite (${feedbackDB.dbPath})`);
  console.log(`API endpoints:`);
  console.log(`  GET    /api/feedback - Get all feedback data (authenticated)`);
  console.log(`  POST   /api/feedback - Submit student feedback (public - AI/Robotics/Mechanical)`);
  console.log(`  POST   /api/instructor-feedback - Submit instructor feedback (authenticated)`);
  console.log(`  GET    /api/feedback/:workshopType - Get feedback for specific workshop (authenticated)`);
  console.log(`  GET    /api/feedback-legacy/:workshopType - Get legacy feedback (admin only)`);
  console.log(`  DELETE /api/feedback/:workshopType/:id - Delete specific feedback entry (authenticated)`);
  console.log(`  GET    /api/stats - Get feedback statistics (authenticated)`);
  console.log(`  GET    /api/health - Health check`);
  console.log(`Authentication endpoints:`);
  console.log(`  POST   /api/auth/login - User authentication`);
  console.log(`  POST   /api/auth/logout - Session termination`);
  console.log(`  GET    /api/auth/status - Check authentication status`);
  console.log(`  POST   /api/auth/set-password - Create/change password (auth required for changes)`);
  console.log(`  GET    /api/auth/has-password - Check if password exists`);
  console.log(`Security features:`);
  console.log(`  - Session cleanup every hour`);
  console.log(`  - Rate limiting: 5 attempts per IP per minute`);
  console.log(`  - Failed authentication logging`);
  if (IS_PRODUCTION) {
    console.log(`  - Memory monitoring every 12 hours`);
    console.log(`  - Session statistics every 6 hours`);
  }
  
  // Initial session cleanup and memory log (only in production)
  if (IS_PRODUCTION) {
    setTimeout(() => {
      cleanupExpiredSessions();
      logMemoryUsage();
    }, 5000); // Run after 5 seconds to let server fully start
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is already in use. ${IS_PRODUCTION ? 'Please check what process is using this port.' : 'Checking if server is already running...'}`);
    
    if (!IS_PRODUCTION) {
      // Try to check if there's already a server running on this port
      fetch(`http://localhost:${PORT}/api/health`)
        .then(response => {
          if (response.ok) {
            console.log('✅ Server is already running and healthy on this port');
            return response.json();
          }
          throw new Error('Server not responding');
        })
        .then(data => {
          console.log('Server status:', data);
          // Don't exit, just log that server is already running
        })
        .catch(error => {
          console.error('❌ Port is in use but server is not responding properly');
          console.error('Please check what process is using port', PORT);
          process.exit(1);
        });
    } else {
      process.exit(1);
    }
  } else {
    console.error('Server error:', err);
    process.exit(1);
  }
});
