// A small live provider check. Uses synthetic text; never reads user documents.
require("dotenv").config({ quiet: true });
const { generateResponse, generateEmbedding, generateAnswer } = require("../services/ai.service");
const env = require("../config/env");
async function main() {
    console.log("Generation model:", env.GEMINI_GENERATION_MODEL);
    let failed = false;
    for (const [name, check] of [
        ["general-chat", async (signal) => Boolean(await generateResponse("Say hello in one short sentence.", { signal }))],
        ["embedding", async (signal) => (await generateEmbedding("The synthetic project code is ORCHID.", { signal })).length === 3072],
        ["grounded-answer", async (signal) => /ORCHID/i.test(await generateAnswer("The synthetic project code is ORCHID.", "What is the project code?", { signal }))]
    ]) {
        const start = Date.now();
        try {
            const ok = await check(AbortSignal.timeout(40000));
            console.log(name, ok ? "PASS" : "FAIL", Date.now() - start, "ms");
            failed ||= !ok;
        } catch (error) {
            failed = true;
            console.log(name, "FAIL", error.code || "REQUEST_FAILED", "status", error.status || 503);
        }
    }
    if (failed) process.exitCode = 1;
}
main().catch(() => { console.error("AI diagnostic failed."); process.exitCode = 1; });
