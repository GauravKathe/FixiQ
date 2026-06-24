const axios = require('axios');

async function testScripts() {
    try {
        console.log("📍 Fetching scripts from /api/scripts...");
        const res = await axios.get('http://localhost:7001/api/scripts');
        const scripts = res.data;
        
        console.log(`✅ Found ${scripts.length} scripts.`);
        
        for (const script of scripts) {
            console.log(`\n🚀 Executing script: ${script.name} (ID: ${script.id})`);
            try {
                const execRes = await axios.post(`http://localhost:7001/api/scripts/execute/${script.id}`);
                console.log(`  - Success: ${execRes.data.success}`);
                console.log(`  - Exit Code: ${execRes.data.code}`);
                console.log(`  - Output Check: ${execRes.data.output.slice(0, 100)}...`);
                if (execRes.data.error) {
                    console.log(`  - Error Output: ${execRes.data.error.slice(0, 100)}...`);
                }
            } catch (err) {
                console.error(`  ❌ Execution failed for ${script.name}:`, err.response?.data || err.message);
            }
        }
    } catch (err) {
        console.error("❌ Failed to fetch scripts:", err.message);
    }
}

testScripts();
