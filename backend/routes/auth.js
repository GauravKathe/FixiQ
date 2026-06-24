const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { admin } = require('../config/firebase');
const { isTestMode, sanitizeUser, findUserByEmail, createUser } = require('../utils/testModeStore');
const { sanitizeSystemContext } = require('../utils/systemContext');

// Unified Sync Endpoint for Firebase Auth
router.post('/sync', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ error: 'No token provided' });

        const decodedToken = await admin.auth().verifyIdToken(token);
        const { uid, email, name: fbName } = decodedToken;
        const { name, systemContext, role } = req.body;

        const sanitizedContext = sanitizeSystemContext(systemContext);

        // Stateless authentication - we no longer save to MongoDB!
        const user = {
            id: uid,
            firebaseUid: uid,
            email: email,
            name: name || fbName || email.split('@')[0],
            role: role || 'user',
            systemContext: sanitizedContext || {}
        };

        res.json({
            success: true,
            user: user
        });

    } catch (err) {
        console.error('Auth Sync Error:', err.message);
        res.status(401).json({ error: 'Invalid Firebase token or sync failed' });
    }
});

// The /me endpoint just relies on the token
router.get('/me', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) return res.status(401).json({ error: 'No token provided' });

        const decodedToken = await admin.auth().verifyIdToken(token);

        // Return stateless user
        const user = {
            id: decodedToken.uid,
            firebaseUid: decodedToken.uid,
            email: decodedToken.email,
            name: decodedToken.name || decodedToken.email.split('@')[0],
            role: 'user',
            systemContext: {} // The frontend will supply system context dynamically
        };

        res.json(user);
    } catch (err) {
        console.error('Auth /me Error:', err.message);
        res.status(401).json({ error: 'Invalid token' });
    }
});

module.exports = router;
