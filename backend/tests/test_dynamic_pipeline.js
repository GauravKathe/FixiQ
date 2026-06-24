const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const authRoutes = require('../routes/auth');
const aiRoutes = require('../routes/ai');

function getRouteStack(router, method, routePath) {
    const httpMethod = method.toLowerCase();

    for (const layer of router.stack) {
        if (!layer.route) continue;
        if (layer.route.path !== routePath) continue;
        if (!layer.route.methods || !layer.route.methods[httpMethod]) continue;
        return layer.route.stack.map((routeLayer) => routeLayer.handle).filter(Boolean);
    }

    throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
}

async function invokeRoute(router, method, routePath, { body = {}, headers = {} } = {}) {
    const handlers = getRouteStack(router, method, routePath);
    const responseHeaders = {};
    const req = {
        body,
        headers,
        ip: '127.0.0.1',
        connection: { remoteAddress: '127.0.0.1' },
        socket: { remoteAddress: '127.0.0.1' },
        app: {
            get(name) {
                if (name === 'trust proxy') return false;
                return undefined;
            }
        }
    };

    return new Promise((resolve, reject) => {
        let statusCode = 200;
        let finished = false;

        const res = {
            setHeader(name, value) {
                responseHeaders[name.toLowerCase()] = value;
            },
            getHeader(name) {
                return responseHeaders[name.toLowerCase()];
            },
            end(payload) {
                if (!finished) {
                    finished = true;
                    resolve({ statusCode, payload, headers: responseHeaders });
                }
            },
            status(code) {
                statusCode = code;
                return res;
            },
            json(payload) {
                if (!finished) {
                    finished = true;
                    resolve({ statusCode, payload, headers: responseHeaders });
                }
            }
        };

        const runHandler = async (index) => {
            if (finished) return;

            const handler = handlers[index];
            if (!handler) {
                if (!finished) {
                    finished = true;
                    resolve({ statusCode, payload: undefined });
                }
                return;
            }

            try {
                await new Promise((nextResolve, nextReject) => {
                    let nextCalled = false;

                    const next = (err) => {
                        if (err) {
                            nextReject(err);
                            return;
                        }
                        nextCalled = true;
                        nextResolve();
                    };

                    Promise.resolve(handler(req, res, next))
                        .then(() => {
                            if (!nextCalled) {
                                nextResolve();
                            }
                        })
                        .catch(nextReject);
                });

                if (!finished) {
                    await runHandler(index + 1);
                }
            } catch (error) {
                reject(error);
            }
        };

        runHandler(0).catch(reject);
    });
}

async function runTest() {
    console.log("Starting backend dynamically to test...");
    process.env.NODE_ENV = process.env.NODE_ENV || 'development';
    process.env.UNIFIX_TEST_MODE = 'true';

    const testHomeDir = path.join(os.tmpdir(), 'unifix-test-home');
    const expectedFilePath = path.join(testHomeDir, 'hello.txt');

    try {
        fs.mkdirSync(testHomeDir, { recursive: true });
        if (fs.existsSync(expectedFilePath)) {
            fs.unlinkSync(expectedFilePath);
        }

        console.log("1. Registering test user with systemContext...");
        const registerRes = await invokeRoute(authRoutes, 'post', '/register', { body: {
            name: "Test User",
            email: `test_dynamic_${Date.now()}@example.com`,
            password: "Password123!",
            systemContext: {
                os: "darwin",
                homeDir: testHomeDir,
                packageManagers: ["brew", "npm"],
                arch: "arm64",
                cpuArchitecture: "arm64"
            }
        } });

        if (registerRes.statusCode !== 201) {
            throw new Error(`Register failed with status ${registerRes.statusCode}: ${JSON.stringify(registerRes.payload)}`);
        }
        
        const token = registerRes.payload.token;
        console.log("Registered! Token:", token.slice(0, 15) + "...");
        
        console.log("2. Requesting AI generation: 'create a text file called hello.txt with content world in my home directory'");
        const aiRes = await invokeRoute(aiRoutes, 'post', '/generate-plan', {
            body: {
            prompt: "create a text file called hello.txt with content world in my home directory"
        },
            headers: { authorization: `Bearer ${token}` }
        });

        if (aiRes.statusCode !== 200) {
            throw new Error(`Generate-plan failed with status ${aiRes.statusCode}: ${JSON.stringify(aiRes.payload)}`);
        }
        
        console.log("\n--- AI Response ---");
        console.log("Engine:", aiRes.payload.engine);
        console.log("Plan steps:");
        console.log(JSON.stringify(aiRes.payload.plan, null, 2));
        
        const scriptContent = aiRes.payload.script;
        console.log("\n--- Generated Shell Script ---");
        console.log(scriptContent);
        
        console.log("\n3. Testing execution of generated script...");
        const testScriptPath = path.join(os.tmpdir(), "test_ai_output.sh");
        fs.writeFileSync(testScriptPath, scriptContent, { mode: 0o755 });

        try {
            const out = execSync(`bash ${testScriptPath}`).toString();
            console.log("\n--- Execution Output ---");
            console.log(out);
            
            // Verify file exists
            if (fs.existsSync(expectedFilePath)) {
                const content = fs.readFileSync(expectedFilePath, 'utf8');
                console.log(`✅ VERIFICATION SUCCESS: hello.txt found with content: '${content.trim()}'`);
                if (content.trim() !== 'world') {
                    throw new Error(`Unexpected file content: '${content.trim()}'`);
                }
            } else {
                throw new Error("VERIFICATION FAILED: hello.txt was not created.");
            }
        } catch (execErr) {
            console.error("❌ Script execution failed:", execErr.message);
            if (execErr.stdout) console.log("STDOUT:", execErr.stdout.toString());
            if (execErr.stderr) console.log("STDERR:", execErr.stderr.toString());
            throw execErr;
        }
        
    } catch (err) {
        console.error("❌ Test failed:");
        console.error(err.message);
        process.exitCode = 1;
    }
}

runTest();
