const axios = require('axios');

async function testGenerate() {
  try {
    const response = await axios.post('http://localhost:7001/api/ai/generate', {
      prompt: 'script to install docker on ubuntu 22.04'
    });
    console.log('SUCCESS:', response.data.script.substring(0, 200) + '...');
  } catch (err) {
    console.error('ERROR:', err.response?.data || err.message);
  }
}

testGenerate();
