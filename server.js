require('dotenv').config();
const express = require('express');
const session = require('express-session');
const { google } = require('googleapis');
const axios = require('axios');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'reviewreplysecret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));


const CLIENTS_FILE = path.join(__dirname, 'clients.json');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || '';

function readClients() {
  try {
    return JSON.parse(fs.readFileSync(CLIENTS_FILE, 'utf8')).clients || {};
  } catch { return {}; }
}

function writeClients(clients) {
  fs.writeFileSync(CLIENTS_FILE, JSON.stringify({ clients }, null, 2));
}

function isClientActive(email) {
  if (email === ADMIN_EMAIL) return true;
  const clients = readClients();
  const client = clients[email];
  if (!client) return false;
  if (!client.active) return false;
  if (client.paidUntil && new Date(client.paidUntil) < new Date()) return false;
  return true;
}

function getOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.OAUTH_CALLBACK_URL || 'http://localhost:3000/auth/callback'
  );
}

// ADMIN — only the ADMIN_EMAIL account can access these
function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.email !== ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Admin only' });
  }
  next();
}

// Admin: list all clients
app.get('/admin/clients', requireAdmin, (req, res) => {
  res.json(readClients());
});

// Admin: add a new client
app.post('/admin/clients', requireAdmin, (req, res) => {
  const { email, name, paidUntil } = req.body;
  if (!email || !name) return res.status(400).json({ error: 'Email and name required' });
  const clients = readClients();
  clients[email] = { active: true, name, paidUntil: paidUntil || null };
  writeClients(clients);
  console.log(`Client added: ${name} (${email})`);
  res.json({ success: true, client: clients[email] });
});

// Admin: activate a client
app.post('/admin/clients/:email/activate', requireAdmin, (req, res) => {
  const email = decodeURIComponent(req.params.email);
  const clients = readClients();
  if (!clients[email]) return res.status(404).json({ error: 'Client not found' });
  clients[email].active = true;
  writeClients(clients);
  console.log(`Client activated: ${email}`);
  res.json({ success: true });
});

// Admin: terminate a client (they can no longer log in)
app.post('/admin/clients/:email/terminate', requireAdmin, (req, res) => {
  const email = decodeURIComponent(req.params.email);
  const clients = readClients();
  if (!clients[email]) return res.status(404).json({ error: 'Client not found' });
  clients[email].active = false;
  writeClients(clients);
  console.log(`Client terminated: ${email}`);
  res.json({ success: true });
});

// Search any business and get their real reviews via Google Places API
app.get('/api/search/reviews', async (req, res) => {
  const { business } = req.query;
  if (!business) return res.status(400).json({ error: 'Business name required' });
  const key = process.env.GOOGLE_PLACES_KEY;
  if (!key) return res.status(500).json({ error: 'Places API key not configured' });

  try {
    // Step 1 — find the place
    const searchRes = await axios.get('https://maps.googleapis.com/maps/api/place/findplacefromtext/json', {
      params: { input: business, inputtype: 'textquery', fields: 'place_id,name', key }
    });
    const candidates = searchRes.data.candidates;
    if (!candidates || candidates.length === 0) return res.json({ error: 'Business not found on Google Maps' });
    const placeId = candidates[0].place_id;
    const placeName = candidates[0].name;

    // Step 2 — get reviews
    const detailRes = await axios.get('https://maps.googleapis.com/maps/api/place/details/json', {
      params: { place_id: placeId, fields: 'name,rating,reviews', key }
    });
    const detail = detailRes.data.result;
    const rawReviews = detail.reviews || [];

    const starMap = { 1: 'ONE', 2: 'TWO', 3: 'THREE', 4: 'FOUR', 5: 'FIVE' };
    const reviews = rawReviews.map((r, i) => ({
      reviewId: `places_${i}`,
      name: r.author_name,
      rating: starMap[r.rating] || 'FIVE',
      text: r.text || '',
      date: new Date(r.time * 1000).toISOString(),
      hasReply: !!r.owner_response,
      replyText: r.owner_response || ''
    }));

    res.json({ businessName: placeName, reviews });
  } catch (err) {
    console.error('Places error:', err.response?.data || err.message);
    res.status(500).json({ error: err.message });
  }
});

// Demo mode — fake reviews so you can show customers without Google API
app.get('/api/demo/reviews', (req, res) => {
  res.json([
    { reviewId: 'demo1', name: 'Sarah M.', rating: 'ONE', text: 'Worst experience ever. The nail technician was rude and my gel nails started peeling after 2 days. Complete waste of $60. Would not recommend.', date: '2026-06-10T10:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo2', name: 'Jessica L.', rating: 'FIVE', text: 'Love this place! Vanessa always does an amazing job on my shellac. Been coming here for 2 years and never disappointed. Very clean and friendly staff.', date: '2026-06-09T14:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo3', name: 'Priya K.', rating: 'THREE', text: 'Decent place but had to wait 45 minutes even with an appointment. The result was okay but nothing special for the price.', date: '2026-06-08T11:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo4', name: 'Amanda T.', rating: 'FIVE', text: 'Best nail salon in Kitchener! Always get compliments on my nails. Fast, professional and reasonably priced. The gel manicure lasts over 3 weeks.', date: '2026-06-07T16:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo5', name: 'Karen B.', rating: 'TWO', text: 'I asked for a French tip but got something completely different. When I pointed it out they fixed it but with a bad attitude. The polish also chipped within a week.', date: '2026-06-06T09:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo6', name: 'Fatima R.', rating: 'FIVE', text: 'Absolutely love coming here. The staff remembered my name and my usual style after just one visit. That personal touch makes all the difference!', date: '2026-06-05T13:00:00Z', hasReply: false, replyText: '' },
    { reviewId: 'demo7', name: 'Nicole W.', rating: 'FOUR', text: 'Really good overall. My manicure looks great and the place is very clean. Took off one star because parking can be tricky but worth it.', date: '2026-06-04T15:00:00Z', hasReply: true, replyText: 'Thank you Nicole! So glad you enjoyed your visit. We are working on signage for the parking area — see you next time!' },
    { reviewId: 'demo8', name: 'Lisa C.', rating: 'ONE', text: 'They overcharged me and refused to fix it. The manager was very dismissive when I raised the issue. I will never return and I am disputing the charge with my bank.', date: '2026-06-03T10:00:00Z', hasReply: false, replyText: '' }
  ]);
});

// Auth: redirect to Google login
app.get('/auth/login', (req, res) => {
  const oauth2Client = getOAuthClient();
  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: [
      'https://www.googleapis.com/auth/business.manage',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile'
    ]
  });
  res.redirect(url);
});

// Auth: Google sends user back here
app.get('/auth/callback', async (req, res) => {
  try {
    const oauth2Client = getOAuthClient();
    const { tokens } = await oauth2Client.getToken(req.query.code);

    // Get user info first
    oauth2Client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const { data } = await oauth2.userinfo.get();

    // Check if this client is active
    if (!isClientActive(data.email)) {
      return res.redirect('/?error=access_denied');
    }

    req.session.tokens = tokens;
    req.session.user = { name: data.name, email: data.email, picture: data.picture };
    res.redirect('/');
  } catch (err) {
    console.error('Auth error:', err.message);
    res.redirect('/?error=auth_failed');
  }
});

// Auth: logout
app.get('/auth/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/');
});

// API: get current user
app.get('/api/user', (req, res) => {
  if (!req.session.user) return res.json({ loggedIn: false });
  res.json({ loggedIn: true, user: req.session.user });
});

// API: get business accounts
app.get('/api/accounts', async (req, res) => {
  if (!req.session.tokens) return res.status(401).json({ error: 'Not logged in' });
  try {
    const oauth2Client = getOAuthClient();
    oauth2Client.setCredentials(req.session.tokens);
    const mybusiness = google.mybusinessaccountmanagement({ version: 'v1', auth: oauth2Client });
    const { data } = await mybusiness.accounts.list();
    res.json(data.accounts || []);
  } catch (err) {
    console.error('Accounts error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// API: get locations for an account
app.get('/api/locations/:accountId', async (req, res) => {
  if (!req.session.tokens) return res.status(401).json({ error: 'Not logged in' });
  try {
    const oauth2Client = getOAuthClient();
    oauth2Client.setCredentials(req.session.tokens);
    const accountId = decodeURIComponent(req.params.accountId);
    const mybusiness = google.mybusinessbusinessinformation({ version: 'v1', auth: oauth2Client });
    const { data } = await mybusiness.accounts.locations.list({
      parent: accountId,
      readMask: 'name,title,storefrontAddress'
    });
    res.json(data.locations || []);
  } catch (err) {
    console.error('Locations error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// API: get reviews for a location
app.get('/api/reviews/:locationId(*)', async (req, res) => {
  if (!req.session.tokens) return res.status(401).json({ error: 'Not logged in' });
  try {
    const oauth2Client = getOAuthClient();
    oauth2Client.setCredentials(req.session.tokens);
    const locationId = decodeURIComponent(req.params.locationId);
    const response = await oauth2Client.request({
      url: `https://mybusiness.googleapis.com/v4/${locationId}/reviews?pageSize=50`,
      method: 'GET'
    });
    const reviews = response.data.reviews || [];
    // Mark which ones have no reply
    const processed = reviews.map(r => ({
      reviewId: r.reviewId,
      name: r.reviewer?.displayName || 'Anonymous',
      rating: r.starRating,
      text: r.comment || '',
      date: r.createTime,
      hasReply: !!r.reviewReply,
      replyText: r.reviewReply?.comment || ''
    }));
    res.json(processed);
  } catch (err) {
    console.error('Reviews error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// API: generate AI reply for a review
app.post('/api/generate', async (req, res) => {
  const { reviewerName, rating, reviewText, businessName } = req.body;
  try {
    const stars = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
    const starNum = stars[rating] || '?';

    const toneInstructions = {
      professional: `- Write in a polished, professional tone — calm, respectful, business-like
- Use proper grammar and full sentences
- Friendly but formal — like a manager responding`,
      human: `- Write like a real person, not a business — casual, warm, genuine
- Short sentences, natural flow, like you're texting a friend
- It's okay to be a little informal`,
      natural: `- Write in a balanced tone — not too formal, not too casual
- Sounds like a real owner who cares, not a robot or a suit
- Conversational but still respectful`
    };
    const tone = req.body.tone || 'natural';
    const toneGuide = toneInstructions[tone] || toneInstructions.natural;

    const prompt = `You are writing a Google review response on behalf of ${businessName || 'a local business'}.

Customer: ${reviewerName}
Rating: ${starNum}/5 stars
Review: "${reviewText || '(No text — rating only)'}"
Tone: ${tone}

${toneGuide}

Additional rules:
- Under 100 words
- Address the customer by first name
- Reference SPECIFIC things they mentioned — not generic words like "feedback" or "experience"
- For 5-star: pick 1-2 specific things they praised, thank them personally, invite them back
- For 3-4 star: acknowledge the specific problems they named, don't make excuses, offer to make it right
- For 1-2 star: take full responsibility, name the specific issue, offer to fix it directly
- Never say: "Thank you for your review", "means everything to us", "we strive to", "valued customer"
- No hashtags, no emojis

Write only the response text, nothing else.`;

    const response = await axios.post('https://api.anthropic.com/v1/messages', {
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }]
    }, {
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      }
    });
    res.json({ reply: response.data.content[0].text });
  } catch (err) {
    console.error('Generate error:', err.response?.data || err.message);
    res.status(500).json({ error: err.message });
  }
});

// API: post reply to Google
app.post('/api/reply', async (req, res) => {
  if (!req.session.tokens) return res.status(401).json({ error: 'Not logged in' });
  const { locationId, reviewId, replyText } = req.body;
  try {
    const oauth2Client = getOAuthClient();
    oauth2Client.setCredentials(req.session.tokens);
    await oauth2Client.request({
      url: `https://mybusiness.googleapis.com/v4/${locationId}/reviews/${reviewId}/reply`,
      method: 'PUT',
      data: { comment: replyText }
    });
    res.json({ success: true });
  } catch (err) {
    console.error('Reply error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀 ReviewReply is running!`);
  console.log(`   Open your browser: http://localhost:${PORT}\n`);
});
