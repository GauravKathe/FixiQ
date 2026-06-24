const admin = require('firebase-admin');
const path = require('path');

let firebaseApp = null;

const initializeFirebase = () => {
    try {
        if (!admin.apps.length) {
            // Load service account from the local JSON file
            const serviceAccountPath = path.resolve(__dirname, 'firebase-service-account.json');
            const serviceAccount = require(serviceAccountPath);

            firebaseApp = admin.initializeApp({
                credential: admin.credential.cert(serviceAccount)
            });
            console.log('✅ Firebase Admin SDK initialized successfully.');
        } else {
            firebaseApp = admin.app();
        }
    } catch (error) {
        console.error('❌ Error initializing Firebase Admin SDK:', error.message);
    }
    return firebaseApp;
};

module.exports = { admin, initializeFirebase };
