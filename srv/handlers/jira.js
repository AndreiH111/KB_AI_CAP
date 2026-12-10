const crypto = require('node:crypto');
const { SELECT, UPSERT, UPDATE, DELETE } = require('@sap/cds/lib/ql/cds-ql.js');

// The OAuth server of Atlassian's hosted MCP server (v2, the one Claude connects to), as listed at
// https://mcp.atlassian.com/.well-known/oauth-protected-resource/v2/mcp. Apps register themselves there (RFC 7591),
// so nobody has to create an app in the Atlassian developer console.
const AUTHORIZE_URL = 'https://auth.atlassian.com/authorize';
const TOKEN_URL = 'https://auth.atlassian.com/oauth/token';
const REGISTER_URL = 'https://auth.atlassian.com/VCeDsk8ZHncYF1g234fKtc4lNipbBhu3/dcr/register';
// Read-only: the token can read and search Jira but not change it. Atlassian rejects the login without read:account.
const SCOPES = 'read:jira:agent-interface search:jira:agent-interface read:me read:account offline_access';
const JiraConnections = 'kb_chatbot.JiraConnections';
const STATE_TTL_MS = 10 * 60 * 1000;
const refreshing = new Map(); // userId → pending refresh, so parallel chats don't spend one rotating refresh token twice
let registration; // this server's client registration with Atlassian, made on the first Connect

function config() {
    // local dev only: production must set its own key, or tokens would be sealed with a public one
    const secret = process.env.JIRA_TOKEN_KEY || (process.env.NODE_ENV !== 'production' && 'local-dev-only-jira-key');
    if (!secret) {
        throw Object.assign(new Error('Set JIRA_TOKEN_KEY to enable the Jira integration'), { status: 501 });
    }
    return {
        secret,
        redirectUri: process.env.JIRA_REDIRECT_URI || 'http://localhost:4004/kb_ai_poc_datasource/webapp/jira-callback.html'
    };
}

const key = (secret, purpose) => crypto.createHash('sha256').update(`${purpose}:${secret}`).digest();
const hmac = (secret, data) => crypto.createHmac('sha256', key(secret, 'state')).update(data).digest('base64url');

// The state binds the login to the user who started it, so a forged redirect can't attach someone else's Jira.
// It also carries the client id, so a login finishes even if the server restarted (and re-registered) meanwhile.
function signState(userId, clientId, secret, now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({ c: clientId, e: now + STATE_TTL_MS })).toString('base64url');
    return `${payload}.${hmac(secret, `${userId}.${payload}`)}`;
}

// The client id in the state, or undefined unless the state is this user's and unexpired
function verifyState(state, userId, secret, now = Date.now()) {
    const [payload, sig = ''] = String(state).split('.');
    const expected = hmac(secret, `${userId}.${payload}`);
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        return undefined;
    }
    const { c, e } = JSON.parse(Buffer.from(payload, 'base64url'));
    return e > now ? c : undefined;
}

// PKCE verifier derived from the state, so nothing needs storing between the redirect and its return
const pkceVerifier = (state, secret) => hmac(secret, `pkce.${state}`);

function seal(value, secret) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key(secret, 'tokens'), iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

function unseal(sealed, secret) {
    const buf = Buffer.from(sealed, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(secret, 'tokens'), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]));
}

// previous: the sealed values the new tokens don't replace (the client secret, and a refresh token that wasn't rotated)
const sealTokens = (tokens, secret, previous) => ({
    tokens: seal({
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? previous.refresh_token,
        client_secret: previous.client_secret
    }, secret),
    expiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString()
});

async function atlassian(url, init) {
    const res = await fetch(url, init);
    if (!res.ok) {
        throw Object.assign(new Error(`Atlassian answered ${res.status} for ${url}`), { status: 502, upstream: res.status });
    }
    return res.json();
}

const tokenRequest = (params) => atlassian(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined))
});

// Atlassian returns a client secret even to this public client, and wants it back on token requests
function registeredClient(redirectUri) {
    // shortcut: registers a new client per server start; persist the client id if Atlassian starts limiting registrations
    registration ??= atlassian(REGISTER_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_name: 'KB AI Chatbot',
            redirect_uris: [redirectUri],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
            scope: SCOPES
        })
    }).catch((error) => {
        registration = undefined; // let the next Connect try again
        throw error;
    });
    return registration;
}

async function authorizeUrl(userId) {
    const cfg = config();
    const client = (await registeredClient(cfg.redirectUri)).client_id;
    const state = signState(userId, client, cfg.secret);
    const challenge = crypto.createHash('sha256').update(pkceVerifier(state, cfg.secret)).digest('base64url');
    return `${AUTHORIZE_URL}?${new URLSearchParams({
        response_type: 'code',
        client_id: client,
        redirect_uri: cfg.redirectUri,
        scope: SCOPES,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256'
    })}`;
}

async function connect(userId, code, state) {
    const cfg = config();
    const client = verifyState(state, userId, cfg.secret);
    if (!code || !client) {
        throw Object.assign(new Error('Invalid or expired Jira login'), { status: 400 });
    }

    // shortcut: the secret lives in memory until the first connection seals it; a server restart mid-login fails that login
    const registered = await registration?.catch(() => undefined);
    const clientSecret = registered?.client_id === client ? registered.client_secret : undefined;
    const tokens = await tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: cfg.redirectUri,
        client_id: client,
        client_secret: clientSecret,
        code_verifier: pkceVerifier(state, cfg.secret)
    });
    await UPSERT.into(JiraConnections).entries({ userId, clientId: client, ...sealTokens(tokens, cfg.secret, { client_secret: clientSecret }) });
    return { connected: true };
}

async function status(userId) {
    return { connected: !!(await SELECT.one.from(JiraConnections).columns('userId').where({ userId })) };
}

async function refresh(userId, row, cfg) {
    const sealed = unseal(row.tokens, cfg.secret);
    try {
        const tokens = await tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: sealed.refresh_token,
            client_id: row.clientId,
            client_secret: sealed.client_secret
        });
        await UPDATE(JiraConnections).set(sealTokens(tokens, cfg.secret, sealed)).where({ userId });
        return tokens.access_token;
    } catch (error) {
        // A rejected refresh token (revoked, or expired after inactivity) means the user must connect again
        if ([400, 401, 403].includes(error.upstream)) {
            await DELETE.from(JiraConnections).where({ userId });
        }
        throw error;
    }
}

// The token the API's Jira tools use to act as this user, or null if they never connected
async function credentials(userId) {
    const row = await SELECT.one.from(JiraConnections).where({ userId });
    if (!row) {
        return null;
    }

    const cfg = config();
    let { access_token } = unseal(row.tokens, cfg.secret);
    if (new Date(row.expiresAt) - Date.now() < 60 * 1000) {
        if (!refreshing.has(userId)) {
            refreshing.set(userId, refresh(userId, row, cfg).finally(() => refreshing.delete(userId)));
        }
        access_token = await refreshing.get(userId);
    }
    return { access_token };
}

module.exports = { authorizeUrl, connect, status, credentials, signState, verifyState, seal, unseal };
