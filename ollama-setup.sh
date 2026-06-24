#!/bin/bash
# UniFix Ollama Setup - 100% Free Local AI
# Run: chmod +x ollama-setup.sh && ./ollama-setup.sh

set -e

echo '🚀 Installing Ollama (free local AI)...'
curl -fsSL https://ollama.com/install.sh | sh

echo '🐳 Starting Ollama service...'
ollama serve &
sleep 10  # Wait for startup

echo '📥 Pulling lightweight bash-tuned model (3B params, fast)...'
ollama pull llama3.2:3b

# Create custom Modelfile for bash/script expertise
cat > Modelfile << EOF
FROM llama3.2:3b

SYSTEM \"""
You are UniFix Bash Script Expert. Generate ONLY raw .sh scripts or concise markdown feedback.
- Scripts: Complete, POSIX-compliant, secure, commented.
- Reviews/Debug: Structured markdown (Root Cause, Fix Commands).
- Keep responses short.
\"""

PARAMETER temperature 0.1
PARAMETER top_p 0.8
EOF

ollama create unifix-bash:3b Modelfile
ollama rm llama3.2:3b  # Cleanup

echo '✅ Setup complete! Model: unifix-bash:3b'
echo 'Test: curl http://localhost:11434/api/generate -d "{\"model\":\"unifix-bash:3b\",\"prompt\":\"Write script to install Docker\"}\"'
echo ''
echo 'Backend .env: OLLAMA_URL=http://localhost:11434'
echo 'OLLAMA_MODEL=unifix-bash:3b'
echo 'USE_OLLAMA=true  # Add these lines'
