/**
 * UniFix Persistence Repair Script
 * Updates storagePath for V4 artifacts to the correct project-relative location.
 */
const mongoose = require('mongoose');
const path = require('path');
const Script = require('../models/Script');

const MONGO_URI = 'mongodb://127.0.0.1:27017/unifix_memory'; // Using local fallback URI

async function fixPaths() {
    try {
        console.log('Connecting to MongoDB...');
        await mongoose.connect(MONGO_URI);
        console.log('Connected.');

        const v4Scripts = await Script.find({ source: 'ai_v4' });
        console.log(`Found ${v4Scripts.length} V4 scripts to update.`);

        const PROJECT_ROOT = '/Users/atharv2433/UniFix';
        const CORRECT_DIR = path.join(PROJECT_ROOT, 'scripts');

        for (const script of v4Scripts) {
            const filename = path.basename(script.storagePath);
            const newPath = path.join(CORRECT_DIR, filename);
            
            console.log(`Updating ${script.name}:`);
            console.log(`  Old: ${script.storagePath}`);
            console.log(`  New: ${newPath}`);

            script.storagePath = newPath;
            await script.save();
        }

        console.log('Update complete.');
        process.exit(0);
    } catch (err) {
        console.error('Error during update:', err);
        process.exit(1);
    }
}

fixPaths();
