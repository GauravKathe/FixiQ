const express = require('express');
const si = require('systeminformation');
const router = express.Router();

// Get real-time system stats
router.get('/stats', async (req, res) => {
    try {
        const cpu = await si.currentLoad();
        const mem = await si.mem();
        const disk = await si.fsSize();

        // Calculate total disk usage
        const mainDisk = disk[0] || { use: 0 };

        res.json({
            cpu: Math.round(cpu.currentLoad),
            memory: Math.round((mem.active / mem.total) * 100),
            storage: Math.round(mainDisk.use),
            uptime: Math.round(si.time().uptime / 3600), // in hours
            timestamp: new Date()
        });
    } catch (error) {
        console.error('Failed to fetch system stats:', error);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;
