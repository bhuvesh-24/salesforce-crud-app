require('dotenv').config();
const express = require('express');
const cors = require('cors');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const jsforce = require('jsforce');

const app = express();
const PORT = process.env.PORT || 3001;

// Required on Render (behind proxy)
app.set('trust proxy', 1);

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());
app.use(cookieParser());

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: true,          // important for PKCE
  proxy: true,
  cookie: {
    secure: true,                   // always true on Render (HTTPS)
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

// OAuth2 config
const oauth2 = new jsforce.OAuth2({
  loginUrl: process.env.SF_LOGIN_URL || 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID,
  clientSecret: process.env.SF_CLIENT_SECRET,
  redirectUri: process.env.SF_CALLBACK_URL
});

// Generate PKCE code_verifier and code_challenge
function generatePKCE() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

// Helper: get connection from session
function getConnection(req) {
  if (!req.session.accessToken || !req.session.instanceUrl) {
    return null;
  }
  return new jsforce.Connection({
    oauth2,
    instanceUrl: req.session.instanceUrl,
    accessToken: req.session.accessToken,
    refreshToken: req.session.refreshToken
  });
}

// ==================== AUTH ROUTES ====================

// Start OAuth login (with PKCE)
app.get('/auth/login', (req, res) => {
  const { codeVerifier, codeChallenge } = generatePKCE();

  // Store in session
  req.session.codeVerifier = codeVerifier;

  // Also store in a short-lived cookie as backup (helps on free tier)
  res.cookie('pkce_verifier', codeVerifier, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000 // 10 minutes
  });

  const authUrl = oauth2.getAuthorizationUrl({
    scope: 'api refresh_token offline_access',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });
  res.redirect(authUrl);
});

// OAuth callback (with PKCE)
app.get('/auth/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) {
    return res.status(400).send('Missing authorization code');
  }

  // Try session first, then cookie backup
  let codeVerifier = req.session.codeVerifier || req.cookies.pkce_verifier;

  if (!codeVerifier) {
    return res.status(400).send('Missing code verifier. Please try logging in again.');
  }

  try {
    const conn = new jsforce.Connection({ oauth2 });
    const userInfo = await conn.authorize(code, { code_verifier: codeVerifier });

    req.session.accessToken = conn.accessToken;
    req.session.refreshToken = conn.refreshToken;
    req.session.instanceUrl = conn.instanceUrl;
    req.session.userId = userInfo.id;

    // Clean up
    delete req.session.codeVerifier;
    res.clearCookie('pkce_verifier');

    // Redirect back to frontend
    res.redirect(process.env.FRONTEND_URL || 'http://localhost:5173');
  } catch (err) {
    console.error('OAuth callback error:', err);
    res.status(500).send('Authentication failed: ' + err.message);
  }
});

// Check auth status
app.get('/auth/status', (req, res) => {
  if (req.session.accessToken) {
    res.json({
      authenticated: true,
      instanceUrl: req.session.instanceUrl
    });
  } else {
    res.json({ authenticated: false });
  }
});

// Logout
app.post('/auth/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Logout failed' });
    }
    res.json({ success: true });
  });
});

// ==================== OBJECT METADATA & CRUD ====================

const OBJECT_FIELDS = {
  Account: ['Id', 'Name', 'Type', 'Industry', 'Phone', 'Website', 'BillingCity', 'AnnualRevenue', 'CreatedDate'],
  Opportunity: ['Id', 'Name', 'StageName', 'Amount', 'CloseDate', 'Probability', 'Type', 'LeadSource', 'CreatedDate'],
  Lead: ['Id', 'FirstName', 'LastName', 'Company', 'Title', 'Email', 'Phone', 'Status', 'LeadSource', 'CreatedDate'],
  Contact: ['Id', 'FirstName', 'LastName', 'Email', 'Phone', 'Title', 'AccountId', 'Department', 'CreatedDate'],
  Case: ['Id', 'CaseNumber', 'Subject', 'Status', 'Priority', 'Origin', 'Type', 'ContactId', 'AccountId', 'CreatedDate']
};

app.get('/api/objects/:objectName/fields', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  try {
    const meta = await conn.sobject(objectName).describe();
    const allowed = OBJECT_FIELDS[objectName];
    const fields = meta.fields
      .filter(f => allowed.includes(f.name))
      .map(f => ({
        name: f.name,
        label: f.label,
        type: f.type,
        nillable: f.nillable,
        updateable: f.updateable,
        createable: f.createable,
        length: f.length
      }));
    res.json({ fields, objectLabel: meta.label });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/objects/:objectName/records', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  const limit = Math.min(parseInt(req.query.limit) || 20, 50);
  const offset = parseInt(req.query.offset) || 0;
  const fields = OBJECT_FIELDS[objectName].join(', ');

  try {
    const soql = `SELECT ${fields} FROM ${objectName} ORDER BY CreatedDate DESC LIMIT ${limit} OFFSET ${offset}`;
    const result = await conn.query(soql);

    res.json({
      records: result.records,
      totalSize: result.totalSize,
      done: result.done,
      nextOffset: offset + result.records.length,
      hasMore: result.records.length === limit
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/objects/:objectName/records/:id', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName, id } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  try {
    const record = await conn.sobject(objectName).retrieve(id);
    res.json(record);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/objects/:objectName/records', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  try {
    const data = { ...req.body };
    delete data.Id;
    delete data.attributes;

    const result = await conn.sobject(objectName).create(data);
    if (result.success) {
      res.status(201).json({ id: result.id, success: true });
    } else {
      res.status(400).json({ errors: result.errors || result });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/objects/:objectName/records/:id', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName, id } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  try {
    const data = { ...req.body, Id: id };
    delete data.attributes;

    const result = await conn.sobject(objectName).update(data);
    if (result.success) {
      res.json({ id: result.id, success: true });
    } else {
      res.status(400).json({ errors: result.errors || result });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/objects/:objectName/records/:id', async (req, res) => {
  const conn = getConnection(req);
  if (!conn) return res.status(401).json({ error: 'Not authenticated' });

  const { objectName, id } = req.params;
  if (!OBJECT_FIELDS[objectName]) {
    return res.status(400).json({ error: 'Unsupported object' });
  }

  try {
    const result = await conn.sobject(objectName).destroy(id);
    if (result.success) {
      res.json({ id: result.id, success: true });
    } else {
      res.status(400).json({ errors: result.errors || result });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
